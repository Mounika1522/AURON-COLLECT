import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/plans",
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

const { cleanup, fireEvent, render, screen, waitFor, within } =
  await import("@testing-library/react");

let vite;
let PlatformAdminPlans;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminPlans } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminPlans.jsx",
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

const makePlan = (overrides = {}) => ({
  id: "growth-id",
  name: "Growth",
  code: "GROWTH",
  description: "For growing teams",
  features: ["Statements", "Advanced ageing"],
  monthlyPrice: "2499.00",
  yearlyPrice: null,
  currency: "INR",
  maxUsers: null,
  maxCustomers: null,
  maxInvoicesPerMonth: null,
  isActive: true,
  isOfficial: true,
  isPurchasable: true,
  activeOrganisationCount: 1,
  pricingStatus: "CODE_MANAGED",
  limitsStatus: "CODE_MANAGED",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-02-01T00:00:00.000Z",
  ...overrides,
});

const renderPlans = (permissions = ["plans.read", "plans.manage"]) =>
  render(
    React.createElement(PlatformAdminPlans, {
      darkMode: true,
      admin: { role: "SUPPORT", permissions },
    }),
  );

const requestPath = (url) => String(url).slice(String(url).indexOf("/api/"));

test("lists database plans, supports filters, and opens plan details", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  const growth = makePlan();
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ path: requestPath(url), options });
    if (requestPath(url).startsWith("/api/platform-admin/plans/")) {
      return successResponse({ success: true, plan: growth });
    }
    return successResponse({ success: true, plans: [growth] });
  };
  try {
    renderPlans();
    await screen.findByText("Growth");
    assert.match(screen.getByText("₹2,499.00 / month").textContent, /₹2,499.00/);
    assert.match(
      screen.getByText(/Official · Active/).textContent,
      /Official · Active/,
    );

    fireEvent.change(screen.getByRole("combobox", { name: "Filter by status" }), {
      target: { value: "ACTIVE" },
    });
    await waitFor(() => {
      assert.equal(requests.some(({ path }) => path.includes("status=ACTIVE")), true);
    });

    const row = screen.getByText("GROWTH").closest("tr");
    fireEvent.click(within(row).getByRole("button", { name: /view/i }));
    await screen.findByText("Statements", { selector: "li" });
    assert.equal(screen.getByText("1", { selector: "p" }).textContent, "1");
    assert.equal(
      requests.some(({ path }) => path.endsWith("/api/platform-admin/plans/growth-id")),
      true,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("shows loading skeletons while plan data is being requested", async () => {
  const originalFetch = globalThis.fetch;
  let resolveResponse;
  globalThis.fetch = () => new Promise((resolve) => {
    resolveResponse = resolve;
  });
  try {
    renderPlans();
    assert.equal(screen.getByText("Loading subscription plans…").getAttribute("role"), "status");
    resolveResponse(successResponse({ success: true, plans: [] }));
    await screen.findByText("No subscription plans found");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("requires confirmation before deactivating a plan and preserves success feedback", async () => {
  const originalFetch = globalThis.fetch;
  const plan = makePlan({
    id: "custom-id",
    name: "Custom",
    code: "CUSTOM",
    isOfficial: false,
    pricingStatus: "APPROVED",
    limitsStatus: "APPROVED",
    pricingProposalStatus: "APPROVED",
    limitsProposalStatus: "APPROVED",
  });
  const requests = [];
  let deactivated = false;
  globalThis.fetch = async (url, options = {}) => {
    const path = requestPath(url);
    requests.push({ path, options });
    if (path.endsWith("/status")) {
      deactivated = true;
      return successResponse({
        success: true,
        message: "Plan deactivated; existing subscriptions were not changed.",
        plan: { ...plan, isActive: false },
      });
    }
    if (path.endsWith("/custom-id")) {
      return successResponse({
        success: true,
        plan: { ...plan, isActive: !deactivated },
      });
    }
    return successResponse({
      success: true,
      plans: [{ ...plan, isActive: !deactivated }],
    });
  };
  try {
    renderPlans();
    await screen.findByText("Custom");
    fireEvent.click(screen.getByRole("button", { name: /view/i }));
    await screen.findByText("Deactivate", { selector: "button" });
    fireEvent.click(screen.getByRole("button", { name: "Deactivate" }));
    await screen.findByRole("dialog");
    assert.equal(requests.some(({ path }) => path.endsWith("/status")), false);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    assert.equal(requests.some(({ path }) => path.endsWith("/status")), false);

    fireEvent.click(screen.getByRole("button", { name: "Deactivate" }));
    fireEvent.click(screen.getByRole("button", { name: "Deactivate plan" }));
    await screen.findByText("Plan deactivated; existing subscriptions were not changed.");
    await waitFor(() => {
      assert.equal(
        requests.some(({ path, options }) =>
          path.endsWith("/status") &&
          options.method === "PATCH" &&
          JSON.parse(options.body).isActive === false,
        ),
        true,
      );
    });
    const activateButton = await screen.findByRole("button", { name: "Activate" });
    assert.equal(activateButton.textContent, "Activate");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("creates a plan as a proposal and displays API errors", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  const createdPlan = makePlan({
    id: "new-plan-id",
    name: "Regional",
    code: "REGIONAL",
    isOfficial: false,
    isActive: false,
    isPurchasable: false,
    monthlyPrice: null,
    proposedMonthlyPrice: "1500.00",
    features: ["Exports"],
    pricingProposalStatus: "PENDING_APPROVAL",
    limitsProposalStatus: "PENDING_APPROVAL",
  });
  globalThis.fetch = async (url, options = {}) => {
    const path = requestPath(url);
    requests.push({ path, options });
    if (options.method === "POST") {
      return successResponse({
        success: true,
        message: "Plan created as an inactive proposal pending approval.",
        plan: createdPlan,
      });
    }
    if (path.endsWith("/new-plan-id")) {
      return successResponse({ success: true, plan: createdPlan });
    }
    return successResponse({ success: true, plans: [] });
  };
  try {
    renderPlans();
    await screen.findByText("No subscription plans found");
    fireEvent.click(screen.getByRole("button", { name: "Create plan" }));
    fireEvent.change(screen.getByLabelText("Plan name"), {
      target: { value: "Regional" },
    });
    fireEvent.change(screen.getByLabelText("Plan code"), {
      target: { value: "REGIONAL" },
    });
    fireEvent.change(screen.getByLabelText("Monthly price"), {
      target: { value: "1500" },
    });
    fireEvent.change(screen.getByLabelText("Included features (one per line)"), {
      target: { value: "Exports" },
    });
    fireEvent.change(screen.getByLabelText("Business users"), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
    await screen.findByText("Regional");

    const createRequest = requests.find(({ options }) => options.method === "POST");
    assert.ok(createRequest);
    const payload = JSON.parse(createRequest.options.body);
    assert.equal(payload.code, "REGIONAL");
    assert.equal(payload.monthlyPrice, "1500");
    assert.deepEqual(payload.features, ["Exports"]);
    assert.equal(payload.usageLimits.maxUsers, 10);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("shows backend errors instead of a success-shaped empty state", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: false,
    status: 500,
    json: async () => ({ message: "Plan service unavailable." }),
  });
  try {
    renderPlans(["plans.read"]);
    assert.match((await screen.findByRole("alert")).textContent, /Plan service unavailable/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
