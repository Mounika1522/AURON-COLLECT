import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import platformAdminRoutes from "./platform-admin.routes.js";

test("organisation management endpoints reject staff, customer, and bearer-only sessions", async (t) => {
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
    ["GET", "/api/platform-admin/organisations"],
    ["GET", "/api/platform-admin/organisations/org-a"],
    ["GET", "/api/platform-admin/organisations/org-a/users"],
    ["GET", "/api/platform-admin/organisations/org-a/subscription"],
    ["GET", "/api/platform-admin/organisations/org-a/activity"],
    ["POST", "/api/platform-admin/organisations/org-a/suspend"],
    ["POST", "/api/platform-admin/organisations/org-a/reactivate"],
  ];

  for (const [method, path] of endpoints) {
    for (const headers of [
      {},
      { Cookie: "auron_staff_session=staff-token" },
      { Cookie: "auron_customer_session=customer-token" },
      { Authorization: "Bearer platform-or-staff-token" },
    ]) {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          ...headers,
          ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
        },
        ...(method === "POST" ? { body: JSON.stringify({ reason: "test" }) } : {}),
      });
      assert.equal(response.status, 401, `${method} ${path} must require an independent Platform Admin session`);
    }
  }
});
