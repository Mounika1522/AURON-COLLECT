import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformAdminUsersController } from "./platform-admin-users.controller.js";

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

test("business user listing filters, paginates stably, and returns lookup options", async () => {
  let listArgs;
  let countArgs;
  const controller = createPlatformAdminUsersController({
    db: {
      user: {
        findMany: async (args) => {
          if (args.distinct) return [{ role: "ADMIN" }, { role: "USER" }];
          listArgs = args;
          return [{
            id: "business-user",
            name: "Example",
            email: "example@example.test",
            role: "ADMIN",
            isActive: true,
            createdAt: new Date("2026-03-04T00:00:00Z"),
            organisation: { id: "org-a", name: "Auron" },
          }];
        },
        count: async (args) => {
          countArgs = args;
          return 21;
        },
      },
      organisation: {
        findMany: async () => [{ id: "org-a", name: "Auron" }],
      },
    },
  });
  const response = createResponse();

  await controller.listBusinessUsers({
    query: {
      page: "2",
      pageSize: "10",
      search: "Auron",
      organisationId: "org-a",
      role: "ADMIN",
      status: "ACTIVE",
      registeredFrom: "2026-03-01",
      registeredTo: "2026-03-04",
    },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.pagination.total, 21);
  assert.equal(response.body.pagination.totalPages, 3);
  assert.deepEqual(listArgs.orderBy, [
    { createdAt: "desc" },
    { id: "desc" },
  ]);
  assert.equal(listArgs.skip, 10);
  assert.equal(listArgs.take, 10);
  assert.equal(listArgs.where.organisationId, "org-a");
  assert.equal(listArgs.where.role, "ADMIN");
  assert.equal(listArgs.where.isActive, true);
  assert.equal(listArgs.where.OR[0].name.contains, "Auron");
  assert.equal(listArgs.where.OR[1].email.contains, "Auron");
  assert.equal(listArgs.where.OR[2].organisation.is.name.contains, "Auron");
  assert.deepEqual(listArgs.where.createdAt, {
    gte: new Date("2026-03-01T00:00:00.000Z"),
    lt: new Date("2026-03-05T00:00:00.000Z"),
  });
  assert.deepEqual(countArgs.where, listArgs.where);
  assert.equal(listArgs.select.password, undefined);
  assert.equal(response.body.roles.includes("ADMIN"), true);
});

test("invalid list filters fail before database access", async () => {
  let queryCount = 0;
  const controller = createPlatformAdminUsersController({
    db: {
      user: {
        findMany: async () => { queryCount += 1; },
        count: async () => { queryCount += 1; },
      },
      organisation: { findMany: async () => { queryCount += 1; } },
    },
  });
  for (const query of [
    { page: "0" },
    { pageSize: "101" },
    { status: "SUSPENDED" },
    { role: "admin" },
    { registeredFrom: "2026-02-31" },
    { registeredFrom: "2026-03-02", registeredTo: "2026-03-01" },
  ]) {
    const response = createResponse();
    await controller.listBusinessUsers({ query }, response);
    assert.equal(response.statusCode, 400);
    assert.equal(response.body.success, false);
  }
  assert.equal(queryCount, 0);
});

test("business user detail excludes credentials and returns only safe activity fields", async () => {
  const queries = [];
  const controller = createPlatformAdminUsersController({
    db: {
      user: {
        findUnique: async (args) => {
          queries.push(args);
          return {
            id: "user-a",
            name: "Employee",
            email: "employee@example.test",
            role: "USER",
            isActive: true,
            createdAt: new Date("2026-03-01T00:00:00Z"),
            organisationId: "org-a",
            organisation: {
              id: "org-a",
              name: "Auron",
              status: "ACTIVE",
              createdAt: new Date("2026-01-01T00:00:00Z"),
            },
          };
        },
      },
      platformAuditLog: {
        findMany: async (args) => {
          queries.push(args);
          return [{
            action: "BUSINESS_USER_DEACTIVATED",
            createdAt: new Date("2026-03-02T00:00:00Z"),
            platformAdmin: { email: "admin@example.test" },
          }];
        },
      },
      auditLog: {
        findMany: async (args) => {
          queries.push(args);
          return [{
            action: "USER_UPDATED",
            createdAt: new Date("2026-03-01T00:00:00Z"),
          }];
        },
      },
    },
  });
  const response = createResponse();

  await controller.getBusinessUser({ params: { userId: "user-a" } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.user.organisation.name, "Auron");
  assert.equal(response.body.activity.length, 2);
  assert.equal(response.body.user.password, undefined);
  assert.equal(response.body.user.passwordHash, undefined);
  assert.equal(response.body.activity[0].actor, "admin@example.test");
  assert.equal(queries[0].select.password, undefined);
  assert.equal(queries[0].select.passwordResetToken, undefined);
  assert.equal(queries[2].where.organisationId, "org-a");
});

test("customer portal accounts cannot be returned as business user details", async () => {
  const controller = createPlatformAdminUsersController({
    db: {
      user: { findUnique: async () => null },
    },
  });
  const response = createResponse();
  await controller.getBusinessUser({
    params: { userId: "customer-portal-account-id" },
  }, response);
  assert.equal(response.statusCode, 404);
});

test("deactivation refuses the final active organisation administrator", async () => {
  const controller = createPlatformAdminUsersController({
    db: {
      $transaction: async (callback) => callback({
        user: {
          findUnique: async () => ({
            id: "admin-a",
            name: "Only Admin",
            email: "admin@example.test",
            role: "ADMIN",
            isActive: true,
            organisationId: "org-a",
            organisation: { id: "org-a", name: "Auron", status: "ACTIVE" },
          }),
          count: async () => 1,
        },
      }),
    },
  });
  const response = createResponse();

  await controller.setBusinessUserStatus(false)(
    { params: { userId: "admin-a" }, body: {}, platformAdmin: { id: "platform-a" } },
    response,
  );

  assert.equal(response.statusCode, 409);
  assert.match(response.body.message, /last active OWNER or ADMIN/);
});

test("status changes invalidate sessions and audit within the same transaction", async () => {
  let transactionOptions;
  let updateArgs;
  let auditArgs;
  const tx = {
    user: {
      findUnique: async ({ where }) => where.id === "user-a"
        ? {
            id: "user-a",
            name: "Employee",
            email: "employee@example.test",
            role: "USER",
            isActive: false,
            createdAt: new Date("2026-03-01T00:00:00Z"),
            organisationId: "org-a",
            organisation: { id: "org-a", name: "Auron", status: "ACTIVE" },
          }
        : {
            id: "user-a",
            name: "Employee",
            email: "employee@example.test",
            role: "USER",
            isActive: true,
            createdAt: new Date("2026-03-01T00:00:00Z"),
            organisation: { id: "org-a", name: "Auron" },
          },
      updateMany: async (args) => {
        updateArgs = args;
        return { count: 1 };
      },
    },
    platformAuditLog: {
      create: async ({ data }) => {
        auditArgs = data;
        return data;
      },
    },
  };
  const controller = createPlatformAdminUsersController({
    db: {
      $transaction: async (callback, options) => {
        transactionOptions = options;
        return callback(tx);
      },
    },
  });
  const response = createResponse();

  await controller.setBusinessUserStatus(true)(
    { params: { userId: "user-a" }, body: {}, platformAdmin: { id: "pa-1" } },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.user.password, undefined);
  assert.deepEqual(transactionOptions, { isolationLevel: "Serializable" });
  assert.deepEqual(updateArgs.data, {
    isActive: true,
    sessionVersion: { increment: 1 },
  });
  assert.equal(auditArgs.platformAdminId, "pa-1");
  assert.equal(auditArgs.action, "BUSINESS_USER_ACTIVATED");
  assert.equal(auditArgs.entityType, "BUSINESS_USER");
  assert.equal(auditArgs.entityId, "user-a");
});

test("deactivation changes account status and records an administrative audit event", async () => {
  let updateData;
  let auditEvent;
  let userReadCount = 0;
  const tx = {
    user: {
      findUnique: async () => {
        userReadCount += 1;
        return userReadCount === 1
          ? {
            id: "user-a",
            name: "Employee",
            email: "employee@example.test",
            role: "USER",
            isActive: true,
            createdAt: new Date("2026-03-01T00:00:00Z"),
            organisationId: "org-a",
            organisation: { id: "org-a", name: "Auron", status: "ACTIVE" },
          }
          : {
            id: "user-a",
            name: "Employee",
            email: "employee@example.test",
            role: "USER",
            isActive: false,
            createdAt: new Date("2026-03-01T00:00:00Z"),
            organisation: { id: "org-a", name: "Auron" },
          };
      },
      updateMany: async ({ data }) => {
        updateData = data;
        return { count: 1 };
      },
    },
    platformAuditLog: {
      create: async ({ data }) => {
        auditEvent = data;
        return data;
      },
    },
  };
  const controller = createPlatformAdminUsersController({
    db: { $transaction: async (callback) => callback(tx) },
  });
  const response = createResponse();

  await controller.setBusinessUserStatus(false)(
    { params: { userId: "user-a" }, body: {}, platformAdmin: { id: "pa-1" } },
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.user.isActive, false);
  assert.deepEqual(updateData, {
    isActive: false,
    sessionVersion: { increment: 1 },
  });
  assert.equal(auditEvent.action, "BUSINESS_USER_DEACTIVATED");
  assert.equal(auditEvent.entityType, "BUSINESS_USER");
});

test("status action validates the request and surfaces database failures safely", async () => {
  const invalidController = createPlatformAdminUsersController({
    db: { $transaction: async () => { throw new Error("should not run"); } },
  });
  const invalidResponse = createResponse();
  await invalidController.setBusinessUserStatus(true)(
    { params: { userId: "user-a" }, body: { role: "OWNER" } },
    invalidResponse,
  );
  assert.equal(invalidResponse.statusCode, 400);

  const failingController = createPlatformAdminUsersController({
    db: {
      $transaction: async () => {
        const error = new Error("private database detail");
        error.code = "P1001";
        throw error;
      },
    },
  });
  const previousError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  try {
    const failureResponse = createResponse();
    await failingController.setBusinessUserStatus(true)(
      { params: { userId: "user-a" }, body: {}, platformAdmin: { id: "pa-1" } },
      failureResponse,
    );
    assert.equal(failureResponse.statusCode, 500);
    assert.doesNotMatch(JSON.stringify(failureResponse.body), /private database detail/);
    assert.deepEqual(logged, [
      ["Platform business user request failed:", "P1001"],
    ]);
  } finally {
    console.error = previousError;
  }
});
