import assert from "node:assert/strict";
import test from "node:test";
import subscriptionRoutes from "./subscription.routes.js";

test("Business subscription routes omit SaaS usage and billing-document APIs", () => {
  const paths = subscriptionRoutes.stack
    .filter((layer) => layer.route)
    .map((layer) => layer.route.path);

  assert.ok(paths.includes("/plans"));
  assert.ok(paths.includes("/current"));
  assert.ok(paths.includes("/orders"));
  assert.ok(paths.includes("/orders/verify"));
  assert.ok(paths.includes("/:id/enable-auto-renew"));
  assert.ok(paths.includes("/:id/disable-auto-renew"));
  assert.equal(paths.includes("/usage"), false);
  assert.equal(paths.includes("/billing/history"), false);
  assert.equal(paths.some((path) => path.startsWith("/billing/invoices/")), false);
});
