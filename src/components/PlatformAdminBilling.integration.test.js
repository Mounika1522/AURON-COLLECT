import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/billing",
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
let PlatformAdminBilling;
let PlatformAdminDashboard;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminBilling } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminBilling.jsx",
  ));
  ({ default: PlatformAdminDashboard } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminDashboard.jsx",
  ));
});

after(async () => {
  await vite.close();
  dom.window.close();
});

afterEach(() => cleanup());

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

const platformInvoice = {
  id: "billing-invoice-1",
  invoiceNumber: "AUR-INV-100",
  organisation: { id: "org-1", name: "Alpha Example" },
  planName: "Growth",
  billingCycle: "MONTHLY",
  billingPeriod: { start: "2026-11-25T00:00:00.000Z", end: "2026-12-25T00:00:00.000Z" },
  invoiceDate: "2026-11-25T00:00:00.000Z",
  dueDate: null,
  amount: "2499.00",
  currency: "INR",
  status: "PAID",
  paidAmount: "2499.00",
  outstandingAmount: "0.00",
};

const businessInvoice = {
  id: "business-invoice-1",
  invoiceNumber: "BUS-100",
  organisation: { id: "org-2", name: "Business Example" },
  customerReference: "CUS-100",
  invoiceDate: "2026-11-20T00:00:00.000Z",
  dueDate: "2026-12-10T00:00:00.000Z",
  currency: "INR",
  subtotal: "100.00",
  tax: "18.00",
  discount: "8.00",
  total: "110.00",
  paidAmount: "40.00",
  approvedCredits: "10.00",
  outstandingAmount: "60.00",
  status: "ISSUED",
  balanceStatus: "PARTIALLY_PAID",
  lineItemsAvailable: false,
};

const summary = {
  success: true,
  summary: {
    platform: {
      totalInvoices: 7,
      paidInvoices: 4,
      pendingInvoices: null,
      overdueInvoices: null,
      partiallyPaidInvoices: null,
      cancelledInvoices: null,
      totalBilledByCurrency: [{ currency: "INR", amount: "2499.00" }],
      totalPaidByCurrency: [{ currency: "INR", amount: "2499.00" }],
      outstandingByCurrency: [{ currency: "INR", amount: "0.00" }],
      outstandingAvailable: true,
    },
    business: {
      totalInvoices: 12,
      paidInvoices: 3,
      pendingInvoices: 2,
      overdueInvoices: 4,
      partiallyPaidInvoices: 1,
      cancelledInvoices: 2,
      totalBilledByCurrency: [{ currency: "INR", amount: "1000.00" }, { currency: "USD", amount: "50.00" }],
      totalPaidByCurrency: [{ currency: "INR", amount: "400.00" }],
      outstandingByCurrency: [{ currency: "INR", amount: "600.00" }],
    },
  },
};

const filterOptions = {
  success: true,
  filterOptions: {
    organisations: [
      { id: "org-1", name: "Alpha Example" },
      { id: "org-2", name: "Business Example" },
    ],
    platformPlans: ["Growth"],
    platformPaymentStatuses: ["PAID"],
    businessInvoiceStatuses: ["ISSUED", "CANCELLED"],
    currencies: ["INR", "USD"],
  },
};

const analytics = {
  success: true,
  analytics: {
    platform: {
      billed: {
        daily: [{ period: "2026-11-25", currency: "INR", amount: "2499.00", count: 1 }],
        monthly: [{ period: "2026-11", currency: "INR", amount: "2499.00", count: 1 }],
        annual: [{ period: "2026", currency: "INR", amount: "2499.00", count: 1 }],
      },
      paid: { daily: [], monthly: [], annual: [] },
    },
    business: {
      billed: { daily: [], monthly: [], annual: [] },
      paid: { daily: [], monthly: [], annual: [] },
    },
  },
};

const requestPath = (url) => {
  const value = String(url);
  return value.slice(value.indexOf("/api/"));
};

const mockBillingApi = (requests = [], { failBusiness = false, emptyBusiness = false } = {}) => async (url) => {
  const path = requestPath(url);
  requests.push(path);
  if (path === "/api/platform-admin/billing/summary") return successResponse(summary);
  if (path === "/api/platform-admin/billing/filter-options") return successResponse(filterOptions);
  if (path.startsWith("/api/platform-admin/billing/analytics")) return successResponse(analytics);
  if (path.startsWith("/api/platform-admin/billing/platform-invoices/") && !path.endsWith("/pdf")) {
    return successResponse({
      success: true,
      invoice: {
        ...platformInvoice,
        billedRecipient: "Alpha Example",
        subtotal: null,
        tax: null,
        taxAvailable: false,
        discount: undefined,
        paymentHistory: [{
          paymentId: "payment-1",
          paymentReference: "pay-safe",
          paymentDate: "2026-11-25T00:00:00.000Z",
          paymentMethod: "UPI",
          amount: "2499.00",
          currency: "INR",
          status: "PAID",
        }],
        lineItemsAvailable: false,
      },
      auditHistory: [{ action: "SUBSCRIPTION_PAYMENT_CAPTURED", entityType: "BILLING_PAYMENT", createdAt: "2026-11-25T00:00:00.000Z" }],
    });
  }
  if (path.startsWith("/api/platform-admin/billing/business-invoices/")) {
    return successResponse({
      success: true,
      invoice: {
        ...businessInvoice,
        paymentHistory: [{
          id: "allocation-1",
          paymentReference: "RCPT-100",
          paymentDate: "2026-11-28T00:00:00.000Z",
          paymentMethod: "UPI",
          amount: "40.00",
          currency: "INR",
          paymentStatus: "POSTED",
          allocationStatus: "POSTED",
          gatewayReference: "****3456",
        }],
      },
      auditHistory: [],
    });
  }
  if (path.startsWith("/api/platform-admin/billing/platform-invoices")) {
    return successResponse({
      success: true,
      invoices: [platformInvoice],
      pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 },
    });
  }
  if (path.startsWith("/api/platform-admin/billing/business-invoices")) {
    if (failBusiness) return errorResponse("Could not load business invoices.");
    return successResponse({
      success: true,
      invoices: emptyBusiness ? [] : [businessInvoice],
      pagination: { page: 1, pageSize: 25, total: emptyBusiness ? 0 : 1, totalPages: emptyBusiness ? 0 : 1 },
    });
  }
  return errorResponse("Unknown billing endpoint.");
};

const renderModule = () => render(React.createElement(PlatformAdminBilling, { darkMode: true }));

test("platform billing shows supported snapshot metrics and invoice details separately", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockBillingApi(requests);
  try {
    renderModule();
    await screen.findByText("AUR-INV-100");
    assert.match(screen.getByText("Total Billed Amount").closest("article").textContent, /2,499\.00/);
    assert.match(screen.getByText("Pending Invoices").closest("article").textContent, /Not supported/);
    fireEvent.click(screen.getByRole("button", { name: "View" }));
    await screen.findByRole("dialog", { name: "Invoice details" });
    assert.equal(screen.getByText("pay-safe").textContent, "pay-safe");
    assert.equal(screen.getByText("Preview PDF").textContent.includes("Preview"), true);
    assert.equal(requests.some((path) => path.startsWith("/api/platform-admin/billing/platform-invoices?")), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("business invoices stay separate and expose only privacy-conscious customer references", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockBillingApi();
  try {
    renderModule();
    await screen.findByText("AUR-INV-100");
    fireEvent.click(screen.getByRole("tab", { name: "Business Invoices" }));
    await screen.findByText("BUS-100");
    assert.equal(screen.getByText("CUS-100").textContent, "CUS-100");
    assert.match(screen.getByText("Total Business Invoices").closest("article").textContent, /12/);
    fireEvent.click(screen.getByRole("button", { name: "View" }));
    await screen.findByRole("dialog", { name: "Invoice details" });
    assert.equal(screen.getByText("RCPT-100").textContent, "RCPT-100");
    assert.equal(screen.queryByText("Private Customer"), null);
    assert.equal(screen.queryByText("private@example.test"), null);
    assert.equal(screen.queryByRole("button", { name: "Download PDF" }), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("billing analytics supports date filtering and renders currency-separated trends", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockBillingApi(requests);
  try {
    renderModule();
    await screen.findByText("AUR-INV-100");
    fireEvent.click(screen.getByRole("tab", { name: "Billing Analytics" }));
    await screen.findByText("2026-11-25");
    fireEvent.change(screen.getByLabelText("Date from"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByLabelText("Date to"), { target: { value: "2026-11-30" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply date range" }));
    await waitFor(() => {
      assert.equal(requests.some((path) => path.includes("dateFrom=2026-11-01") && path.includes("dateTo=2026-11-30")), true);
    });
    assert.match(screen.getByText("Business Customer Invoices").textContent, /Business Customer Invoices/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("business invoice list has an explicit empty state", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockBillingApi([], { emptyBusiness: true });
  try {
    renderModule();
    await screen.findByText("AUR-INV-100");
    fireEvent.click(screen.getByRole("tab", { name: "Business Invoices" }));
    await screen.findByText("No business invoices match these filters.");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("empty, failed, and retryable business invoice states are visible", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockBillingApi(requests, { failBusiness: true });
  try {
    renderModule();
    await screen.findByText("AUR-INV-100");
    fireEvent.click(screen.getByRole("tab", { name: "Business Invoices" }));
    await screen.findByRole("alert");
    assert.match(screen.getByRole("alert").textContent, /Could not load business invoices/);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      assert.equal(
        requests.filter((path) => path.startsWith("/api/platform-admin/billing/business-invoices")).length,
        2,
      );
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Platform Admin dashboard routes Billing & Invoices to the implemented module", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockBillingApi();
  try {
    render(React.createElement(PlatformAdminDashboard, {
      admin: { role: "PLATFORM_ADMIN", permissions: [] },
      onLogout: async () => {},
    }));
    await screen.findByText("AUR-INV-100");
    assert.equal(screen.queryByText("Coming soon"), null);
    assert.equal(screen.getByRole("heading", { name: "Billing & Invoices" }).textContent, "Billing & Invoices");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
