import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/dashboard",
});
globalThis.window = dom.window;
window.matchMedia = () => ({ matches: true });
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});

class ResizeObserverStub {
  constructor(callback) {
    this.callback = callback;
  }

  observe(target) {
    this.callback([{ target, contentRect: { width: 800, height: 300 } }]);
  }

  unobserve() {}

  disconnect() {}
}

globalThis.ResizeObserver = ResizeObserverStub;
window.ResizeObserver = ResizeObserverStub;

const { cleanup, fireEvent, render, screen, waitFor } =
  await import("@testing-library/react");

let vite;
let PlatformAdminDashboard;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminDashboard } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminDashboard.jsx",
  ));
});

after(async () => {
  await vite.close();
  dom.window.close();
});

afterEach(() => {
  cleanup();
});

const makePayload = (overrides = {}) => ({
  success: true,
  metrics: {
    totalOrganisations: 3,
    activeOrganisations: 2,
    suspendedOrganisations: 1,
    totalBusinessUsers: 4,
    totalCustomers: 8,
    activeSubscriptions: 2,
    mrrByCurrency: [{ currency: "INR", amount: "1200.00" }],
    mrrExcludedSubscriptions: 0,
    totalCollectionsByCurrency: [{ currency: "INR", amount: "8400.00" }],
    ...overrides.metrics,
  },
  charts: {
    organisationGrowth: [{ month: "2026-01", count: 1 }],
    revenueByCurrency: [{
      currency: "INR",
      values: [{ month: "2026-01", amount: "8400.00" }],
    }],
    ...overrides.charts,
  },
});

const renderDashboard = () =>
  render(
    React.createElement(PlatformAdminDashboard, {
      admin: {
        email: "dashboard-test@example.test",
        role: "PLATFORM_ADMIN",
        permissions: [],
      },
      onLogout: async () => {},
    }),
  );

const successResponse = (payload) => ({
  ok: true,
  status: 200,
  json: async () => payload,
});

test("shows loading skeletons and renders returned metrics", async () => {
  const originalFetch = globalThis.fetch;
  let resolveFetch;
  let requestUrl;
  globalThis.fetch = (url) => {
    requestUrl = url;
    return new Promise((resolve) => {
      resolveFetch = resolve;
    });
  };
  try {
    renderDashboard();
    assert.equal(screen.getAllByLabelText("Loading dashboard metrics").length, 8);

    resolveFetch(successResponse(makePayload()));
    await screen.findByText("₹1,200.00");

    assert.equal(requestUrl.endsWith("/api/platform-admin/dashboard/metrics"), true);
    assert.equal(screen.getByText("₹8,400.00").textContent, "₹8,400.00");
    const totalOrganisationsCard = screen.getByText("Total Organisations").closest("article");
    const activeOrganisationsCard = screen.getByText("Active Organisations").closest("article");
    assert.equal(totalOrganisationsCard.querySelector("p.mt-4").textContent, "3");
    assert.equal(activeOrganisationsCard.querySelector("p.mt-4").textContent, "2");
    assert.equal(screen.queryByLabelText("Loading dashboard metrics"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("profile menu opens and closes with the shared transition and hidden-state semantics", () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => new Promise(() => {});
  try {
    renderDashboard();
    const trigger = screen.getByRole("button", { name: "Open admin profile menu" });
    const menu = document.getElementById("platform-admin-profile-menu");

    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(menu.getAttribute("aria-hidden"), "true");
    assert.equal(menu.hasAttribute("inert"), true);

    fireEvent.click(trigger);
    assert.equal(trigger.getAttribute("aria-expanded"), "true");
    assert.equal(menu.getAttribute("aria-hidden"), "false");
    assert.equal(menu.hasAttribute("inert"), false);
    assert.equal(menu.getAttribute("data-open"), "true");
    assert.match(menu.className, /dropdown-motion/);

    fireEvent.click(trigger);
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(menu.getAttribute("data-open"), "false");
    assert.equal(menu.hasAttribute("inert"), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("renders explicit empty states when the database has no metric values", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => successResponse(makePayload({
    metrics: {
      totalOrganisations: 0,
      activeOrganisations: 0,
      suspendedOrganisations: 0,
      totalBusinessUsers: 0,
      totalCustomers: 0,
      activeSubscriptions: 0,
      mrrByCurrency: [],
      mrrExcludedSubscriptions: 0,
      totalCollectionsByCurrency: [],
    },
    charts: {
      organisationGrowth: [],
      revenueByCurrency: [],
    },
  }));
  try {
    renderDashboard();
    await screen.findByText("No verified recurring amounts");
    assert.equal(screen.getByText("No posted CRM receipts").textContent, "No posted CRM receipts");
    assert.equal(screen.getByText("No organisation registrations in the last 12 months.").textContent, "No organisation registrations in the last 12 months.");
    assert.equal(screen.getByText("No captured platform subscription payments in the last 12 months.").textContent, "No captured platform subscription payments in the last 12 months.");
    assert.equal(screen.getAllByText("0").length, 6);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("shows API errors and retries successfully", async () => {
  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  globalThis.fetch = async () => {
    requestCount += 1;
    if (requestCount === 1) {
      return {
        ok: false,
        status: 500,
        json: async () => ({ message: "Unable to load platform dashboard metrics." }),
      };
    }
    return successResponse(makePayload());
  };
  try {
    renderDashboard();
    await screen.findByRole("alert");
    assert.match(screen.getByRole("alert").textContent, /Unable to load platform dashboard metrics/);

    fireEvent.click(screen.getByRole("button", { name: "Retry dashboard metrics" }));
    await waitFor(() => {
      assert.equal(requestCount, 2);
    });
    await screen.findByText("₹1,200.00");
    assert.equal(screen.queryByRole("alert"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Admin Profile & Security dashboard route opens its implemented module", async () => {
  const originalFetch = globalThis.fetch;
  const originalPath = window.location.pathname;
  globalThis.fetch = async (url) => {
    const value = String(url);
    const path = value.slice(value.indexOf("/api/"));
    if (path === "/api/platform-admin/profile") {
      return successResponse({
        success: true,
        profile: {
          id: "profile-admin",
          displayName: "Admin User",
          email: "admin@example.test",
          role: "PLATFORM_ADMIN",
          accountStatus: "ACTIVE",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
          lastLoginAt: null,
          mfaEnabled: true,
        },
      });
    }
    if (path === "/api/platform-admin/profile/security") {
      return successResponse({
        success: true,
        security: {
          accountStatus: "ACTIVE",
          mfa: { mandatory: true, enrolled: true },
          password: { algorithm: "bcrypt", workFactor: 12, policy: { minimumCharacters: 12, maximumUtf8Bytes: 72 } },
          recoveryCodes: { remaining: 8 },
          currentSession: { active: true, createdAt: null, expiresAt: null },
          otherActiveSessions: 0,
        },
      });
    }
    if (path === "/api/platform-admin/profile/sessions") {
      return successResponse({ success: true, sessions: [], deviceInformationTracked: false });
    }
    if (path === "/api/platform-admin/profile/activity") {
      return successResponse({ success: true, activity: [], loginAttemptHistoryAvailable: false });
    }
    return successResponse({ success: true });
  };
  try {
    window.history.pushState({}, "", "/platform-admin/profile");
    renderDashboard();
    await screen.findByRole("heading", { name: "Admin Profile & Security" });
    assert.ok(screen.getByLabelText("Display name"));
    assert.equal(screen.queryByText("Coming soon"), null);
  } finally {
    globalThis.fetch = originalFetch;
    window.history.pushState({}, "", originalPath);
  }
});

test("Platform Reports dashboard route opens the database-backed reporting module", async () => {
  const originalFetch = globalThis.fetch;
  const originalPath = window.location.pathname;
  globalThis.fetch = async (url) => {
    const value = String(url);
    const path = value.slice(value.indexOf("/api/"));
    if (path === "/api/platform-admin/reports/filter-options") {
      return successResponse({
        success: true,
        filterOptions: {
          organisations: [],
          plans: [],
          currencies: [],
          billingCycles: ["MONTHLY", "YEARLY"],
          statuses: {},
        },
      });
    }
    if (path.startsWith("/api/platform-admin/reports")) {
      return successResponse({
        success: true,
        report: {
          category: "organisations",
          title: "Organisation Reports",
          generatedAt: "2026-06-01T00:00:00.000Z",
          summary: [{ label: "Organisations in range", value: 0 }],
          charts: [],
          tables: [{
            key: "organisations",
            title: "Organisations",
            columns: [{ key: "name", label: "Organisation" }],
            rows: [],
            pagination: { page: 1, pageSize: 25, total: 0, totalPages: 0 },
          }],
        },
      });
    }
    return successResponse({ success: true });
  };
  try {
    window.history.pushState({}, "", "/platform-admin/reports");
    renderDashboard();
    await screen.findByRole("heading", { name: "Platform Reports & Analytics" });
    assert.ok(screen.getByRole("tab", { name: "Organisation Reports" }));
    assert.equal(screen.queryByText("Coming soon"), null);
  } finally {
    globalThis.fetch = originalFetch;
    window.history.pushState({}, "", originalPath);
  }
});
