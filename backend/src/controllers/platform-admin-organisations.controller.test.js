import assert from "node:assert/strict";
import test from "node:test";
import {
  createPlatformAdminOrganisationsController,
} from "./platform-admin-organisations.controller.js";

const createResponse = () => ({
  statusCode: null,
  body: null,
  status(statusCode) {
    this.statusCode = statusCode;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test("organisation listing applies search, status, date range, and stable pagination", async () => {
  let findManyArgs;
  let countArgs;
  const controller = createPlatformAdminOrganisationsController({
    db: {
      organisation: {
        findMany: async (args) => {
          findManyArgs = args;
          return [{ id: "org-b", name: "Business B", status: "ACTIVE" }];
        },
        count: async (args) => {
          countArgs = args;
          return 21;
        },
        groupBy: async () => [
          { status: "ACTIVE", _count: { _all: 18 } },
          { status: "SUSPENDED", _count: { _all: 3 } },
        ],
      },
    },
  });
  const response = createResponse();

  await controller.listOrganisations({
    query: {
      page: "2",
      pageSize: "10",
      search: "billing@example.test",
      status: "ACTIVE",
      registeredFrom: "2026-01-03",
      registeredTo: "2026-01-05",
    },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.pagination.total, 21);
  assert.equal(response.body.pagination.totalPages, 3);
  assert.deepEqual(response.body.overview, {
    total: 21,
    active: 18,
    suspended: 3,
  });
  assert.equal(findManyArgs.skip, 10);
  assert.equal(findManyArgs.take, 10);
  assert.deepEqual(findManyArgs.orderBy, [
    { createdAt: "desc" },
    { id: "desc" },
  ]);
  assert.equal(findManyArgs.where.status, "ACTIVE");
  assert.deepEqual(findManyArgs.where.createdAt, {
    gte: new Date("2026-01-03T00:00:00.000Z"),
    lt: new Date("2026-01-06T00:00:00.000Z"),
  });
  assert.equal(findManyArgs.where.OR.length, 4);
  assert.deepEqual(countArgs.where, findManyArgs.where);
});

test("invalid organisation filters are rejected before database access", async () => {
  let queryCount = 0;
  const controller = createPlatformAdminOrganisationsController({
    db: {
      organisation: {
        findMany: async () => { queryCount += 1; },
        count: async () => { queryCount += 1; },
      },
    },
  });

  for (const query of [
    { page: "0" },
    { pageSize: "101" },
    { status: "PENDING" },
    { registeredFrom: "2026-02-31" },
    { registeredFrom: "2026-02-10", registeredTo: "2026-02-09" },
  ]) {
    const response = createResponse();
    await controller.listOrganisations({ query }, response);
    assert.equal(response.statusCode, 400);
    assert.equal(response.body.success, false);
  }
  assert.equal(queryCount, 0);
});

test("organisation user queries are scoped to the requested organisation", async () => {
  let userQuery;
  const controller = createPlatformAdminOrganisationsController({
    db: {
      organisation: {
        findUnique: async () => ({ id: "org-a" }),
      },
      user: {
        findMany: async (args) => {
          userQuery = args;
          return [{
            id: "staff-a",
            name: "Admin A",
            email: "admin-a@example.test",
            role: "ADMIN",
            isActive: true,
            createdAt: new Date("2026-01-01T00:00:00Z"),
          }];
        },
        count: async ({ where }) => {
          assert.deepEqual(where, { organisationId: "org-a" });
          return 1;
        },
        findFirst: async ({ where }) => {
          assert.deepEqual(where, {
            organisationId: "org-a",
            isActive: true,
            role: { in: ["OWNER", "ADMIN"] },
          });
          return { id: "staff-a" };
        },
      },
    },
  });
  const response = createResponse();

  await controller.getOrganisationUsers({
    params: { organisationId: "org-a" },
    query: { page: "1", pageSize: "10" },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(userQuery.where, { organisationId: "org-a" });
  assert.equal(userQuery.select.password, undefined);
  assert.equal(response.body.users[0].isPrimaryAdministrator, true);
});

test("subscription overview is read-only and restricted to the requested organisation", async () => {
  const queries = [];
  const controller = createPlatformAdminOrganisationsController({
    db: {
      organisation: {
        findUnique: async () => ({ id: "org-a" }),
      },
      subscription: {
        findFirst: async (args) => {
          queries.push(args);
          return null;
        },
        findMany: async (args) => {
          queries.push(args);
          return [];
        },
      },
    },
    now: () => new Date("2026-12-02T08:00:00.000Z"),
  });
  const response = createResponse();

  await controller.getOrganisationSubscription({
    params: { organisationId: "org-a" },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(queries.length, 3);
  for (const query of queries) {
    assert.equal(query.where.organisationId, "org-a");
    assert.equal(query.select.razorpaySubscriptionId, undefined);
    assert.equal(query.select.razorpayTokenId, undefined);
  }
});

test("organisation activity combines scoped audit summaries without exposing metadata", async () => {
  const auditQueries = [];
  const controller = createPlatformAdminOrganisationsController({
    db: {
      organisation: {
        findUnique: async () => ({
          id: "org-a",
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
        }),
      },
      platformAuditLog: {
        findMany: async (args) => {
          auditQueries.push(args);
          return [{
            id: "platform-event",
            action: "ORGANISATION_SUSPENDED",
            entityType: "ORGANISATION",
            createdAt: new Date("2026-01-03T00:00:00.000Z"),
            platformAdmin: { email: "admin@example.test" },
            metadata: { secret: "not selected" },
          }];
        },
        count: async ({ where }) => {
          auditQueries.push({ where });
          return 1;
        },
      },
      auditLog: {
        findMany: async (args) => {
          auditQueries.push(args);
          return [{
            id: "business-event",
            action: "INVOICE_CREATED",
            entityType: "INVOICE",
            createdAt: new Date("2026-01-02T00:00:00.000Z"),
            metadata: { private: "not selected" },
          }];
        },
        count: async ({ where }) => {
          auditQueries.push({ where });
          return 1;
        },
      },
    },
  });
  const response = createResponse();

  await controller.getOrganisationActivity({
    params: { organisationId: "org-a" },
    query: { limit: "10" },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.activity.map(({ action }) => action), [
    "ORGANISATION_SUSPENDED",
    "INVOICE_CREATED",
    "ORGANISATION_REGISTERED",
  ]);
  assert.equal(response.body.activity[0].actor, "admin@example.test");
  assert.ok(response.body.activity.every((event) => !Object.hasOwn(event, "metadata")));
  assert.deepEqual(auditQueries[0].where, {
    entityType: "ORGANISATION",
    entityId: "org-a",
  });
  assert.deepEqual(auditQueries[1].where, { organisationId: "org-a" });
});

test("suspension and reactivation update status and write actor-attributed audit rows in one transaction", async () => {
  const state = {
    id: "org-a",
    name: "Organisation A",
    status: "ACTIVE",
    suspendedAt: null,
    suspensionReason: null,
  };
  const auditEvents = [];
  const transactionCalls = [];
  const tx = {
    organisation: {
      findUnique: async () => ({ id: state.id, status: state.status }),
      updateMany: async ({ where, data }) => {
        transactionCalls.push({ where, data });
        if (state.status !== where.status) return { count: 0 };
        Object.assign(state, data);
        return { count: 1 };
      },
    },
    platformAuditLog: {
      create: async ({ data }) => {
        auditEvents.push(data);
        return data;
      },
    },
  };
  const db = {
    $transaction: async (callback) => {
      transactionCalls.push("transaction");
      return callback(tx);
    },
  };
  const controller = createPlatformAdminOrganisationsController({
    db,
    now: () => new Date("2026-12-02T08:00:00.000Z"),
  });
  const admin = { id: "platform-admin-a" };

  const suspended = createResponse();
  await controller.suspendOrganisation({
    params: { organisationId: "org-a" },
    body: { reason: "Policy review" },
    platformAdmin: admin,
  }, suspended);

  assert.equal(suspended.statusCode, 200);
  assert.equal(state.status, "SUSPENDED");
  assert.equal(state.suspendedAt.toISOString(), "2026-12-02T08:00:00.000Z");
  assert.equal(auditEvents[0].platformAdminId, admin.id);
  assert.equal(auditEvents[0].action, "ORGANISATION_SUSPENDED");
  assert.equal(auditEvents[0].entityId, "org-a");
  assert.deepEqual(auditEvents[0].metadata, {
    previousStatus: "ACTIVE",
    status: "SUSPENDED",
    reason: "Policy review",
  });

  const reactivated = createResponse();
  await controller.reactivateOrganisation({
    params: { organisationId: "org-a" },
    body: { reason: "Review complete" },
    platformAdmin: admin,
  }, reactivated);

  assert.equal(reactivated.statusCode, 200);
  assert.equal(state.status, "ACTIVE");
  assert.equal(state.suspendedAt, null);
  assert.equal(state.suspensionReason, null);
  assert.equal(auditEvents[1].action, "ORGANISATION_REACTIVATED");
  assert.equal(auditEvents[1].platformAdminId, admin.id);
  assert.equal(transactionCalls.filter((call) => call === "transaction").length, 2);
});

test("suspension rejects missing reasons and repeated transitions without audit writes", async () => {
  let transactions = 0;
  const controller = createPlatformAdminOrganisationsController({
    db: {
      $transaction: async () => {
        transactions += 1;
      },
    },
  });

  const missingReason = createResponse();
  await controller.suspendOrganisation({
    params: { organisationId: "org-a" },
    body: {},
    platformAdmin: { id: "admin-a" },
  }, missingReason);
  assert.equal(missingReason.statusCode, 400);

  const alreadySuspended = createResponse();
  const tx = {
    organisation: {
      findUnique: async () => ({ id: "org-a", status: "SUSPENDED" }),
    },
  };
  const suspendedController = createPlatformAdminOrganisationsController({
    db: {
      $transaction: async (callback) => {
        transactions += 1;
        return callback(tx);
      },
    },
  });
  await suspendedController.suspendOrganisation({
    params: { organisationId: "org-a" },
    body: { reason: "Duplicate" },
    platformAdmin: { id: "admin-a" },
  }, alreadySuspended);

  assert.equal(alreadySuspended.statusCode, 409);
  assert.equal(transactions, 1);
});
