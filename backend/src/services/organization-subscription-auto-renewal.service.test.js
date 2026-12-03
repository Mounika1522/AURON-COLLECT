import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { disableOrganizationAutoRenew } from "./organization-subscription-auto-renewal.service.js";

const subscription = {
  id: "subscription-1",
  organisationId: "organisation-1",
  status: "ACTIVE",
  autoRenew: true,
  autoRenewRequested: true,
  startsAt: new Date("2026-11-01T00:00:00.000Z"),
  endsAt: new Date("2026-12-01T00:00:00.000Z"),
  billingAmount: "2499.00",
  currency: "INR",
};

test("Platform Admin auto-renew disable preserves period and price and audits transactionally", async () => {
  let transactionOptions;
  let updateArgs;
  let auditEvent;
  const tx = {
    subscription: {
      findFirst: async () => ({ ...subscription }),
      updateMany: async (args) => {
        updateArgs = args;
        return { count: 1 };
      },
      findUnique: async () => ({
        id: subscription.id,
        organisationId: subscription.organisationId,
        status: subscription.status,
        startsAt: subscription.startsAt,
        endsAt: subscription.endsAt,
        autoRenew: false,
        autoRenewRequested: false,
        nextRenewalDate: null,
        lastRenewalStatus: "DISABLED",
      }),
    },
    platformAuditLog: {
      create: async ({ data }) => {
        auditEvent = data;
        return data;
      },
    },
  };
  const db = {
    $transaction: async (callback, options) => {
      transactionOptions = options;
      return callback(tx);
    },
  };

  const result = await disableOrganizationAutoRenew({
    db,
    subscriptionId: subscription.id,
    platformAdminId: "platform-admin-1",
    requireEnabled: true,
  });

  assert.equal(result.status, "DISABLED");
  assert.equal(result.subscription.endsAt, subscription.endsAt);
  assert.equal(updateArgs.data.autoRenew, false);
  assert.equal(updateArgs.data.autoRenewRequested, false);
  assert.equal(updateArgs.data.nextRenewalDate, null);
  assert.equal(updateArgs.data.lastRenewalStatus, "DISABLED");
  assert.equal(updateArgs.data.billingAmount, undefined);
  assert.equal(updateArgs.data.endsAt, undefined);
  assert.equal(transactionOptions.isolationLevel, Prisma.TransactionIsolationLevel.Serializable);
  assert.equal(auditEvent.action, "SUBSCRIPTION_AUTO_RENEW_DISABLED");
  assert.equal(auditEvent.platformAdminId, "platform-admin-1");
  assert.equal(auditEvent.entityId, subscription.id);
  assert.equal(auditEvent.metadata.organisationId, subscription.organisationId);
});

test("organisation disable uses the same lifecycle and writes the organisation audit event", async () => {
  let auditEvent;
  const result = await disableOrganizationAutoRenew({
    db: {
      $transaction: async (callback) => callback({
        subscription: {
          findFirst: async () => ({ ...subscription }),
          updateMany: async () => ({ count: 1 }),
          findUnique: async () => ({
            ...subscription,
            autoRenew: false,
            autoRenewRequested: false,
            nextRenewalDate: null,
            lastRenewalStatus: "DISABLED",
          }),
        },
        auditLog: {
          create: async ({ data }) => { auditEvent = data; return data; },
        },
      }),
    },
    subscriptionId: subscription.id,
    organisationId: subscription.organisationId,
    actorUserId: "organisation-admin-1",
  });

  assert.equal(result.status, "DISABLED");
  assert.equal(auditEvent.action, "ORGANIZATION_SUBSCRIPTION_AUTO_RENEW_DISABLED");
  assert.equal(auditEvent.organisationId, subscription.organisationId);
  assert.equal(auditEvent.actorUserId, "organisation-admin-1");
});

test("Platform Admin disable refuses already-disabled records without update or audit writes", async () => {
  let updateCalls = 0;
  let auditCalls = 0;
  const db = {
    $transaction: async (callback) => callback({
      subscription: {
        findFirst: async () => ({ ...subscription, autoRenew: false, autoRenewRequested: false }),
        updateMany: async () => { updateCalls += 1; return { count: 0 }; },
      },
      platformAuditLog: {
        create: async () => { auditCalls += 1; },
      },
    }),
  };

  const result = await disableOrganizationAutoRenew({
    db,
    subscriptionId: subscription.id,
    platformAdminId: "platform-admin-1",
    requireEnabled: true,
  });
  assert.equal(result.status, "NOT_ENABLED");
  assert.equal(updateCalls, 0);
  assert.equal(auditCalls, 0);
});
