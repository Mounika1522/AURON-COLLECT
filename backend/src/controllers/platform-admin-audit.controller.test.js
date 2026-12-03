import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyAuditEvent,
  createPlatformAdminAuditController,
  sanitizeAuditMetadata,
} from "./platform-admin-audit.controller.js";

const now = new Date("2026-12-03T06:00:00.000Z");
const response = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const emptyModel = {
  findMany: async () => [],
  findUnique: async () => null,
  count: async () => 0,
  groupBy: async () => [],
};

const baseDb = (overrides = {}) => ({
  platformAuditLog: {
    findMany: async () => [],
    findUnique: async () => null,
    count: async () => 0,
    groupBy: async () => [],
  },
  auditLog: {
    findMany: async () => [],
    findUnique: async () => null,
    count: async () => 0,
    groupBy: async () => [],
  },
  platformAdmin: { ...emptyModel },
  user: { ...emptyModel },
  organisation: { ...emptyModel },
  subscription: { ...emptyModel },
  billingInvoice: { ...emptyModel },
  billingPayment: { ...emptyModel },
  invoice: { ...emptyModel },
  receipt: { ...emptyModel },
  receiptAllocation: { ...emptyModel },
  creditAdjustment: { ...emptyModel },
  customer: { ...emptyModel },
  customerSubscription: { ...emptyModel },
  customerSubscriptionInvoice: { ...emptyModel },
  customerSubscriptionPayment: { ...emptyModel },
  customerSubscriptionReceipt: { ...emptyModel },
  customerSubscriptionPlan: { ...emptyModel },
  ...overrides,
});

const platformEvent = (overrides = {}) => ({
  id: "platform-event-1",
  platformAdminId: "platform-admin-1",
  action: "BUSINESS_USER_DEACTIVATED",
  entityType: "BUSINESS_USER",
  entityId: "user-2",
  metadata: {
    status: "INACTIVE",
    previousStatus: "ACTIVE",
    password: "must-not-be-returned",
    accessToken: "must-not-be-returned",
    ipAddress: "192.0.2.1",
  },
  createdAt: new Date("2026-12-03T05:30:00.000Z"),
  platformAdmin: { email: "platform@example.test", role: "PLATFORM_ADMIN" },
  ...overrides,
});

const businessEvent = (overrides = {}) => ({
  id: "business-event-1",
  organisationId: "organisation-1",
  actorUserId: "business-user-1",
  action: "INVOICE_CREATED",
  entityType: "Invoice",
  entityId: "invoice-1",
  metadata: {
    currency: "INR",
    customerEmail: "private@example.test",
    token: "must-not-be-returned",
    reason: "free-form private text",
  },
  createdAt: new Date("2026-12-03T05:00:00.000Z"),
  organisation: { id: "organisation-1", name: "Example Organisation" },
  ...overrides,
});

test("global audit listing merges persisted sources, sorts stably, and redacts metadata", async () => {
  const controller = createPlatformAdminAuditController({
    clock: () => now,
    db: baseDb({
      platformAuditLog: {
        findMany: async () => [platformEvent()],
        count: async () => 1,
        groupBy: async () => [],
      },
      auditLog: {
        findMany: async () => [businessEvent()],
        count: async () => 1,
        groupBy: async () => [],
      },
      user: {
        ...emptyModel,
        findMany: async ({ where }) => {
          if (where.id?.in?.includes("business-user-1")) {
            return [{
              id: "business-user-1",
              organisationId: "organisation-1",
              name: "Business Actor",
              email: "actor@example.test",
              role: "ADMIN",
            }];
          }
          if (where.id?.in?.includes("user-2")) {
            return [{ id: "user-2", organisationId: "organisation-1" }];
          }
          return [];
        },
      },
      organisation: {
        ...emptyModel,
        findMany: async ({ where }) => {
          if (where.id?.in?.includes("organisation-1")) {
            return [{ id: "organisation-1", name: "Example Organisation" }];
          }
          return [];
        },
      },
    }),
  });
  const res = response();
  await controller.listAuditLogs({ query: {} }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.pagination.total, 2);
  assert.deepEqual(res.body.events.map((event) => event.id), [
    "PLATFORM_ADMIN:platform-event-1",
    "ORGANISATION:business-event-1",
  ]);
  assert.equal(res.body.events[0].organisation.name, "Example Organisation");
  assert.equal(res.body.events[0].actorEmail, "platform@example.test");
  assert.equal(res.body.events[1].actorName, "Business Actor");
  assert.equal(res.body.events[1].actorRoleIsCurrent, true);
  assert.equal(res.body.events[0].category, "business_users");
  assert.equal(res.body.events[1].outcome, "NOT_RECORDED");
  assert.deepEqual(res.body.events[0].metadata, {
    status: "INACTIVE",
    previousStatus: "ACTIVE",
  });
  assert.equal(JSON.stringify(res.body).includes("must-not-be-returned"), false);
  assert.equal(JSON.stringify(res.body).includes("private@example.test"), false);
});

test("search, organisation, actor role, action, dates, and pagination are applied server-side", async () => {
  let platformWhere;
  let businessWhere;
  let listedIds;
  let actorWhere;
  const controller = createPlatformAdminAuditController({
    clock: () => now,
    db: baseDb({
      platformAdmin: {
        ...emptyModel,
        findMany: async () => [],
      },
      user: {
        ...emptyModel,
        findMany: async ({ where, select }) => {
          if (where.organisationId === "organisation-1") return [{ id: "business-user-1" }];
          if (where.AND) {
            actorWhere = where;
            return [{ id: "business-user-1" }];
          }
          if (where.id?.in) return [];
          if (select?.id) return [];
          return [];
        },
      },
      platformAuditLog: {
        findMany: async ({ where }) => {
          platformWhere = where;
          return [];
        },
        count: async () => 0,
        groupBy: async () => [],
      },
      auditLog: {
        findMany: async ({ where, take, orderBy }) => {
          businessWhere = where;
          assert.equal(take, 2);
          assert.deepEqual(orderBy, [{ createdAt: "desc" }, { id: "desc" }]);
          const events = [
            businessEvent({ id: "event-c", createdAt: new Date("2026-12-02T10:00:00.000Z") }),
            businessEvent({ id: "event-b", createdAt: new Date("2026-12-02T11:00:00.000Z") }),
          ];
          listedIds = events.map(({ id }) => id);
          return events;
        },
        count: async () => 3,
        groupBy: async () => [],
      },
    }),
  });
  const res = response();
  await controller.listAuditLogs({
    query: {
      search: "actor@example.test",
      actorRole: "ADMIN",
      action: "INVOICE",
      organisationId: "organisation-1",
      dateFrom: "2026-12-01",
      dateTo: "2026-12-03",
      page: "2",
      pageSize: "1",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(listedIds, ["event-c", "event-b"]);
  assert.equal(res.body.pagination.page, 2);
  assert.equal(res.body.pagination.total, 3);
  assert.ok(businessWhere.AND.some((condition) => condition.organisationId === "organisation-1"));
  assert.ok(businessWhere.AND.some((condition) => condition.action?.contains === "INVOICE"));
  assert.ok(businessWhere.AND.some((condition) => condition.createdAt?.gte instanceof Date));
  assert.ok(businessWhere.AND.some((condition) => condition.actorUserId?.in));
  assert.ok(actorWhere.AND.some((condition) => condition.organisationId === "organisation-1"));
  const platformOrganisationScope = platformWhere.AND.find((condition) => condition.OR);
  assert.ok(platformOrganisationScope.OR.some((condition) =>
    condition.entityType?.equals === "BUSINESS_USER" &&
    condition.entityId?.in?.includes("business-user-1"),
  ));
});

test("audit details resolve actor only within its organisation and expose only allowlisted metadata", async () => {
  const controller = createPlatformAdminAuditController({
    db: baseDb({
      auditLog: {
        ...emptyModel,
        findUnique: async () => businessEvent({
          entityId: "eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOiIxMjM0NTY3ODkwIn0.signaturevalue123456",
          metadata: {
            status: "POSTED",
            customerId: "private-customer-id",
            passwordHash: "private-hash",
            ipAddress: "192.0.2.1",
            changedFields: ["status", "name", "password"],
          },
        }),
      },
      user: {
        ...emptyModel,
        findUnique: async () => ({
          id: "business-user-1",
          organisationId: "organisation-1",
          name: "Business Actor",
          email: "actor@example.test",
          role: "ADMIN",
        }),
      },
    }),
  });
  const res = response();
  await controller.getAuditEvent({
    params: { eventId: "ORGANISATION:business-event-1" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.event.actorEmail, "actor@example.test");
  assert.equal(res.body.event.entityReference, "[redacted]");
  assert.deepEqual(res.body.event.metadata, {
    status: "POSTED",
    changedFields: ["status", "name"],
  });
  assert.equal(res.body.event.ipAddress, undefined);
  assert.equal(JSON.stringify(res.body).includes("private-customer-id"), false);
  assert.equal(JSON.stringify(res.body).includes("private-hash"), false);
});

test("business audit details do not reveal an actor from another organisation", async () => {
  const controller = createPlatformAdminAuditController({
    db: baseDb({
      auditLog: {
        ...emptyModel,
        findUnique: async () => businessEvent(),
      },
      user: {
        ...emptyModel,
        findUnique: async () => ({
          id: "business-user-1",
          organisationId: "different-organisation",
          name: "Out-of-scope Actor",
          email: "private@example.test",
          role: "ADMIN",
        }),
      },
    }),
  });
  const res = response();
  await controller.getAuditEvent({
    params: { eventId: "ORGANISATION:business-event-1" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.event.actorName, "Unavailable");
  assert.equal(res.body.event.actorEmail, null);
  assert.equal(res.body.event.actorRole, "Not recorded");
  assert.equal(JSON.stringify(res.body).includes("private@example.test"), false);
});

test("details reject malformed source IDs and invalid filters before database reads", async () => {
  let databaseCalled = false;
  const controller = createPlatformAdminAuditController({
    db: baseDb({
      platformAuditLog: {
        ...emptyModel,
        findUnique: async () => { databaseCalled = true; return null; },
      },
      auditLog: {
        ...emptyModel,
        findMany: async () => { databaseCalled = true; return []; },
      },
    }),
  });
  const invalidDetail = response();
  await controller.getAuditEvent({ params: { eventId: "unknown:event" } }, invalidDetail);
  assert.equal(invalidDetail.statusCode, 400);
  const invalidFilter = response();
  await controller.listAuditLogs({
    query: { dateFrom: "2026-12-03", dateTo: "2026-12-01" },
  }, invalidFilter);
  assert.equal(invalidFilter.statusCode, 400);
  assert.equal(databaseCalled, false);
});

test("database failures return an explicit generic error without leaking database details", async () => {
  const controller = createPlatformAdminAuditController({
    db: baseDb({
      auditLog: {
        ...emptyModel,
        findMany: async () => { throw new Error("database credentials and query details"); },
      },
      platformAuditLog: {
        ...emptyModel,
        count: async () => 0,
      },
    }),
  });
  const res = response();
  await controller.listAuditLogs({ query: {} }, res);
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, "Unable to load platform audit records.");
  assert.equal(JSON.stringify(res.body).includes("credentials"), false);
});

test("filter options and activity summary reflect persisted records only", async () => {
  const controller = createPlatformAdminAuditController({
    clock: () => now,
    db: baseDb({
      platformAuditLog: {
        ...emptyModel,
        groupBy: async () => [{ action: "ORGANISATION_SUSPENDED", entityType: "ORGANISATION" }],
        count: async ({ where } = {}) => where ? 2 : 5,
      },
      auditLog: {
        ...emptyModel,
        groupBy: async () => [{ action: "SUBSCRIPTION_PAYMENT_EVENT_REJECTED", entityType: "BILLING_PAYMENT" }],
        count: async ({ where } = {}) => where ? 3 : 7,
      },
      platformAdmin: {
        ...emptyModel,
        groupBy: async () => [{ role: "PLATFORM_ADMIN" }],
      },
      user: {
        ...emptyModel,
        groupBy: async () => [{ role: "ADMIN" }],
      },
      organisation: {
        ...emptyModel,
        findMany: async () => [{ id: "organisation-1", name: "Example Organisation" }],
      },
    }),
  });

  const optionsResponse = response();
  await controller.getAuditFilterOptions({}, optionsResponse);
  assert.deepEqual(optionsResponse.body.filterOptions.categories.map(({ id }) => id).sort(), [
    "organisations",
    "platform_billing",
  ]);
  assert.deepEqual(optionsResponse.body.filterOptions.outcomes, ["FAILURE", "NOT_RECORDED"]);

  const summaryResponse = response();
  await controller.getAuditSummary({}, summaryResponse);
  assert.deepEqual(summaryResponse.body.summary, {
    totalEvents: 12,
    platformAdminEvents: 5,
    organisationEvents: 7,
    last24Hours: 5,
    asOf: now,
  });
});

test("category mapping and metadata allowlist exclude unsupported or sensitive values", () => {
  assert.equal(classifyAuditEvent({ action: "BUSINESS_USER_ACTIVATED", entityType: "BUSINESS_USER" }), "business_users");
  assert.equal(classifyAuditEvent({ action: "INVOICE_CREATED", entityType: "Invoice" }), "invoices");
  assert.equal(classifyAuditEvent({ action: "ORGANIZATION_SUBSCRIPTION_AUTO_RENEW_DISABLED", entityType: "Subscription" }), "subscriptions");
  assert.equal(classifyAuditEvent({ action: "PLATFORM_INVOICE_CREATED", entityType: "BillingInvoice" }), "invoices");
  assert.equal(classifyAuditEvent({ action: "SUBSCRIPTION_PAYMENT_EVENT_REJECTED", entityType: "BILLING_PAYMENT" }), "platform_billing");
  assert.deepEqual(sanitizeAuditMetadata({
    status: "ACTIVE",
    reason: "free-form",
    accessToken: "secret",
    changedFields: ["status", "token"],
  }), {
    status: "ACTIVE",
    changedFields: ["status"],
  });
});
