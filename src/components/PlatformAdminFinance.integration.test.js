import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/finance",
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
let PlatformAdminFinance;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminFinance } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminFinance.jsx",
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

const payment = {
  id: "billing-payment-123",
  organisation: { id: "org-1", name: "Auron Example" },
  plan: { id: "growth", code: "GROWTH", name: "Growth" },
  subscription: { id: "sub-1", status: "ACTIVE" },
  gateway: "RAZORPAY",
  gatewayOrderReference: "order_safe_1",
  gatewayTransactionReference: "pay_safe_1",
  amount: "2499.00",
  currency: "INR",
  status: "PAID",
  paymentMethod: "UPI",
  billingCycle: "MONTHLY",
  createdAt: "2026-11-26T00:00:00.000Z",
  paidAt: "2026-11-26T00:00:00.000Z",
  invoiceNumber: "AUR-INV-100",
};

const collection = {
  id: "receipt-123",
  receiptNumber: "RCPT-100",
  organisation: { id: "org-1", name: "Auron Example" },
  customerReference: "CUS-100",
  invoiceReferences: ["INV-100"],
  amount: "5000.00",
  currency: "INR",
  receiptDate: "2026-11-27T00:00:00.000Z",
  status: "POSTED",
  paymentMethod: "BANK_TRANSFER",
  transactionReference: "****3456",
  allocationStatus: "FULLY_ALLOCATED",
  allocatedAmount: "5000.00",
  reversedAllocationAmount: "0.00",
  createdAt: "2026-11-27T00:00:00.000Z",
};

const summaryPayload = {
  success: true,
  summary: {
    totalPlatformPayments: 7,
    successfulPlatformPayments: 4,
    pendingPlatformPayments: 2,
    failedPlatformPayments: 1,
    refundedPayments: null,
    refundsSupported: false,
    totalPlatformRevenue: [
      { currency: "INR", amount: "2499.00", count: 1 },
      { currency: "USD", amount: "20.00", count: 1 },
    ],
    businessCollections: [
      { currency: "INR", amount: "5000.00", count: 2 },
      { currency: "USD", amount: "75.00", count: 1 },
    ],
    businessReceiptCount: 3,
    outstandingPaymentAmount: null,
    outstandingPaymentAmountAvailable: false,
  },
};

const filterPayload = {
  success: true,
  filterOptions: {
    organisations: [{ id: "org-1", name: "Auron Example" }],
    plans: [{ id: "growth", code: "GROWTH", name: "Growth" }],
    paymentStatuses: ["CREATED", "FAILED", "PAID"],
    receiptStatuses: ["POSTED", "PENDING"],
    currencies: ["INR", "USD"],
    gateways: ["RAZORPAY"],
  },
};

const analyticsPayload = {
  success: true,
  analytics: {
    platformRevenue: {
      daily: [{ period: "2026-11-26T00:00:00.000Z", currency: "INR", amount: "2499.00", count: 1 }],
      monthly: [{ period: "2026-11-01T00:00:00.000Z", currency: "INR", amount: "2499.00", count: 1 }],
      annual: [{ period: "2026-01-01T00:00:00.000Z", currency: "INR", amount: "2499.00", count: 1 }],
      byPlan: [{ plan: { id: "growth", code: "GROWTH", name: "Growth" }, currency: "INR", amount: "2499.00", count: 1 }],
      byStatus: [{ status: "PAID", currency: "INR", paymentCount: 1, capturedRevenue: "2499.00", recordedAttemptAmount: "2499.00" }],
      byGateway: [{ gateway: "RAZORPAY", currency: "INR", amount: "2499.00", count: 1 }],
    },
    businessCollections: {
      daily: [{ period: "2026-11-27T00:00:00.000Z", currency: "INR", amount: "5000.00", count: 1 }],
      monthly: [{ period: "2026-11-01T00:00:00.000Z", currency: "INR", amount: "5000.00", count: 1 }],
      annual: [{ period: "2026-01-01T00:00:00.000Z", currency: "INR", amount: "5000.00", count: 1 }],
      totalsByCurrency: [{ currency: "INR", amount: "5000.00", count: 1 }],
    },
  },
};

const reconciliationPayload = {
  success: true,
  reconciliation: {
    verifiedPayments: 4,
    unverifiedPayments: 2,
    rejectedMismatchEvents: 1,
    duplicateEvents: null,
    duplicateEventTrackingAvailable: false,
    failedSignatureVerifications: null,
    failedSignatureTrackingAvailable: false,
    recentMismatches: [{
      id: "event-1",
      eventType: "PAYMENT.CAPTURED",
      status: "REJECTED",
      errorCode: "BILLING_PAYMENT_MISMATCH",
      receivedAt: "2026-11-27T10:00:00.000Z",
      payment: {
        id: payment.id,
        amount: payment.amount,
        currency: payment.currency,
        gateway: payment.gateway,
        gatewayOrderReference: payment.gatewayOrderReference,
        gatewayTransactionReference: payment.gatewayTransactionReference,
        organisation: payment.organisation,
        plan: payment.plan,
      },
    }],
  },
};

const listPayload = (records = [payment], collectionRecords = [collection]) => ({
  success: true,
  payments: records,
  collections: collectionRecords,
  pagination: { page: 1, pageSize: 25, total: records.length, totalPages: records.length ? 1 : 0 },
});

const requestPath = (url) => {
  const value = String(url);
  return value.slice(value.indexOf("/api/"));
};

const renderModule = () =>
  render(React.createElement(PlatformAdminFinance, { darkMode: true }));

const waitForOverview = async () => {
  await screen.findByText("billing-payment-123");
};

const mockFinanceApi = (requests = []) => async (url) => {
  const path = requestPath(url);
  requests.push(path);
  if (path === "/api/platform-admin/finance/summary") return successResponse(summaryPayload);
  if (path === "/api/platform-admin/finance/filter-options") return successResponse(filterPayload);
  if (path.startsWith("/api/platform-admin/finance/revenue-analytics")) return successResponse(analyticsPayload);
  if (path.startsWith("/api/platform-admin/finance/reconciliation")) return successResponse(reconciliationPayload);
  if (path.startsWith("/api/platform-admin/finance/platform-payments/")) {
    return successResponse({
      success: true,
      payment,
      reconciliationHistory: [{
        id: "event-1",
        eventType: "PAYMENT.CAPTURED",
        status: "PROCESSED",
        errorCode: null,
        receivedAt: payment.paidAt,
        processedAt: payment.paidAt,
      }],
      auditHistory: [{ action: "SUBSCRIPTION_PAYMENT_VERIFIED", entityType: "BILLING_PAYMENT", createdAt: payment.paidAt }],
    });
  }
  if (path.startsWith("/api/platform-admin/finance/business-collections/")) {
    return successResponse({
      success: true,
      collection,
      allocationHistory: [{
        invoiceNumber: "INV-100",
        amount: "5000.00",
        status: "POSTED",
        reversedAt: null,
      }],
      auditHistory: [],
    });
  }
  if (path.startsWith("/api/platform-admin/finance/business-collections")) {
    return successResponse(listPayload([], [collection]));
  }
  if (path.startsWith("/api/platform-admin/finance/platform-payments")) {
    return successResponse(listPayload());
  }
  return errorResponse("Unknown finance endpoint.");
};

test("keeps Alpha Auron revenue and business collections separate by currency", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFinanceApi();
  try {
    renderModule();
    await waitForOverview();
    const revenue = screen.getByText("Total Platform Revenue").closest("article").textContent;
    const collections = screen.getAllByText("Business Collections")[0].closest("article").textContent;
    assert.match(revenue, /2,499\.00/);
    assert.match(revenue, /20\.00/);
    assert.match(collections, /5,000\.00/);
    assert.match(collections, /75\.00/);
    assert.equal(screen.getByText("Refunded Payments").closest("article").textContent.includes("Not tracked"), true);
    assert.equal(screen.getByText("Outstanding Payment Amount").closest("article").textContent.includes("Not calculated"), true);
    fireEvent.click(screen.getByRole("tab", { name: "Business Collections" }));
    await screen.findByText("RCPT-100");
    assert.equal(screen.getByText("CUS-100").textContent, "CUS-100");
    assert.equal(screen.queryByText("Private Customer"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("platform payment search, filters, pagination, and detail history use dedicated records", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockFinanceApi(requests);
  try {
    renderModule();
    await waitForOverview();
    fireEvent.change(screen.getByLabelText("Search financial records"), { target: { value: "Auron" } });
    fireEvent.change(screen.getByLabelText("Financial organisation"), { target: { value: "org-1" } });
    fireEvent.change(screen.getByLabelText("Platform payment status"), { target: { value: "PAID" } });
    fireEvent.change(screen.getByLabelText("Financial date from"), { target: { value: "2026-11-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() => {
      assert.equal(
        requests.some((path) =>
          path.includes("search=Auron") &&
          path.includes("organisationId=org-1") &&
          path.includes("status=PAID") &&
          path.includes("dateFrom=2026-11-01") &&
          path.includes("pageSize=25"),
        ),
        true,
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "View" }));
    await screen.findByRole("dialog");
    await screen.findByText("Gateway event history");
    assert.match(screen.getByText(/Subscription Payment Verified/i).textContent, /Subscription Payment Verified/i);
    assert.equal(requests.some((path) => path.endsWith("/platform-payments/billing-payment-123")), true);
    assert.equal(screen.queryByText("razorpayTokenId"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("collection filters and details avoid customer personal information", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockFinanceApi(requests);
  try {
    renderModule();
    await waitForOverview();
    fireEvent.click(screen.getByRole("tab", { name: "Business Collections" }));
    await screen.findByText("RCPT-100");
    fireEvent.change(screen.getByLabelText("Search financial records"), { target: { value: "CUS-100" } });
    fireEvent.change(screen.getByLabelText("Receipt status"), { target: { value: "POSTED" } });
    fireEvent.change(screen.getByLabelText("Financial currency"), { target: { value: "INR" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() => {
      assert.equal(
        requests.some((path) =>
          path.includes("search=CUS-100") && path.includes("status=POSTED") && path.includes("currency=INR"),
        ),
        true,
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "View" }));
    await screen.findByRole("dialog");
    await screen.findByRole("dialog");
    assert.equal(screen.getAllByText("CUS-100").length, 2);
    assert.equal(screen.queryByText("private@example.test"), null);
    assert.equal(screen.queryByText("9999999999"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("analytics and reconciliation disclose only tracked values", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFinanceApi();
  try {
    renderModule();
    await waitForOverview();
    fireEvent.click(screen.getByRole("tab", { name: "Revenue Analytics" }));
    await screen.findByText("Alpha Auron platform revenue");
    assert.equal(screen.getByText("Revenue by subscription plan").textContent, "Revenue by subscription plan");
    fireEvent.change(screen.getByLabelText("Trend source"), { target: { value: "collections" } });
    assert.equal(screen.getByText("Business customer collections").textContent, "Business customer collections");
    fireEvent.click(screen.getByRole("tab", { name: "Reconciliation" }));
    await screen.findByText("Rejected reference-mismatch events");
    assert.equal(screen.getAllByText("Not tracked").length, 2);
    await screen.findByText(/BILLING_PAYMENT_MISMATCH/);
    assert.equal(screen.getByText("Verified captured payments").textContent, "Verified captured payments");
    assert.match(screen.getByText(/Signature failures are not persisted/).textContent, /Duplicate provider events are acknowledged/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("shows explicit empty and error states with a retry path", async () => {
  const originalFetch = globalThis.fetch;
  let listFailure = false;
  let pendingList = true;
  globalThis.fetch = (url) => {
    const path = requestPath(url);
    if (path === "/api/platform-admin/finance/summary") return successResponse(summaryPayload);
    if (path === "/api/platform-admin/finance/filter-options") return successResponse(filterPayload);
    if (path.startsWith("/api/platform-admin/finance/revenue-analytics")) return successResponse(analyticsPayload);
    if (path.startsWith("/api/platform-admin/finance/reconciliation")) return successResponse(reconciliationPayload);
    if (path.startsWith("/api/platform-admin/finance/platform-payments")) {
      if (listFailure) return Promise.resolve(errorResponse("Local finance API unavailable."));
      if (!pendingList) return Promise.resolve(successResponse(listPayload([], [])));
      pendingList = false;
      return new Promise((resolve) => {
        setTimeout(() => resolve(successResponse(listPayload([], []))), 20);
      });
    }
    return successResponse(listPayload([], []));
  };
  try {
    renderModule();
    await screen.findByText("No platform payments found");
    listFailure = true;
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await screen.findByText("Local finance API unavailable.");
    listFailure = false;
    pendingList = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("No platform payments found");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
