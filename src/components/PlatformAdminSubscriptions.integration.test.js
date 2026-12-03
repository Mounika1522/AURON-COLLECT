import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/subscriptions",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});

const { act, cleanup, fireEvent, render, screen, waitFor, within } =
  await import("@testing-library/react");

let vite;
let PlatformAdminSubscriptions;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminSubscriptions } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminSubscriptions.jsx",
  ));
});

after(async () => {
  await vite.close();
  dom.window.close();
});

afterEach(() => {
  cleanup();
});

const successResponse = (payload) => ({
  ok: true,
  status: 200,
  json: async () => payload,
});

const errorResponse = (message) => ({
  ok: false,
  status: 500,
  json: async () => ({ success: false, message }),
});

const subscription = (overrides = {}) => ({
  id: "subscription-12345678",
  organisationId: "organisation-1",
  planId: "plan-growth",
  status: "ACTIVE",
  lifecycleStatus: "ACTIVE",
  billingCycle: "MONTHLY",
  startsAt: "2026-11-26T10:00:00.000Z",
  endsAt: "2026-12-26T10:00:00.000Z",
  trialEndsAt: null,
  cancelledAt: null,
  createdAt: "2026-11-26T10:00:00.000Z",
  billingAmount: "2499.00",
  currency: "INR",
  autoRenew: true,
  autoRenewRequested: true,
  nextRenewalDate: "2026-12-26T02:00:00.000Z",
  lastRenewalStatus: "SCHEDULED",
  renewalAttempts: 0,
  organisation: {
    id: "organisation-1",
    name: "Auron Example",
    status: "ACTIVE",
    createdAt: "2025-01-01T00:00:00.000Z",
  },
  plan: {
    id: "plan-growth",
    code: "GROWTH",
    name: "Growth",
    description: "Growth plan",
    currency: "INR",
    monthlyPrice: "2499.00",
    yearlyPrice: null,
    features: [],
    isActive: true,
  },
  ...overrides,
});

const listPayload = (items = [subscription()]) => ({
  success: true,
  subscriptions: items,
  filterOptions: {
    organisations: [{ id: "organisation-1", name: "Auron Example" }],
    plans: [{ id: "plan-growth", code: "GROWTH", name: "Growth" }],
    currencies: ["INR", "USD"],
  },
  pagination: { page: 1, pageSize: 25, total: items.length, totalPages: 1 },
});

const analyticsPayload = {
  success: true,
  analytics: {
    totalSubscriptions: 1,
    activeSubscriptions: 1,
    trialSubscriptions: 0,
    cancelledSubscriptions: 0,
    expiredSubscriptions: 0,
    pendingSubscriptions: 0,
    mrrByCurrency: [{ currency: "INR", amount: "2499.00" }],
    upcomingRenewals: 1,
    upcomingRenewalWindowDays: 30,
  },
};

const detailsPayload = (item = subscription()) => ({
  success: true,
  subscription: item,
  previousSubscriptions: [],
  scheduledChanges: [],
  auditHistory: [{
    action: "SUBSCRIPTION_AUTO_RENEW_DISABLED",
    entityType: "SUBSCRIPTION",
    entityId: item.id,
    createdAt: "2026-12-01T10:00:00.000Z",
    source: "PLATFORM_ADMIN",
  }],
});

const paymentPayload = {
  success: true,
  payments: [{
    id: "payment-1",
    status: "FAILED",
    billingCycle: "MONTHLY",
    amount: "2499.00",
    currency: "INR",
    effectiveAt: "2026-11-26T10:00:00.000Z",
    periodEndsAt: "2026-12-26T10:00:00.000Z",
    paidAt: null,
    createdAt: "2026-11-26T10:00:00.000Z",
    errorCode: "PAYMENT_FAILED",
    plan: { id: "plan-growth", code: "GROWTH", name: "Growth" },
    invoice: null,
  }],
  pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
};

const renderModule = (permissions = ["subscriptions.read", "subscriptions.manage"]) =>
  render(
    React.createElement(PlatformAdminSubscriptions, {
      darkMode: true,
      admin: { role: "SUPPORT", permissions },
    }),
  );

const requestPath = (url) => String(url).slice(String(url).indexOf("/api/"));

test("renders database subscriptions and applies organisation, plan, lifecycle, date and sort filters", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    const path = requestPath(url);
    requests.push({ path, options });
    if (path === "/api/platform-admin/subscriptions/analytics") {
      return successResponse(analyticsPayload);
    }
    return successResponse(listPayload());
  };
  try {
    renderModule(["subscriptions.read"]);
    await screen.findByText("subscription-12345678");
    assert.ok(screen.getAllByText("₹2,499.00").length >= 1);
    assert.match(
      screen.getByText("Monthly recurring revenue").parentElement.parentElement.textContent,
      /₹2,499\.00/,
    );

    fireEvent.change(screen.getByLabelText("Organisation"), {
      target: { value: "organisation-1" },
    });
    fireEvent.change(screen.getByLabelText("Subscription plan"), {
      target: { value: "plan-growth" },
    });
    fireEvent.change(screen.getByLabelText("Lifecycle status"), {
      target: { value: "ACTIVE" },
    });
    fireEvent.change(screen.getByLabelText("Start date from"), {
      target: { value: "2026-11-01" },
    });
    fireEvent.change(screen.getByLabelText("Sort"), {
      target: { value: "billingAmount:desc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    await waitFor(() => {
      assert.equal(
        requests.some(({ path }) =>
          path.includes("organisationId=organisation-1") &&
          path.includes("planId=plan-growth") &&
          path.includes("status=ACTIVE") &&
          path.includes("startDateFrom=2026-11-01") &&
          path.includes("sortBy=billingAmount") &&
          path.includes("sortDirection=desc"),
        ),
        true,
      );
    });
    assert.equal(screen.queryByRole("button", { name: "Disable auto-renew" }), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("details show payment failures and require confirmation before disabling auto-renew", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  let disabled = false;
  globalThis.fetch = async (url, options = {}) => {
    const path = requestPath(url);
    requests.push({ path, options });
    if (path === "/api/platform-admin/subscriptions/analytics") {
      return successResponse(analyticsPayload);
    }
    if (
      path.startsWith("/api/platform-admin/subscriptions/") &&
      (path.endsWith("/payments") || path.includes("/payments?"))
    ) {
      return successResponse(paymentPayload);
    }
    if (path.endsWith("/disable-auto-renew")) {
      disabled = true;
      return successResponse({
        success: true,
        message: "Auto-renew disabled. The current subscription period is unchanged.",
      });
    }
    if (path.endsWith("/subscription-12345678")) {
      return successResponse(detailsPayload(subscription({
        autoRenew: !disabled,
        autoRenewRequested: !disabled,
      })));
    }
    return successResponse(listPayload());
  };

  try {
    renderModule();
    await screen.findByText("subscription-12345678");
    const row = screen.getByText("subscription-12345678").closest("tr");
    fireEvent.click(within(row).getByRole("button", { name: "View details" }));
    await screen.findByText("Payment and renewal history");
    await screen.findByText("PAYMENT_FAILED");
    fireEvent.click(screen.getByRole("button", { name: "Disable auto-renew" }));
    await screen.findByRole("dialog");
    assert.equal(
      requests.some(({ path }) => path.endsWith("/disable-auto-renew")),
      false,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm disable" }));
    await screen.findByText(/Auto-renew disabled/);
    await waitFor(() => {
      assert.equal(
        requests.some(({ path, options }) =>
          path.endsWith("/disable-auto-renew") && options.method === "POST",
        ),
        true,
      );
    });
    assert.equal(screen.getByText("Disabled").textContent, "Disabled");
    assert.equal(screen.queryByRole("button", { name: /cancel subscription/i }), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("shows loading, explicit empty states, and retriable API errors", async () => {
  const originalFetch = globalThis.fetch;
  let failList = false;
  let deferAnalytics = true;
  let deferList = true;
  const pending = [];
  globalThis.fetch = (url) => {
    const path = requestPath(url);
    if (path === "/api/platform-admin/subscriptions/analytics") {
      if (!deferAnalytics) return Promise.resolve(successResponse(analyticsPayload));
      deferAnalytics = false;
      return new Promise((resolve) =>
        pending.push(() => resolve(successResponse(analyticsPayload))),
      );
    }
    if (failList) return Promise.resolve(errorResponse("Local API unavailable."));
    if (!deferList) return Promise.resolve(successResponse(listPayload([])));
    deferList = false;
    return new Promise((resolve) =>
      pending.push(() => resolve(successResponse(listPayload([])))),
    );
  };

  try {
    renderModule(["subscriptions.read"]);
    assert.ok(screen.getByRole("status", { name: "Loading subscriptions" }));
    await waitFor(() => assert.equal(pending.length, 2));
    await act(async () => {
      pending.splice(0).forEach((resolve) => resolve());
      await Promise.resolve();
    });
    await screen.findByText("No subscriptions found");

    failList = true;
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await screen.findByText("Local API unavailable.");
    failList = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("No subscriptions found");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
