import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformAdminDashboardController } from "./platform-admin-dashboard.controller.js";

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

test("returns aggregate dashboard metrics after a successful database query", async () => {
  const controller = createPlatformAdminDashboardController({
    clock: () => new Date("2026-12-15T12:00:00.000Z"),
    db: {
      organisation: {
        count: async () => 0,
        groupBy: async () => [],
      },
      user: { count: async () => 0 },
      customer: { count: async () => 0 },
      subscription: {
        count: async () => 0,
        groupBy: async () => [],
      },
      receipt: { groupBy: async () => [] },
      $queryRaw: async () => [],
    },
  });
  const response = createResponse();

  await controller.getMetrics({}, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.metrics.totalOrganisations, 0);
  assert.equal(response.body.metrics.totalBusinessUsers, 0);
  assert.equal(response.body.metrics.totalCustomers, 0);
  assert.equal(response.body.metrics.activeSubscriptions, 0);
  assert.equal(response.body.metrics.mrrByCurrency.length, 0);
  assert.equal(response.body.metrics.totalCollectionsByCurrency.length, 0);
});

test("returns a generic error and logs only a sanitized database error code", async (t) => {
  const previousError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  t.after(() => {
    console.error = previousError;
  });

  const controller = createPlatformAdminDashboardController({
    db: {
      organisation: {
        count: async () => {
          const error = new Error("sensitive database details");
          error.code = "P1001";
          throw error;
        },
        groupBy: async () => [],
      },
      user: { count: async () => 0 },
      customer: { count: async () => 0 },
      subscription: {
        count: async () => 0,
        groupBy: async () => [],
      },
      receipt: { groupBy: async () => [] },
      $queryRaw: async () => [],
    },
  });
  const response = createResponse();

  await controller.getMetrics({}, response);

  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.body, {
    success: false,
    message: "Unable to load platform dashboard metrics.",
  });
  assert.deepEqual(logged, [
    ["Platform Admin dashboard metrics failed:", "P1001"],
  ]);
});
