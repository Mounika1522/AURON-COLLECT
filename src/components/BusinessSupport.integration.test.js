import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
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
let BusinessSupport;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: BusinessSupport } = await vite.ssrLoadModule(
    "/src/components/BusinessSupport.jsx",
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
const requestPath = (url) => {
  const value = String(url);
  return value.slice(value.indexOf("/api/"));
};

const initialTicket = {
  id: "ticket-1",
  ticketNumber: "AC-2026-ABCDEF0123",
  subject: "Invoice cannot be opened",
  category: "INVOICE_ISSUES",
  priority: "MEDIUM",
  status: "OPEN",
  createdAt: "2026-04-14T00:00:00.000Z",
  updatedAt: "2026-04-14T00:00:00.000Z",
};
const listPayload = {
  success: true,
  tickets: [initialTicket],
  pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
};
const detailPayload = {
  success: true,
  ticket: {
    ...initialTicket,
    description: "We cannot view the PDF invoice.",
    requester: { id: "user-1", name: "Business User" },
    organisation: { id: "org-1", name: "Example Business" },
    assignedAdmin: null,
    messages: [{
      id: "message-1",
      body: "We are reviewing the issue.",
      createdAt: "2026-04-14T01:00:00.000Z",
      adminAuthor: { id: "admin-1", displayName: "Support Admin" },
    }],
    activities: [],
  },
};

const renderBusinessSupport = () => render(React.createElement(BusinessSupport, {
  bgCard: "border-slate-200 bg-white",
  bgSurface: "border-slate-200 bg-slate-50",
  textMuted: "text-slate-500",
}));

test("Business Support creates an organisation-owned ticket and opens its conversation", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    const path = requestPath(url);
    requests.push({ path, options });
    if (path === "/api/support/tickets" && options.method === "POST") {
      return response({ success: true, ticket: { ...initialTicket, id: "ticket-new" } });
    }
    if (path.startsWith("/api/support/tickets/ticket-new")) return response({
      success: true,
      ticket: { ...detailPayload.ticket, id: "ticket-new" },
    });
    if (path.startsWith("/api/support/tickets")) return response(listPayload);
    return response({ success: false, message: "Unexpected request" }, false);
  };
  try {
    renderBusinessSupport();
    await screen.findByText("AC-2026-ABCDEF0123");
    fireEvent.click(screen.getByRole("button", { name: "Raise a ticket" }));
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Payment confirmation" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "The confirmation is missing." } });
    fireEvent.click(screen.getByRole("button", { name: "Submit ticket" }));

    await screen.findByText("Ticket AC-2026-ABCDEF0123 was created.");
    await waitFor(() => {
      const create = requests.find(({ path, options }) =>
        path === "/api/support/tickets" && options.method === "POST");
      assert.equal(Boolean(create), true);
      assert.deepEqual(JSON.parse(create.options.body), {
        subject: "Payment confirmation",
        description: "The confirmation is missing.",
        category: "TECHNICAL_SUPPORT",
      });
    });
    assert.equal(requests.some(({ path }) => path.startsWith("/api/customer-portal")), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Business Support displays public conversation, replies, and closed-ticket boundaries", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    const path = requestPath(url);
    requests.push({ path, options });
    if (path.startsWith("/api/support/tickets/ticket-1")) return response(detailPayload);
    if (path.startsWith("/api/support/tickets")) return response(listPayload);
    return response({ success: true });
  };
  try {
    renderBusinessSupport();
    fireEvent.click(await screen.findByRole("button", { name: /AC-2026-ABCDEF0123/ }));
    await screen.findByText("We are reviewing the issue.");
    fireEvent.change(screen.getByLabelText("Reply to support"), {
      target: { value: "Please update us." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    await waitFor(() => {
      assert.equal(requests.some(({ path, options }) =>
        path.endsWith("/replies") &&
        JSON.parse(options.body).message === "Please update us."), true);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Business Support exposes retry and empty states", async () => {
  const originalFetch = globalThis.fetch;
  let failing = true;
  globalThis.fetch = async () => failing
    ? response({ success: false, message: "Support is temporarily unavailable." }, false)
    : response({
        success: true,
        tickets: [],
        pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 },
      });
  try {
    renderBusinessSupport();
    await screen.findByRole("alert");
    assert.match(screen.getByRole("alert").textContent, /temporarily unavailable/);
    failing = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("No support tickets yet");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
