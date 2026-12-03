import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import platformAdminRoutes from "./platform-admin.routes.js";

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

test("subscription plan APIs require an authenticated MFA-complete Platform Admin session", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/api/platform-admin", platformAdminRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const endpoints = [
    ["GET", "/api/platform-admin/plans"],
    ["GET", "/api/platform-admin/plans/plan-id"],
    ["POST", "/api/platform-admin/plans"],
    ["PATCH", "/api/platform-admin/plans/plan-id"],
    ["PATCH", "/api/platform-admin/plans/plan-id/approvals"],
    ["PATCH", "/api/platform-admin/plans/plan-id/status"],
  ];

  for (const [method, path] of endpoints) {
    for (const headers of [
      {},
      { Cookie: "auron_staff_session=staff-token" },
      { Cookie: "auron_customer_session=customer-token" },
      { Authorization: "Bearer platform-token" },
    ]) {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          ...headers,
          ...(method !== "GET" ? { "Content-Type": "application/json" } : {}),
        },
        ...(method !== "GET" ? { body: "{}" } : {}),
      });
      assert.equal(
        response.status,
        401,
        `${method} ${path} requires Platform Admin MFA`,
      );
    }
  }
});

test("plan read and management routes enforce their distinct permissions", () => {
  const routeFor = (path, method) =>
    platformAdminRoutes.stack
      .filter((layer) => layer.route)
      .find((layer) => layer.route.path === path && layer.route.methods[method]);
  const cases = [
    ["/plans", "get", "plans.read"],
    ["/plans/:planId", "get", "plans.read"],
    ["/plans", "post", "plans.manage"],
    ["/plans/:planId", "patch", "plans.manage"],
    ["/plans/:planId/approvals", "patch", "plans.manage"],
    ["/plans/:planId/status", "patch", "plans.manage"],
  ];

  for (const [path, method, permission] of cases) {
    const route = routeFor(path, method);
    assert.ok(route, `${method.toUpperCase()} ${path} is registered`);
    const permissionMiddleware = route.route.stack[0].handle;
    const response = createResponse();
    let nextCalled = false;
    permissionMiddleware(
      { platformAdmin: { mfaVerifiedAt: new Date(), permissions: [] } },
      response,
      () => { nextCalled = true; },
    );
    assert.equal(response.statusCode, 403, `${method.toUpperCase()} ${path} denies missing ${permission}`);
    assert.equal(nextCalled, false);

    const allowed = createResponse();
    nextCalled = false;
    permissionMiddleware(
      {
        platformAdmin: {
          mfaVerifiedAt: new Date(),
          permissions: [permission],
        },
      },
      allowed,
      () => { nextCalled = true; },
    );
    assert.equal(nextCalled, true, `${method.toUpperCase()} ${path} accepts ${permission}`);
  }
});
