import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import platformAdminRoutes from "./platform-admin.routes.js";

const settingsRoutes = [
  ["/settings", "get", "settings.read"],
  ["/settings/platform-information", "patch", "settings.manage"],
  ["/settings/application-preferences", "patch", "settings.manage"],
  ["/settings/security", "get", "settings.read"],
  ["/settings/email", "get", "settings.read"],
  ["/settings/subscriptions", "get", "settings.read"],
];

test("settings endpoints require an authenticated MFA-complete Platform Admin session", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/api/platform-admin", platformAdminRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/platform-admin`;

  for (const [path, method] of settingsRoutes) {
    for (const headers of [
      {},
      { Cookie: "auron_staff_session=staff-token" },
      { Cookie: "auron_customer_session=customer-token" },
      { Authorization: "Bearer platform-token" },
    ]) {
      const response = await fetch(`${baseUrl}${path}`, {
        method: method.toUpperCase(),
        headers,
        ...(method === "patch" ? { body: JSON.stringify({ companyName: "Example" }) } : {}),
      });
      assert.equal(response.status, 401, `${method.toUpperCase()} ${path} requires Platform Admin MFA`);
    }
  }
});

test("settings reads and writes enforce distinct deny-by-default permissions", () => {
  const routes = platformAdminRoutes.stack
    .filter((layer) => layer.route && layer.route.path.startsWith("/settings"));
  assert.deepEqual(
    routes.map((layer) => [layer.route.path, Object.keys(layer.route.methods)]),
    settingsRoutes.map(([path, method]) => [path, [method]]),
  );

  for (const [path, method, permission] of settingsRoutes) {
    const route = routes.find((layer) => layer.route.path === path);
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
    assert.equal(response.statusCode, 403, `${method} ${path} denies missing ${permission}`);
    assert.equal(nextCalled, false);

    nextCalled = false;
    permissionMiddleware(
      { platformAdmin: { mfaVerifiedAt: new Date(), permissions: [permission] } },
      response,
      () => { nextCalled = true; },
    );
    assert.equal(nextCalled, true);
  }
});
