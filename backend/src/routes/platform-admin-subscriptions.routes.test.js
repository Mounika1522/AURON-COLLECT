import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import platformAdminRoutes from "./platform-admin.routes.js";

test("subscription endpoints require an authenticated MFA-complete Platform Admin session", async (t) => {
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
    ["GET", "/api/platform-admin/subscriptions"],
    ["GET", "/api/platform-admin/subscriptions/analytics"],
    ["GET", "/api/platform-admin/subscriptions/subscription-id"],
    ["GET", "/api/platform-admin/subscriptions/subscription-id/payments"],
    ["POST", "/api/platform-admin/subscriptions/subscription-id/disable-auto-renew"],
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
      assert.equal(response.status, 401, `${method} ${path} requires Platform Admin MFA`);
    }
  }
});

test("subscription read and auto-renew management routes require distinct permissions", () => {
  const routeFor = (path, method) =>
    platformAdminRoutes.stack
      .filter((layer) => layer.route)
      .find((layer) => layer.route.path === path && layer.route.methods[method]);
  const cases = [
    ["/subscriptions", "get", "subscriptions.read"],
    ["/subscriptions/analytics", "get", "subscriptions.read"],
    ["/subscriptions/:subscriptionId", "get", "subscriptions.read"],
    ["/subscriptions/:subscriptionId/payments", "get", "subscriptions.read"],
    ["/subscriptions/:subscriptionId/disable-auto-renew", "post", "subscriptions.manage"],
  ];

  for (const [path, method, permission] of cases) {
    const route = routeFor(path, method);
    assert.ok(route, `${method.toUpperCase()} ${path} is registered`);
    const permissionMiddleware = route.route.stack[0].handle;
    let nextCalled = false;
    const denied = {
      statusCode: null,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    permissionMiddleware(
      { platformAdmin: { mfaVerifiedAt: new Date(), permissions: [] } },
      denied,
      () => { nextCalled = true; },
    );
    assert.equal(denied.statusCode, 403);
    assert.equal(nextCalled, false);

    nextCalled = false;
    permissionMiddleware(
      {
        platformAdmin: {
          mfaVerifiedAt: new Date(),
          permissions: [permission],
        },
      },
      denied,
      () => { nextCalled = true; },
    );
    assert.equal(nextCalled, true);
  }

  const registeredPaths = platformAdminRoutes.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path);
  assert.equal(registeredPaths.includes("/subscriptions/:subscriptionId/cancel"), false);
  assert.equal(registeredPaths.includes("/subscriptions/:subscriptionId/reactivate"), false);
  assert.equal(registeredPaths.includes("/subscriptions/:subscriptionId/schedule-plan-change"), false);
});
