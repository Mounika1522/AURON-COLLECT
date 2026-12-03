import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

test("Plans & Upgrade shows official and published plans without SaaS billing history", async (t) => {
  const vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  t.after(() => vite.close());

  const { default: OrganizationSubscriptionPlans } = await vite.ssrLoadModule(
    "/src/components/OrganizationSubscriptionPlans.jsx",
  );
  const commonProps = {
    plans: [
      {
        code: "STARTER",
        isBuiltIn: true,
        currency: "INR",
        monthlyPrice: "999.00",
      },
      {
        code: "CUSTOM_PUBLISHED",
        name: "Custom Published",
        description: "Published by Platform Admin",
        features: ["Published feature"],
        currency: "INR",
        monthlyPrice: "1500.00",
        yearlyPrice: "15000.00",
        isActive: true,
        pricingStatus: "APPROVED",
        limitsStatus: "APPROVED",
      },
      {
        code: "CUSTOM_PENDING",
        name: "Custom Pending",
        currency: "INR",
        monthlyPrice: "2500.00",
        isActive: true,
        pricingStatus: "PENDING_APPROVAL",
        limitsStatus: "APPROVED",
      },
    ],
    billingConfiguration: { available: true, mode: "test" },
    currentSubscription: null,
    billingCycle: "MONTHLY",
    onBillingCycleChange: () => {},
    isProcessing: false,
    isLoading: false,
    onCheckout: () => {},
    onToggleAutoRenew: () => {},
    onContactSales: () => {},
    bgCard: "bg-card",
    bgSurface: "bg-surface",
    textMuted: "text-muted",
  };
  const ownerMarkup = renderToStaticMarkup(
    React.createElement(OrganizationSubscriptionPlans, {
      ...commonProps,
      role: "OWNER",
    }),
  );

  assert.match(ownerMarkup, /Plans &amp; Upgrade/);
  assert.match(ownerMarkup, /STARTER/);
  assert.match(ownerMarkup, /GROWTH/);
  assert.match(ownerMarkup, /BUSINESS/);
  assert.match(ownerMarkup, /ENTERPRISE/);
  assert.match(ownerMarkup, /Custom Published/);
  assert.doesNotMatch(ownerMarkup, /Custom Pending/);
  assert.match(ownerMarkup, /Subscribe/);
  assert.doesNotMatch(ownerMarkup, /Billing History|Usage Overview|Receipt PDF|Invoice PDF/);

  const employeeMarkup = renderToStaticMarkup(
    React.createElement(OrganizationSubscriptionPlans, {
      ...commonProps,
      role: "EMPLOYEE",
    }),
  );
  assert.match(employeeMarkup, /limited to organization administrators and owners/i);
  assert.doesNotMatch(employeeMarkup, /Subscribe|Custom Published/);
});
