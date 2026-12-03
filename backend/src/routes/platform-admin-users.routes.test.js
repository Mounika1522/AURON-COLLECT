import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import platformAdminRoutes from "./platform-admin.routes.js";

test("business-user endpoints require an authenticated MFA-complete Platform Admin session", async (t) => {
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
    ["GET", "/api/platform-admin/users"],
    ["GET", "/api/platform-admin/users/business-user"],
    ["POST", "/api/platform-admin/users/business-user/activate"],
    ["POST", "/api/platform-admin/users/business-user/deactivate"],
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
          ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
        },
        ...(method === "POST" ? { body: "{}" } : {}),
      });
      assert.equal(response.status, 401, `${method} ${path} requires Platform Admin MFA`);
    }
  }
});
