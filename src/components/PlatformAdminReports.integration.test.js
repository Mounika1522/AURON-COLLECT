import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/reports",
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
let PlatformAdminReports;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminReports } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminReports.jsx",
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

const filterOptions = {
  success: true,
  filterOptions: {
    organisations: [{ id: "org-1", name: "Example Organisation" }],
    plans: [{ id: "plan-1", name: "Growth", code: "GROWTH" }],
    currencies: ["INR", "USD"],
    billingCycles: ["MONTHLY", "YEARLY"],
    statuses: {
      organisations: ["ACTIVE", "SUSPENDED"],
      "business-users": ["ACTIVE", "INACTIVE"],
      subscriptions: ["ACTIVE", "TRIAL"],
      "platform-revenue": ["PAID", "FAILED"],
      "business-collections": ["POSTED"],
      billing: ["PAID", "OVERDUE"],
    },
  },
};

const reportPayload = ({ category = "organisations", page = 1, rows = null } = {}) => ({
  success: true,
  report: {
    category,
    title: category === "business-users" ? "Business User Reports" : "Organisation Reports",
    generatedAt: "2026-06-01T00:00:00.000Z",
    summary: [{ label: "Records in range", value: 2 }],
    charts: [],
    tables: [{
      key: category,
      title: category === "business-users" ? "Business users" : "Organisations",
      columns: [
        { key: "name", label: "Name" },
        { key: "status", label: "Status" },
      ],
      rows: rows || [{ name: "Example Organisation", status: "ACTIVE" }],
      pagination: { page, pageSize: 1, total: 2, totalPages: 2 },
    }],
  },
});

const requestPath = (url) => {
  const value = String(url);
  return value.slice(value.indexOf("/api/"));
};

const renderReports = () => render(React.createElement(PlatformAdminReports, { darkMode: false }));

test("loads persisted reports and applies date and organisation filters", async () => {
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const path = requestPath(url);
    requests.push(path);
    if (path === "/api/platform-admin/reports/filter-options") return successResponse(filterOptions);
    const params = new URLSearchParams(path.split("?")[1] || "");
    return successResponse(reportPayload({ category: params.get("category") || "organisations" }));
  };
  try {
    renderReports();
    await screen.findByRole("cell", { name: "Example Organisation" });
    fireEvent.change(screen.getByLabelText("Report date from"), { target: { value: "2026-05-01" } });
    fireEvent.change(screen.getByLabelText("Report date to"), { target: { value: "2026-05-31" } });
    fireEvent.change(screen.getByLabelText("Report organisation"), { target: { value: "org-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    await waitFor(() => {
      assert.equal(requests.some((path) =>
        path.includes("dateFrom=2026-05-01") &&
        path.includes("dateTo=2026-05-31") &&
        path.includes("organisationId=org-1"),
      ), true);
    });

    fireEvent.click(screen.getByRole("tab", { name: "Business User Reports" }));
    await screen.findByRole("heading", { name: "Business users" });
    assert.equal(requests.some((path) => path.includes("category=business-users")), true);

    fireEvent.click(screen.getByRole("tab", { name: "Platform Revenue Reports" }));
    await screen.findByRole("tab", { name: "Platform Revenue Reports" });
    fireEvent.change(screen.getByLabelText("Report plan"), { target: { value: "plan-1" } });
    fireEvent.change(screen.getByLabelText("Report status"), { target: { value: "PAID" } });
    fireEvent.change(screen.getByLabelText("Currency"), { target: { value: "USD" } });
    fireEvent.change(screen.getByLabelText("Billing cycle"), { target: { value: "YEARLY" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() => {
      assert.equal(requests.some((path) =>
        path.includes("category=platform-revenue") &&
        path.includes("planId=plan-1") &&
        path.includes("status=PAID") &&
        path.includes("currency=USD") &&
        path.includes("billingCycle=YEARLY"),
      ), true);
    });

    fireEvent.click(screen.getByRole("tab", { name: "Billing Reports" }));
    await screen.findByText("Plan and billing-cycle filters apply to SaaS invoices. CRM invoices are not plan-based.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("paginates report records and exports the active filtered report", async () => {
  const requests = [];
  const originalFetch = globalThis.fetch;
  const originalCreateObjectUrl = URL.createObjectURL;
  const originalRevokeObjectUrl = URL.revokeObjectURL;
  const originalAnchorClick = dom.window.HTMLAnchorElement.prototype.click;
  URL.createObjectURL = () => "blob:report";
  URL.revokeObjectURL = () => {};
  dom.window.HTMLAnchorElement.prototype.click = () => {};
  globalThis.fetch = async (url) => {
    const path = requestPath(url);
    requests.push(path);
    if (path === "/api/platform-admin/reports/filter-options") return successResponse(filterOptions);
    if (path.startsWith("/api/platform-admin/reports/export")) {
      return successResponse({
        success: true,
        filename: "auron-collect-organisations.csv",
        csv: "Report,Organisation Reports\r\n",
      });
    }
    const params = new URLSearchParams(path.split("?")[1] || "");
    const page = Number(params.get("page") || 1);
    return successResponse(reportPayload({ page }));
  };
  try {
    renderReports();
    await screen.findByRole("cell", { name: "Example Organisation" });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => assert.equal(requests.some((path) => path.includes("page=2")), true));
    await screen.findByText("Page 2 of 2");
    fireEvent.change(screen.getByLabelText("Report date from"), { target: { value: "2026-05-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() => assert.equal(requests.some((path) => path.includes("dateFrom=2026-05-01")), true));
    fireEvent.click(screen.getByRole("button", { name: "Export filtered CSV" }));
    await screen.findByText("Filtered report CSV downloaded.");
    assert.equal(requests.some((path) =>
      path.startsWith("/api/platform-admin/reports/export") &&
      path.includes("dateFrom=2026-05-01"),
    ), true);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCreateObjectUrl === undefined) delete URL.createObjectURL;
    else URL.createObjectURL = originalCreateObjectUrl;
    if (originalRevokeObjectUrl === undefined) delete URL.revokeObjectURL;
    else URL.revokeObjectURL = originalRevokeObjectUrl;
    dom.window.HTMLAnchorElement.prototype.click = originalAnchorClick;
  }
});

test("displays report API errors and empty report states without fabricated rows", async () => {
  const originalFetch = globalThis.fetch;
  let fail = true;
  globalThis.fetch = async (url) => {
    const path = requestPath(url);
    if (path === "/api/platform-admin/reports/filter-options") return successResponse(filterOptions);
    if (fail) return errorResponse("Reports service unavailable.");
    return successResponse(reportPayload({ rows: [] }));
  };
  try {
    renderReports();
    await screen.findByRole("alert");
    assert.match(screen.getByRole("alert").textContent, /Reports service unavailable/);
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("No report records match the selected filters.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
