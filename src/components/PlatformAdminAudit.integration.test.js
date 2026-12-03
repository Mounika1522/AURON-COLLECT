import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/audit",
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

const { cleanup, fireEvent, render, screen, waitFor } =
  await import("@testing-library/react");

let vite;
let PlatformAdminAudit;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminAudit } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminAudit.jsx",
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

const event = (overrides = {}) => ({
  id: "PLATFORM_ADMIN:event-1",
  source: "PLATFORM_ADMIN",
  sourceLabel: "Platform Admin",
  createdAt: "2026-12-03T05:30:00.000Z",
  actorName: "Platform Admin",
  actorEmail: "admin@example.test",
  actorRole: "PLATFORM_ADMIN",
  actorRoleIsCurrent: true,
  organisation: { id: "org-1", name: "Example Organisation" },
  action: "BUSINESS_USER_DEACTIVATED",
  entityType: "BUSINESS_USER",
  entityReference: "user-1",
  outcome: "NOT_RECORDED",
  category: "business_users",
  categoryLabel: "Business Users",
  ...overrides,
});

const summaryPayload = {
  success: true,
  summary: {
    totalEvents: 2,
    platformAdminEvents: 1,
    organisationEvents: 1,
    last24Hours: 2,
  },
};

const filterPayload = {
  success: true,
  filterOptions: {
    categories: [{ id: "business_users", label: "Business Users" }],
    outcomes: ["NOT_RECORDED"],
    actions: ["BUSINESS_USER_DEACTIVATED"],
    entityTypes: ["BUSINESS_USER"],
    actorRoles: ["ADMIN", "PLATFORM_ADMIN"],
    organisations: [{ id: "org-1", name: "Example Organisation" }],
  },
};

const listPayload = (records = [event()], page = 1, total = records.length) => ({
  success: true,
  events: records,
  pagination: {
    page,
    pageSize: 25,
    total,
    totalPages: Math.ceil(total / 25),
  },
});

const requestPath = (url) => {
  const value = String(url);
  return value.slice(value.indexOf("/api/"));
};

const renderModule = () =>
  render(React.createElement(PlatformAdminAudit, { darkMode: true }));

const waitForEvents = () => screen.findByText("BUSINESS_USER_DEACTIVATED");

const mockAuditApi = (requests = []) => async (url) => {
  const path = requestPath(url);
  requests.push(path);
  if (path === "/api/platform-admin/audit-logs/summary") return successResponse(summaryPayload);
  if (path === "/api/platform-admin/audit-logs/filter-options") return successResponse(filterPayload);
  if (path === "/api/platform-admin/audit-logs/PLATFORM_ADMIN%3Aevent-1") {
    return successResponse({
      success: true,
      event: {
        ...event(),
        metadata: { status: "INACTIVE", previousStatus: "ACTIVE" },
      },
    });
  }
  if (path.startsWith("/api/platform-admin/audit-logs?")) {
    const query = new URLSearchParams(path.slice(path.indexOf("?") + 1));
    if (query.get("page") === "2") {
      return successResponse(listPayload([event({
        id: "ORGANISATION:event-2",
        source: "ORGANISATION",
        sourceLabel: "Organisation activity",
        actorName: "Business Actor",
        actorEmail: null,
        actorRole: "Not recorded",
        actorRoleIsCurrent: false,
        action: "INVOICE_CREATED",
        categoryLabel: "Invoice activities",
      })], 2, 26));
    }
    return successResponse(listPayload([event()], 1, 26));
  }
  return errorResponse("Unknown audit endpoint.");
};

test("renders summary, persisted events, filters, and details", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockAuditApi(requests);
  try {
    renderModule();
    assert.ok(screen.getAllByLabelText("Loading audit events").length);
    await waitForEvents();
    assert.equal(screen.getByText("Global Audit Logs").textContent, "Global Audit Logs");
    assert.equal(screen.getByText("Total persisted events").closest("article").textContent.includes("2"), true);
    assert.equal(
      screen.getAllByText("Example Organisation").some((node) => node.tagName === "TD"),
      true,
    );

    fireEvent.change(screen.getByLabelText("Search actor, action, or entity reference"), {
      target: { value: "admin@example.test" },
    });
    fireEvent.change(screen.getByLabelText("Organisation"), { target: { value: "org-1" } });
    fireEvent.change(screen.getByLabelText("Event category"), { target: { value: "business_users" } });
    fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-12-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() => {
      assert.equal(
        requests.some((path) =>
          path.includes("search=admin%40example.test") &&
          path.includes("organisationId=org-1") &&
          path.includes("category=business_users") &&
          path.includes("dateFrom=2026-12-01"),
        ),
        true,
      );
    });

    fireEvent.click(screen.getByRole("button", {
      name: "View audit event PLATFORM_ADMIN:event-1",
    }));
    await screen.findByRole("dialog");
    await screen.findByText("Safe metadata");
    assert.equal(screen.getByText("INACTIVE").textContent, "INACTIVE");
    assert.equal(screen.getByText("IP address, user agent, and request identifiers are not stored in these audit records.").textContent.includes("not stored"), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("paginates server-side and applies cleared filters", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockAuditApi(requests);
  try {
    renderModule();
    await waitForEvents();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    await screen.findByText("INVOICE_CREATED");
    assert.equal(requests.some((path) => path.includes("page=2&pageSize=25")), true);

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await waitForEvents();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("shows explicit empty and error states with retry", async () => {
  const originalFetch = globalThis.fetch;
  let failList = false;
  let emptyList = false;
  globalThis.fetch = async (url) => {
    const path = requestPath(url);
    if (path === "/api/platform-admin/audit-logs/summary") return successResponse(summaryPayload);
    if (path === "/api/platform-admin/audit-logs/filter-options") return successResponse(filterPayload);
    if (path.startsWith("/api/platform-admin/audit-logs?")) {
      if (failList) return errorResponse("Audit API unavailable.");
      return successResponse(emptyList ? listPayload([], 1, 0) : listPayload());
    }
    return errorResponse("Unknown audit endpoint.");
  };
  try {
    renderModule();
    await waitForEvents();
    failList = true;
    fireEvent.click(screen.getByRole("button", { name: "Refresh audit logs" }));
    await screen.findByText("Audit API unavailable.");

    failList = false;
    emptyList = true;
    fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[0]);
    await screen.findByText("No persisted audit events match these filters.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
