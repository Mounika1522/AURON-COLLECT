import assert from "node:assert/strict";
import test from "node:test";
import {
  runAuditedPlatformMutation,
  writePlatformAuditLog,
} from "./platform-admin-audit.service.js";

const event = {
  platformAdminId: "admin-1",
  action: "ORGANISATION_SUSPENDED",
  entityType: "ORGANISATION",
  metadata: { reason: "Policy review" },
};

test("platform audit entries identify the Platform Admin actor", async () => {
  let auditData;
  await writePlatformAuditLog(
    {
      platformAuditLog: {
        create: async ({ data }) => {
          auditData = data;
          return data;
        },
      },
    },
    { ...event, entityId: "org-1" },
  );

  assert.deepEqual(auditData, {
    platformAdminId: "admin-1",
    action: "ORGANISATION_SUSPENDED",
    entityType: "ORGANISATION",
    entityId: "org-1",
    metadata: { reason: "Policy review" },
  });
});

test("audited mutations write the audit event in the same transaction", async () => {
  const calls = [];
  const db = {
    $transaction: async (callback) =>
      callback({
        organisation: {
          update: async () => {
            calls.push("mutation");
            return { id: "org-2" };
          },
        },
        platformAuditLog: {
          create: async ({ data }) => {
            calls.push("audit");
            assert.equal(data.entityId, "org-2");
            return data;
          },
        },
      }),
  };

  const result = await runAuditedPlatformMutation(db, event, (tx) =>
    tx.organisation.update(),
  );

  assert.deepEqual(calls, ["mutation", "audit"]);
  assert.equal(result.id, "org-2");
});

test("audit write failure rejects the mutation transaction", async () => {
  const db = {
    $transaction: async (callback) =>
      callback({
        platformAuditLog: {
          create: async () => {
            throw new Error("audit storage unavailable");
          },
        },
      }),
  };

  await assert.rejects(
    runAuditedPlatformMutation(db, event, async () => ({ id: "org-3" })),
    /audit storage unavailable/,
  );
});

test("audit writer rejects incomplete actor or action metadata", async () => {
  await assert.rejects(
    writePlatformAuditLog(
      { platformAuditLog: { create: async () => ({}) } },
      { platformAdminId: "", action: "UPDATE", entityType: "SETTING" },
    ),
    /required/,
  );
});
