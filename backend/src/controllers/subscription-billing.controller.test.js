import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  createSubscriptionOrder,
  createDownloadBillingReceiptHandler
} from "./subscription-billing.controller.js";
import { isBrandedSubscriptionReceiptPdf } from "../services/subscription-receipt-pdf.service.js";

const invoiceNumber =
  "AC-202611-803EC726-2B1E-458F-9703-A7DF7FC95C6F";

const createResponse = () => ({
  statusCode: null,
  headers: {},
  body: null,
  status(statusCode) {
    this.statusCode = statusCode;
    return this;
  },
  setHeader(name, value) {
    this.headers[name.toLowerCase()] = value;
  },
  send(body) {
    this.body = body;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  }
});

test("subscription orders require an organization owner or administrator", async () => {
  for (const role of ["EMPLOYEE", "COLLECTOR"]) {
    const response = createResponse();
    await createSubscriptionOrder({ user: { role }, body: {} }, response);
    assert.equal(response.statusCode, 403);
    assert.equal(response.body.message, "Only organisation administrators can manage billing");
  }

  for (const role of ["OWNER", "ADMIN"]) {
    const response = createResponse();
    await createSubscriptionOrder(
      { user: { role, organisationId: "org-test", userId: "user-test" }, body: {}, get: () => null },
      response
    );
    assert.equal(response.statusCode, 400);
  }
});

test("legacy Growth receipt download returns a labelled branded reissue without changing the original", async () => {
  const payment = {
    id: "billing-payment-legacy",
    organisationId: "org-legacy",
    customerId: null,
    amount: "2499.00",
    currency: "INR",
    status: "PAID",
    paymentMethod: "card",
    billingCycle: "MONTHLY",
    paidAt: new Date("2026-11-27T06:00:00.000Z"),
    effectiveAt: new Date("2026-11-27T06:00:00.000Z"),
    periodEndsAt: new Date("2026-12-27T06:00:00.000Z"),
    razorpayPaymentId: "pay_test_legacy",
    razorpayOrderId: "order_test_legacy",
    subscriptionId: "subscription-legacy",
    plan: { name: "Growth", description: "Growth subscription plan" },
    invoice: {
      invoiceNumber,
      createdAt: new Date("2026-11-27T06:00:00.000Z"),
      periodStart: new Date("2026-11-27T06:00:00.000Z"),
      periodEnd: new Date("2026-12-27T06:00:00.000Z")
    },
    organisation: { name: "Legacy Test Organisation", users: [] },
    customer: null
  };
  const originalPdf = Buffer.from("%PDF-1.4 legacy unbranded receipt");
  const originalHash = createHash("sha256").update(originalPdf).digest("hex");
  const storedReceipt = {
    id: "legacy-receipt",
    paymentId: payment.id,
    receiptNumber: invoiceNumber,
    pdfBytes: originalPdf,
    pdfSha256: originalHash
  };
  const originalPayment = {
    amount: payment.amount,
    invoiceNumber: payment.invoice.invoiceNumber,
    issueDate: payment.invoice.createdAt,
    periodStart: payment.invoice.periodStart,
    periodEnd: payment.invoice.periodEnd,
    transactionReference: payment.razorpayPaymentId
  };
  let receiptCreateCalls = 0;
  const db = {
    billingInvoice: {
      findFirst: async ({ where }) =>
        where.id === "invoice-legacy" && where.organisationId === payment.organisationId
          ? { paymentId: payment.id }
          : null
    },
    billingPayment: {
      findFirst: async ({ where }) =>
        where.id === payment.id &&
        where.status === "PAID" &&
        where.organisationId === payment.organisationId
          ? payment
          : null
    },
    billingPaymentReceipt: {
      findUnique: async ({ where }) =>
        where.paymentId === payment.id ? storedReceipt : null,
      create: async () => {
        receiptCreateCalls += 1;
        throw new Error("An existing receipt must not be rewritten");
      }
    }
  };
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "receipt-controller-regression-test-secret";
  try {
    const responses = [];
    for (const role of ["OWNER", "ADMIN"]) {
      const response = createResponse();
      const handler = createDownloadBillingReceiptHandler({ db });
      await handler({
        params: { id: "invoice-legacy" },
        user: { role, organisationId: payment.organisationId },
        protocol: "http",
        get: () => "localhost:5000"
      }, response);
      assert.equal(response.statusCode, 200, `${role} should retain organisation billing access`);
      responses.push(response);
    }
    const response = responses[1];

    assert.equal(response.headers["content-type"], "application/pdf");
    assert.equal(response.headers["cache-control"], "private, no-store");
    assert.ok(response.headers["content-disposition"].includes(
      `${invoiceNumber}-BRANDED-REISSUED-COPY.pdf`
    ));
    assert.equal(response.body.subarray(0, 5).toString("ascii"), "%PDF-");
    assert.equal(isBrandedSubscriptionReceiptPdf(response.body), true);
    assert.ok(response.body.includes(Buffer.from("/Subtype /Image")));
    assert.notDeepEqual(response.body, originalPdf);
    assert.deepEqual(storedReceipt.pdfBytes, originalPdf);
    assert.equal(storedReceipt.pdfSha256, originalHash);
    assert.equal(receiptCreateCalls, 0);
    assert.deepEqual({
      amount: payment.amount,
      invoiceNumber: payment.invoice.invoiceNumber,
      issueDate: payment.invoice.createdAt,
      periodStart: payment.invoice.periodStart,
      periodEnd: payment.invoice.periodEnd,
      transactionReference: payment.razorpayPaymentId
    }, originalPayment);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("billing receipt download rejects non-administrators before reading invoices", async () => {
  let invoiceLookupCalls = 0;
  const handler = createDownloadBillingReceiptHandler({
    db: {
      billingInvoice: {
        findFirst: async () => {
          invoiceLookupCalls += 1;
          return null;
        }
      }
    }
  });
  const response = createResponse();

  await handler({
    params: { id: "invoice-legacy" },
    user: { role: "STAFF", organisationId: "org-legacy" }
  }, response);

  assert.equal(response.statusCode, 403);
  assert.equal(invoiceLookupCalls, 0);
});
