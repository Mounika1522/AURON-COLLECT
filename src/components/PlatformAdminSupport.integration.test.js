import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/support",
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
let PlatformAdminSupport;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminSupport } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminSupport.jsx",
  ));
});

after(async () => {
  await vite.close();
  dom.window.close();
});

afterEach(() => cleanup());

const response = (payload, ok = true) => ({
  ok,
  status: ok ? 200 : 500,
  json: async () => payload,
});

const metrics = {
  total: 1,
  open: 1,
  inProgress: 0,
  waitingForBusiness: 0,
  resolved: 0,
  closed: 0,
  unassigned: 1,
  highPriority: 1,
};
const listing = {
  success: true,
  tickets: [{
    id: "ticket-1",
    ticketNumber: "AC-2026-ABCDEF0123",
    subject: "Invoice support request",
    organisation: { id: "org-1", name: "Example Business" },
    requester: { id: "user-1", name: "Business User", email: "business@example.test" },
    assignedAdmin: null,
    priority: "HIGH",
    status: "OPEN",
    updatedAt: "2026-04-15T00:00:00.000Z",
  }],
  pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
};
const detail = {
  success: true,
  ticket: {
    ...listing.tickets[0],
    assignedAdminId: null,
    description: "The invoice is not available in the portal.",
    category: "INVOICE_ISSUES",
    createdAt: "2026-04-14T00:00:00.000Z",
    requester: listing.tickets[0].requester,
    messages: [
      {
        id: "public-message",
        body: "We are looking into this.",
        isInternal: false,
        adminAuthor: { id: "admin-1", displayName: "Support Admin" },
        createdAt: "2026-04-14T01:00:00.000Z",
      },
      {
        id: "internal-message",
        body: "Internal review: verify the invoice job.",
        isInternal: true,
        adminAuthor: { id: "admin-1", displayName: "Support Admin" },
        createdAt: "2026-04-14T02:00:00.000Z",
      },
    ],
    activities: [],
    emailAttempts: [{
      id: "attempt-1",
      eventType: "ADMIN_REPLY",
      recipientType: "BUSINESS_USER",
      status: "SKIPPED",
      errorCode: "EMAIL_NOT_VERIFIED",
    }],
  },
};

const requestPath = (url) => {
  const value = String(url);
  return value.slice(value.indexOf("/api/"));
};

const defaultFetch = async (url) => {
  const path = requestPath(url);
  if (path === "/api/platform-admin/support/analytics") {
    return response({ success: true, metrics, recentActivity: [] });
  }
  if (path === "/api/platform-admin/support/assignees") {
    return response({
      success: true,
      assignees: [{ id: "admin-2", displayName: "Support Lead", email: "lead@example.test" }],
    });
  }
  if (path.startsWith("/api/platform-admin/support/tickets/ticket-1")) {
    return response(detail);
  }
  if (path.startsWith("/api/platform-admin/support/tickets")) return response(listing);
  return response({ success: false, message: "Unexpected request" }, false);
};

const renderSupport = (permissions = ["support.read", "support.manage"]) =>
  render(React.createElement(PlatformAdminSupport, {
    darkMode: false,
    admin: { id: "admin-1", role: "SUPPORT_AGENT", permissions },
  }));

test("Platform Admin Support renders database metrics, filters tickets, and protects internal notes in its admin-only details", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ path: requestPath(url), options });
    return defaultFetch(url);
  };
  try {
    renderSupport();
    await screen.findByText("Total tickets");
    fireEvent.click(screen.getByRole("tab", { name: "All Tickets" }));
    await screen.findByRole("button", { name: /AC-2026-ABCDEF0123/ });
    fireEvent.change(screen.getByLabelText("Search support tickets"), {
      target: { value: "invoice" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() => {
      assert.equal(
        requests.some(({ path }) => path.includes("search=invoice")),
        true,
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /AC-2026-ABCDEF0123/ }));
    await screen.findByText("Internal review: verify the invoice job.");
    assert.equal(screen.getByText("Email notification outcomes").textContent, "Email notification outcomes");
    assert.equal(screen.getByText(/Email Not Verified/).textContent.includes("Email Not Verified"), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Platform Admin Support sends public replies and internal notes to separate APIs", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  const originalConfirm = window.confirm;
  window.confirm = () => true;
  globalThis.fetch = async (url, options = {}) => {
    const path = requestPath(url);
    requests.push({ path, options });
    if (options.method === "POST") return response({ success: true });
    return defaultFetch(url);
  };
  try {
    renderSupport();
    fireEvent.click(await screen.findByRole("tab", { name: "All Tickets" }));
    fireEvent.click(await screen.findByRole("button", { name: /AC-2026-ABCDEF0123/ }));
    await screen.findByText("We are looking into this.");

    fireEvent.change(screen.getByLabelText("Public reply"), {
      target: { value: "Please try again now." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send public reply" }));
    await waitFor(() => {
      assert.equal(requests.some(({ path, options }) =>
        path.endsWith("/replies") &&
        JSON.parse(options.body).message === "Please try again now."), true);
    });

    fireEvent.click(screen.getByLabelText("Internal note"));
    fireEvent.change(screen.getByLabelText("Internal note", { selector: "textarea" }), {
      target: { value: "Private case context." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add internal note" }));
    await waitFor(() => {
      assert.equal(requests.some(({ path, options }) =>
        path.endsWith("/notes") &&
        JSON.parse(options.body).message === "Private case context."), true);
    });
  } finally {
    globalThis.fetch = originalFetch;
    window.confirm = originalConfirm;
  }
});

test("Platform Admin Support shows an empty state and server error feedback", async () => {
  const originalFetch = globalThis.fetch;
  let fail = false;
  globalThis.fetch = async (url) => {
    const path = requestPath(url);
    if (path === "/api/platform-admin/support/analytics") {
      return fail
        ? response({ success: false, message: "Support service unavailable" }, false)
        : response({ success: true, metrics, recentActivity: [] });
    }
    if (path === "/api/platform-admin/support/assignees") return response({ success: true, assignees: [] });
    return response({
      success: true,
      tickets: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });
  };
  try {
    renderSupport(["support.read"]);
    fireEvent.click(await screen.findByRole("tab", { name: "All Tickets" }));
    await screen.findByText("No tickets match these filters.");
    cleanup();
    fail = true;
    renderSupport(["support.read"]);
    await screen.findByRole("alert");
    assert.match(screen.getByRole("alert").textContent, /Support service unavailable/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
