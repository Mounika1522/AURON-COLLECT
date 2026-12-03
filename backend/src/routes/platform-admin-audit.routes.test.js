import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import platformAdminRoutes from "./platform-admin.routes.js";

const auditRoutes = [
  ["/audit-logs/summary", "get"],
  ["/audit-logs/filter-options", "get"],
  ["/audit-logs", "get"],
  ["/audit-logs/:eventId", "get"],
];

test("global audit endpoints require an authenticated MFA-complete Platform Admin session", async (t) => {
  const app = express();
  app.use("/api/platform-admin", platformAdminRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/platform-admin`;

  for (const [path] of auditRoutes) {
    const response = await fetch(`${baseUrl}${path.replace(":eventId", "PLATFORM_ADMIN%3Aevent-id")}`);
    assert.equal(response.status, 401, `${path} requires Platform Admin MFA`);
  }
});

test("all audit endpoints enforce audit.read and expose no write actions", () => {
  const routes = platformAdminRoutes.stack
    .filter((layer) => layer.route && layer.route.path.startsWith("/audit-logs"));
  assert.deepEqual(
    routes.map((layer) => [layer.route.path, Object.keys(layer.route.methods)]),
    auditRoutes.map(([path, method]) => [path, [method]]),
  );

  for (const route of routes) {
    const permissionMiddleware = route.route.stack[0].handle;
    let nextCalled = false;
    const response = {
      statusCode: null,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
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
      { platformAdmin: { mfaVerifiedAt: new Date(), permissions: ["audit.read"] } },
      response,
      () => { nextCalled = true; },
    );
    assert.equal(nextCalled, true);
  }
});
