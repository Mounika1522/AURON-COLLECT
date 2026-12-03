import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import platformAdminRoutes from "./platform-admin.routes.js";

const notificationRoutes = [
  ["/notifications/summary", "get"],
  ["/notifications/filter-options", "get"],
  ["/notifications/preferences", "get"],
  ["/notifications/templates", "get"],
  ["/notifications/templates/:templateId", "get"],
  ["/notifications/delivery/:attemptId", "get"],
  ["/notifications", "get"],
  ["/notifications/:notificationId", "get"],
];

test("notification endpoints require an authenticated MFA-complete Platform Admin session", async (t) => {
  const app = express();
  app.use("/api/platform-admin", platformAdminRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/platform-admin`;
  const paths = [
    "/notifications/summary",
    "/notifications/filter-options",
    "/notifications/preferences",
    "/notifications/templates",
    "/notifications/templates/template-id",
    "/notifications/delivery/attempt-id",
    "/notifications",
    "/notifications/ATTEMPT%3Aattempt-id",
  ];

  for (const path of paths) {
    for (const headers of [
      {},
      { Cookie: "auron_staff_session=staff-token" },
      { Cookie: "auron_customer_session=customer-token" },
      { Authorization: "Bearer platform-token" },
    ]) {
      const response = await fetch(`${baseUrl}${path}`, { headers });
      assert.equal(response.status, 401, `${path} requires Platform Admin MFA`);
    }
  }
});

test("all notification APIs enforce notifications.read and remain read-only", () => {
  const routes = platformAdminRoutes.stack
    .filter((layer) => layer.route && layer.route.path.startsWith("/notifications"));
  assert.deepEqual(
    routes.map((layer) => [layer.route.path, Object.keys(layer.route.methods)]),
    notificationRoutes.map(([path, method]) => [path, [method]]),
  );

  for (const route of routes) {
    const permissionMiddleware = route.route.stack[0].handle;
    let nextCalled = false;
    const response = {
      statusCode: null,
      status(code) { this.statusCode = code; return this; },
      json() { return this; },
    };
    permissionMiddleware(
      { platformAdmin: { mfaVerifiedAt: new Date(), permissions: [] } },
      response,
      () => { nextCalled = true; },
    );
    assert.equal(response.statusCode, 403);
    assert.equal(nextCalled, false);

    nextCalled = false;
    permissionMiddleware(
      { platformAdmin: { mfaVerifiedAt: new Date(), permissions: ["notifications.read"] } },
      response,
      () => { nextCalled = true; },
    );
    assert.equal(nextCalled, true);
  }
});
