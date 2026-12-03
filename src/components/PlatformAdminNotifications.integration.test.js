import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/notifications",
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
let PlatformAdminNotifications;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminNotifications } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminNotifications.jsx",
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

const notification = (overrides = {}) => ({
  id: "ATTEMPT:attempt-123",
  type: "PAYMENT_RECEIVED",
  recipientCategory: "CUSTOMER",
  recipientReference: "CUS-120",
  organisation: { id: "org-1", name: "Example Organisation" },
  subject: null,
  channel: "EMAIL",
  status: "SMTP_ACCEPTED",
  createdAt: "2026-12-02T10:00:00.000Z",
  attemptedAt: "2026-12-02T10:01:00.000Z",
  acceptedAt: "2026-12-02T10:01:02.000Z",
  sentAt: null,
  deliveredAt: null,
  deliveryConfirmed: false,
  attemptCount: 1,
  ...overrides,
});

const summaryPayload = {
  success: true,
  summary: {
    totalNotifications: 4,
    smtpAccepted: 2,
    delivered: null,
    deliveryConfirmationAvailable: false,
    pending: 1,
    failed: 1,
    skipped: 0,
    outcomeUnknown: 0,
    cancelled: 0,
    smtpAcceptanceRate: 66.7,
    recentNotifications: [notification()],
  },
};

const filterPayload = {
  success: true,
  filterOptions: {
    types: ["PAYMENT_RECEIVED", "PAYMENT_REMINDER"],
    statuses: ["FAILED", "SMTP_ACCEPTED"],
    recipientCategories: ["CUSTOMER"],
    organisations: [{ id: "org-1", name: "Example Organisation" }],
  },
};

const template = {
  id: "template-1",
  name: "Past due reminder",
  identifier: "REMINDER_TEMPLATE:template-1",
  subject: "Reminder subject",
  bodyPreview: "Hello {{customerName}}, invoice {{invoiceNumber}} is due.",
  category: "OVERDUE",
  channel: "EMAIL",
  isActive: true,
  organisation: { id: "org-1", name: "Example Organisation" },
  updatedAt: "2026-12-01T10:00:00.000Z",
  editable: false,
  supportedPlaceholders: ["{{customerName}}", "{{invoiceNumber}}", "{{amount}}", "{{dueDate}}"],
};

const notificationList = (records = [notification()], page = 1, total = records.length) => ({
  success: true,
  notifications: records,
  pagination: { page, pageSize: 25, total, totalPages: Math.ceil(total / 25) },
});

const requestPath = (url) => {
  const value = String(url);
  return value.slice(value.indexOf("/api/"));
};

const mockApi = (requests = []) => async (url) => {
  const path = requestPath(url);
  requests.push(path);
  if (path === "/api/platform-admin/notifications/summary") return successResponse(summaryPayload);
  if (path === "/api/platform-admin/notifications/filter-options") return successResponse(filterPayload);
  if (path.startsWith("/api/platform-admin/notifications/preferences")) {
    return successResponse({
      success: true,
      preferences: [{
        organisation: { id: "org-1", name: "Example Organisation" },
        automaticReminders: { enabled: true, escalationDays: 15 },
        updatedAt: "2026-12-02T00:00:00.000Z",
      }],
      unsupportedCategories: ["Payment notifications", "Receipt notifications"],
      pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 },
      editable: false,
    });
  }
  if (path === "/api/platform-admin/notifications/templates/template-1") {
    return successResponse({ success: true, template });
  }
  if (path.startsWith("/api/platform-admin/notifications/templates")) {
    return successResponse({
      success: true,
      templates: [template],
      pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 },
      editingSupported: false,
    });
  }
  if (path.startsWith("/api/platform-admin/notifications/ATTEMPT%3A")) {
    return successResponse({
      success: true,
      notification: {
        ...notification(),
        failureCode: "NO_VERIFIED_EMAIL",
        failureReason: "No verified customer email was available.",
      },
    });
  }
  if (path.startsWith("/api/platform-admin/notifications?")) {
    const query = new URLSearchParams(path.slice(path.indexOf("?") + 1));
    if (query.get("page") === "2") {
      return successResponse(notificationList([
        notification({
          id: "ATTEMPT:attempt-456",
          type: "PAYMENT_REMINDER",
          status: "FAILED",
          recipientReference: "CUS-456",
        }),
      ], 2, 26));
    }
    return successResponse(notificationList([notification()], 1, 26));
  }
  return errorResponse("Unknown notification endpoint.");
};

const renderModule = () =>
  render(React.createElement(PlatformAdminNotifications, { darkMode: true }));

test("overview reports SMTP acceptance honestly and lists persisted recent notifications", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockApi();
  try {
    renderModule();
    await screen.findByText("Recent email notifications");
    assert.equal(screen.getByText("Total email notifications").closest("article").textContent.includes("4"), true);
    assert.equal(screen.getByText("Accepted by SMTP").closest("article").textContent.includes("2"), true);
    assert.equal(screen.getByText("Provider-confirmed deliveries").closest("article").textContent.includes("Not tracked"), true);
    assert.equal(screen.getByText("SMTP accepted · not confirmed delivered").textContent.includes("not confirmed"), true);
    assert.equal(screen.queryByText("private@example.test"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("history filters and pagination use server-side parameters and details omit recipient data", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockApi(requests);
  try {
    renderModule();
    fireEvent.click(screen.getByRole("tab", { name: "Notification History" }));
    await screen.findByRole("table");
    assert.equal(screen.getByRole("table").textContent.includes("PAYMENT_RECEIVED"), true);
    fireEvent.change(screen.getByLabelText("Search notification subject or reference"), {
      target: { value: "INV-120" },
    });
    fireEvent.change(screen.getByLabelText("Notification type"), { target: { value: "PAYMENT_RECEIVED" } });
    fireEvent.change(screen.getByLabelText("Notification delivery status"), { target: { value: "SMTP_ACCEPTED" } });
    fireEvent.change(screen.getByLabelText("Notification recipient category"), { target: { value: "CUSTOMER" } });
    fireEvent.change(screen.getByLabelText("Notification organisation"), { target: { value: "org-1" } });
    fireEvent.change(screen.getByLabelText("Notification date from"), { target: { value: "2026-12-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    await waitFor(() => {
      assert.equal(
        requests.some((path) =>
          path.includes("search=INV-120") &&
          path.includes("type=PAYMENT_RECEIVED") &&
          path.includes("status=SMTP_ACCEPTED") &&
          path.includes("recipientCategory=CUSTOMER") &&
          path.includes("organisationId=org-1") &&
          path.includes("dateFrom=2026-12-01") &&
          path.includes("pageSize=25"),
        ),
        true,
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => assert.equal(screen.getByRole("table").textContent.includes("PAYMENT_REMINDER"), true));
    assert.equal(requests.some((path) => path.includes("page=2&pageSize=25")), true);

    fireEvent.click(screen.getAllByRole("button", { name: "View details" })[0]);
    await screen.findByRole("dialog", { name: "Notification details" });
    assert.equal(screen.getByText("No verified customer email was available.").textContent.includes("verified"), true);
    assert.equal(screen.queryByText("private@example.test"), null);
    assert.equal(screen.queryByText("provider-message-id"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("template previews and notification preferences are read-only and use stored data", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockApi();
  try {
    renderModule();
    fireEvent.click(screen.getByRole("tab", { name: "Email Templates" }));
    await screen.findByText("Past due reminder");
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    await screen.findByRole("dialog", { name: "Reminder template" });
    assert.equal(screen.getByText("Hello {{customerName}}, invoice {{invoiceNumber}} is due.").textContent.includes("invoice"), true);
    assert.equal(screen.getByText(/Templates are read-only here/).textContent.includes("read-only"), true);
    fireEvent.click(screen.getByRole("button", { name: "Close email template preview" }));

    fireEvent.click(screen.getByRole("tab", { name: "Notification Preferences" }));
    await screen.findByText("Enabled · escalation after 15 days");
    assert.equal(screen.getByText(/Other category-specific email preferences are not centrally persisted/).textContent.includes("read-only"), true);
    assert.equal(screen.queryByRole("button", { name: /Save|Update preference/i }), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("empty, failed, and retryable notification history states are visible", async () => {
  const originalFetch = globalThis.fetch;
  let failList = false;
  let emptyList = false;
  globalThis.fetch = async (url) => {
    const path = requestPath(url);
    if (path === "/api/platform-admin/notifications/summary") return successResponse(summaryPayload);
    if (path === "/api/platform-admin/notifications/filter-options") return successResponse(filterPayload);
    if (path.startsWith("/api/platform-admin/notifications/templates")) {
      return successResponse({ success: true, templates: [], pagination: { page: 1, pageSize: 25, total: 0, totalPages: 0 } });
    }
    if (path.startsWith("/api/platform-admin/notifications/preferences")) {
      return successResponse({ success: true, preferences: [], unsupportedCategories: [], pagination: { page: 1, pageSize: 25, total: 0, totalPages: 0 } });
    }
    if (path.startsWith("/api/platform-admin/notifications?")) {
      if (failList) return errorResponse("Notification API unavailable.");
      return successResponse(notificationList(emptyList ? [] : [notification()], 1, emptyList ? 0 : 1));
    }
    return errorResponse("Unknown notification endpoint.");
  };
  try {
    renderModule();
    await screen.findByText("SMTP accepted · not confirmed delivered");
    fireEvent.click(screen.getByRole("tab", { name: "Notification History" }));
    failList = true;
    fireEvent.click(screen.getByRole("button", { name: "Refresh notification data" }));
    await waitFor(() => assert.equal(screen.getAllByText("Notification API unavailable.").length >= 1, true));
    failList = false;
    emptyList = true;
    fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[0]);
    await screen.findByText("No email notification records match these filters.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
