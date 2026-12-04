import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/customer-portal",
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

const { cleanup, fireEvent, render, screen } =
  await import("@testing-library/react");

let vite;
let CustomerPortal;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: CustomerPortal } = await vite.ssrLoadModule(
    "/src/components/CustomerPortal.jsx",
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

const requestPath = (url) => {
  const value = String(url);
  return value.slice(value.indexOf("/api/"));
};

test("customer portal omits subscriptions while preserving business invoices and receipts", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url) => {
    const path = requestPath(url);
    requests.push(path);
    if (path === "/api/customer-portal/dashboard") {
      return successResponse({
        dashboard: {
          customer: { name: "Portal Customer" },
          totalInvoices: 1,
          outstandingAmount: 125,
          paidAmount: 0,
          overdueAmount: 0,
          upcomingInvoices: [],
          recentInvoices: [],
          recentReceipts: [],
        },
      });
    }
    if (path === "/api/customer-portal/invoices") {
      return successResponse({
        invoices: [{
          id: "business-invoice-1",
          invoiceNumber: "BUS-INV-001",
          invoiceDate: "2026-12-01",
          dueDate: "2026-12-31",
          total: 125,
          paid: 0,
          outstanding: 125,
          status: "ISSUED",
          currency: "INR",
        }],
      });
    }
    if (path === "/api/customer-portal/receipts") {
      return successResponse({
        receipts: [{
          id: "business-receipt-1",
          receiptNumber: "BUS-RCP-001",
          paymentMethod: "Bank Transfer",
          transactionReference: "BANK-001",
          receiptDate: "2026-12-02",
          amount: 25,
          currency: "INR",
          allocations: [{ invoice: { invoiceNumber: "BUS-INV-001" } }],
        }],
      });
    }
    if (path === "/api/customer-portal/notifications") {
      return successResponse({ notifications: [] });
    }
    if (path === "/api/customer-portal/profile") {
      return successResponse({
        profile: {
          fullName: "Portal Customer",
          timeZone: "Asia/Kolkata",
          customer: { phone: null },
        },
      });
    }
    throw new Error(`Unexpected customer portal API request: ${path}`);
  };

  try {
    render(React.createElement(CustomerPortal, {
      user: { fullName: "Portal Customer" },
      onSessionExpired: () => {},
      onLogout: () => {},
      darkMode: false,
      setDarkMode: () => {},
      bgCanvas: "",
      bgCard: "",
      bgSurface: "",
      textMuted: "",
      borderSubtle: "",
    }));

    await screen.findByText(/Welcome, Portal Customer/);
    assert.equal(screen.queryByRole("button", { name: "Subscription" }), null);
    assert.ok(
      screen.getByRole("complementary", { name: "Customer navigation" }),
    );
    assert.equal(
      screen.getByRole("navigation", { name: "Customer sections" })
        .querySelectorAll("button").length,
      5,
    );
    assert.equal(
      requests.some((path) => /subscription|billing/i.test(path)),
      false,
    );

    fireEvent.click(screen.getAllByRole("button", { name: "Invoices" })[0]);
    await screen.findByRole("heading", { name: "Invoice history" });
    assert.ok(screen.getByText("BUS-INV-001"));

    fireEvent.click(screen.getAllByRole("button", { name: "Payments" })[0]);
    await screen.findByRole("heading", { name: "Payment history" });
    assert.ok(screen.getByText("BUS-RCP-001"));

    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
    assert.ok(await screen.findByRole("dialog", { name: "Customer navigation" }));
    fireEvent.click(screen.getByRole("button", { name: "Close navigation" }));
    assert.equal(
      screen.queryByRole("dialog", { name: "Customer navigation" }),
      null,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
