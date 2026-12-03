import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import platformAdminRoutes from "./platform-admin.routes.js";

test("billing endpoints require an authenticated MFA-complete Platform Admin session", async (t) => {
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
    "/billing/summary",
    "/billing/filter-options",
    "/billing/analytics",
    "/billing/platform-invoices",
    "/billing/platform-invoices/invoice-id",
    "/billing/platform-invoices/invoice-id/pdf",
    "/billing/business-invoices",
    "/billing/business-invoices/invoice-id",
  ];

  for (const path of endpoints) {
    for (const headers of [
      {},
      { Cookie: "auron_staff_session=staff-token" },
      { Cookie: "auron_customer_session=customer-token" },
      { Authorization: "Bearer platform-token" },
    ]) {
      const response = await fetch(`${baseUrl}/api/platform-admin${path}`, { headers });
      assert.equal(response.status, 401, `${path} requires Platform Admin MFA`);
    }
  }
});

test("billing routes enforce finance.read and expose read-only endpoints", () => {
  const billingPaths = [
    "/billing/summary",
    "/billing/filter-options",
    "/billing/analytics",
    "/billing/platform-invoices",
    "/billing/platform-invoices/:invoiceId",
    "/billing/platform-invoices/:invoiceId/pdf",
    "/billing/business-invoices",
    "/billing/business-invoices/:invoiceId",
  ];
  const routes = platformAdminRoutes.stack
    .filter((layer) => layer.route && layer.route.path.startsWith("/billing/"));

  assert.deepEqual(
    routes.map((layer) => layer.route.path).sort(),
    [...billingPaths].sort(),
  );
  for (const route of routes) {
    assert.deepEqual(Object.keys(route.route.methods), ["get"]);
    const requirePermission = route.route.stack[0].handle;
    let nextCalled = false;
    const response = {
      statusCode: null,
      status(code) { this.statusCode = code; return this; },
      json() { return this; },
    };
    requirePermission(
      { platformAdmin: { mfaVerifiedAt: new Date(), permissions: [] } },
      response,
      () => { nextCalled = true; },
    );
    assert.equal(response.statusCode, 403);
    assert.equal(nextCalled, false);

    nextCalled = false;
    requirePermission(
      {
        platformAdmin: {
          mfaVerifiedAt: new Date(),
          permissions: ["finance.read"],
        },
      },
      response,
      () => { nextCalled = true; },
    );
    assert.equal(nextCalled, true);
  }
});
