import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformAdminBillingController } from "./platform-admin-billing.controller.js";

const now = new Date("2026-12-03T11:00:00.000Z");
const response = () => ({
  statusCode: null,
  body: null,
  headers: {},
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
  setHeader(name, value) { this.headers[name] = value; return this; },
  send(body) { this.body = body; return this; },
});

const allocation = ({
  id = "allocation-1",
  amount = "40.00",
  organisationId = "org-1",
  status = "POSTED",
  reversedAt = null,
  receiptStatus = "POSTED",
  receiptOrganisationId = "org-1",
  receiptCurrency = "INR",
  receiptDate = new Date("2026-12-02T00:00:00.000Z"),
} = {}) => ({
  id,
  amount,
  organisationId,
  status,
  reversedAt,
  receipt: {
    id: `receipt-${id}`,
    receiptNumber: `RCPT-${id}`,
    receiptDate,
    currency: receiptCurrency,
    paymentMethod: "upi",
    transactionReference: "acct-123456",
    status: receiptStatus,
    organisationId: receiptOrganisationId,
  },
});

const businessInvoice = (overrides = {}) => ({
  id: "invoice-1",
  organisationId: "org-1",
  customerId: "customer-private-id",
  invoiceNumber: "BUS-100",
  invoiceDate: new Date("2026-11-25T00:00:00.000Z"),
  dueDate: new Date("2026-12-02T00:00:00.000Z"),
  currency: "INR",
  subtotal: "100.00",
  tax: "18.00",
  discount: "8.00",
  total: "110.00",
  status: "ISSUED",
  createdAt: new Date("2026-11-25T00:00:00.000Z"),
  updatedAt: new Date("2026-11-25T00:00:00.000Z"),
  organisation: { id: "org-1", name: "Example Business" },
  customer: {
    customerCode: "CUS-100",
    organisationId: "org-1",
    name: "Private Customer",
    email: "private@example.test",
    phone: "9999999999",
  },
  allocations: [
    allocation({ amount: "40.00" }),
    allocation({
      id: "allocation-reversed",
      amount: "9.00",
      status: "REVERSED",
      reversedAt: new Date("2026-12-02T00:00:00.000Z"),
    }),
    allocation({
      id: "allocation-cross-org",
      amount: "900.00",
      organisationId: "org-2",
      receiptOrganisationId: "org-2",
    }),
    allocation({
      id: "allocation-mismatched-receipt",
      amount: "800.00",
      receiptOrganisationId: "org-2",
    }),
  ],
  creditAdjustments: [
    { amount: "10.00", organisationId: "org-1", status: "APPROVED" },
    { amount: "500.00", organisationId: "org-2", status: "APPROVED" },
    { amount: "100.00", organisationId: "org-1", status: "PENDING" },
  ],
  notes: "Do not return customer-sensitive notes",
  ...overrides,
});

const platformInvoice = (overrides = {}) => ({
  id: "billing-invoice-1",
  organisationId: "org-1",
  paymentId: "billing-payment-1",
  invoiceNumber: "AUR-INV-100",
  planName: "Growth",
  billingCycle: "MONTHLY",
  amount: "2499.00",
  currency: "INR",
  periodStart: new Date("2026-11-25T00:00:00.000Z"),
  periodEnd: new Date("2026-12-25T00:00:00.000Z"),
  createdAt: new Date("2026-11-25T00:00:00.000Z"),
  organisation: { id: "org-1", name: "Example Business" },
  payment: {
    id: "billing-payment-1",
    organisationId: "org-1",
    status: "PAID",
    amount: "2499.00",
    currency: "INR",
    paidAt: new Date("2026-11-25T00:00:00.000Z"),
    razorpayOrderId: "order-safe",
    razorpayPaymentId: "pay-safe",
    paymentMethod: "upi",
    subscription: { id: "subscription-1" },
    razorpayTokenId: "must-not-be-returned",
  },
  ...overrides,
});

test("platform invoice list filters, paginates stably, and uses the payment snapshot", async () => {
  let listArgs;
  const controller = createPlatformAdminBillingController({
    clock: () => now,
    db: {
      billingInvoice: {
        findMany: async (args) => { listArgs = args; return [platformInvoice()]; },
        count: async () => 31,
      },
    },
  });
  const res = response();
  await controller.listPlatformInvoices({
    query: {
      page: "2",
      pageSize: "10",
      search: "Example",
      organisationId: "org-1",
      planName: "Growth",
      status: "paid",
      currency: "inr",
      dateFrom: "2026-11-01",
      dateTo: "2026-11-30",
      sortBy: "amount",
      sortDirection: "asc",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.pagination, {
    page: 2,
    pageSize: 10,
    total: 31,
    totalPages: 4,
  });
  assert.deepEqual(listArgs.orderBy, [{ amount: "asc" }, { id: "asc" }]);
  assert.deepEqual(listArgs.where.createdAt, {
    gte: new Date("2026-11-01T00:00:00.000Z"),
    lt: new Date("2026-12-01T00:00:00.000Z"),
  });
  assert.equal(res.body.invoices[0].status, "PAID");
  assert.equal(res.body.invoices[0].dueDate, null);
  assert.equal(JSON.stringify(res.body).includes("must-not-be-returned"), false);
});

test("business invoice list protects customer fields and applies stable server filters", async () => {
  let listArgs;
  const controller = createPlatformAdminBillingController({
    clock: () => now,
    db: {
      invoice: {
        findMany: async (args) => { listArgs = args; return [businessInvoice()]; },
        count: async () => 1,
      },
    },
  });
  const res = response();
  await controller.listBusinessInvoices({
    query: {
      search: "CUS-100",
      organisationId: "org-1",
      status: "issued",
      currency: "INR",
      dateFrom: "2026-11-01",
      dateTo: "2026-11-30",
      dueDateFrom: "2026-12-01",
      dueDateTo: "2026-12-31",
      sortBy: "dueDate",
      sortDirection: "asc",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(listArgs.orderBy, [{ dueDate: "asc" }, { id: "asc" }]);
  assert.deepEqual(listArgs.where.dueDate, {
    gte: new Date("2026-12-01T00:00:00.000Z"),
    lt: new Date("2027-01-01T00:00:00.000Z"),
  });
  assert.equal(res.body.invoices[0].customerReference, "CUS-100");
  assert.equal(res.body.invoices[0].paidAmount, "40.00");
  assert.equal(res.body.invoices[0].outstandingAmount, "60.00");
  assert.equal(res.body.invoices[0].balanceStatus, "PARTIALLY_PAID");
  const serialized = JSON.stringify(res.body);
  assert.equal(serialized.includes("Private Customer"), false);
  assert.equal(serialized.includes("private@example.test"), false);
  assert.equal(serialized.includes("9999999999"), false);
  assert.equal(serialized.includes("customer-private-id"), false);
  assert.equal(serialized.includes("Do not return customer-sensitive notes"), false);
});

test("business invoice details include only scoped payment history and safe audit fields", async () => {
  const controller = createPlatformAdminBillingController({
    clock: () => now,
    db: {
      invoice: { findUnique: async () => businessInvoice() },
      auditLog: {
        findMany: async ({ where }) => {
          assert.equal(where.organisationId, "org-1");
          return [{
            action: "INVOICE_UPDATED",
            entityType: "INVOICE",
            createdAt: now,
            metadata: { private: "must-not-be-returned" },
          }];
        },
      },
    },
  });
  const res = response();
  await controller.getBusinessInvoice({ params: { invoiceId: "invoice-1" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.invoice.paymentHistory.length, 2);
  assert.equal(res.body.invoice.paymentHistory[0].gatewayReference, "****3456");
  assert.equal(res.body.auditHistory[0].action, "INVOICE_UPDATED");
  const serialized = JSON.stringify(res.body);
  assert.equal(serialized.includes("Private Customer"), false);
  assert.equal(serialized.includes("must-not-be-returned"), false);
  assert.equal(serialized.includes("allocation-cross-org"), false);
});

test("billing summary separates SaaS and CRM values and uses canonical allocation balances", async () => {
  const fixtures = [
    businessInvoice({
      id: "paid",
      invoiceNumber: "BUS-PAID",
      total: "50.00",
      dueDate: new Date("2026-12-02T00:00:00.000Z"),
      allocations: [allocation({ amount: "50.00" })],
      creditAdjustments: [],
    }),
    businessInvoice({
      id: "open",
      invoiceNumber: "BUS-OPEN",
      total: "30.00",
      dueDate: new Date("2026-12-20T00:00:00.000Z"),
      allocations: [],
      creditAdjustments: [],
    }),
    businessInvoice({
      id: "cancelled",
      invoiceNumber: "BUS-CANCELLED",
      total: "500.00",
      status: "CANCELLED",
      allocations: [],
      creditAdjustments: [],
    }),
  ];
  const controller = createPlatformAdminBillingController({
    clock: () => now,
    db: {
      billingInvoice: { findMany: async () => [platformInvoice()] },
      invoice: { findMany: async () => fixtures },
    },
  });
  const res = response();
  await controller.getBillingSummary({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.summary.platform.totalInvoices, 1);
  assert.deepEqual(res.body.summary.platform.totalBilledByCurrency, [{ currency: "INR", amount: "2499.00" }]);
  assert.deepEqual(res.body.summary.platform.totalPaidByCurrency, [{ currency: "INR", amount: "2499.00" }]);
  assert.equal(res.body.summary.platform.pendingInvoices, null);
  assert.equal(res.body.summary.business.paidInvoices, 1);
  assert.equal(res.body.summary.business.pendingInvoices, 1);
  assert.equal(res.body.summary.business.cancelledInvoices, 1);
  assert.deepEqual(res.body.summary.business.outstandingByCurrency, [{ currency: "INR", amount: "30.00" }]);
});

test("platform invoice PDF is generated only after finding the invoice and is private", async () => {
  let rendered;
  const controller = createPlatformAdminBillingController({
    db: {
      billingInvoice: {
        findUnique: async ({ where, select }) => {
          assert.deepEqual(where, { id: "billing-invoice-1" });
          assert.deepEqual(select.payment.select, {
            organisationId: true,
            status: true,
            paidAt: true,
            razorpayPaymentId: true,
          });
          assert.deepEqual(select.organisation.select.settings.select, {
            legalName: true,
            registeredAddress: true,
            businessAddress: true,
          });
          const invoice = platformInvoice();
          delete invoice.payment.razorpayTokenId;
          return invoice;
        },
      },
    },
    renderPdf: async (invoice) => {
      rendered = invoice;
      return Buffer.from("%PDF-test");
    },
  });
  const res = response();
  await controller.downloadPlatformInvoicePdf({
    params: { invoiceId: "billing-invoice-1" },
    query: { preview: "1" },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["Content-Type"], "application/pdf");
  assert.match(res.headers["Content-Disposition"], /^inline;/);
  assert.equal(res.headers["Cache-Control"], "private, no-store");
  assert.equal(rendered.invoiceNumber, "AUR-INV-100");
  assert.equal(rendered.payment.razorpayPaymentId, "pay-safe");
  assert.equal(rendered.payment.razorpayTokenId, undefined);
});

test("billing analytics separates invoice and payment dates by currency", async () => {
  const controller = createPlatformAdminBillingController({
    clock: () => now,
    db: {
      billingInvoice: {
        findMany: async ({ where }) => {
          assert.deepEqual(where.createdAt, {
            gte: new Date("2026-11-01T00:00:00.000Z"),
            lt: new Date("2026-12-01T00:00:00.000Z"),
          });
          return [{
            amount: "2499.00",
            currency: "INR",
            createdAt: new Date("2026-11-25T00:00:00.000Z"),
            organisationId: "org-1",
          }];
        },
      },
      billingPayment: {
        findMany: async ({ where }) => {
          assert.deepEqual(where.paidAt, {
            not: null,
            gte: new Date("2026-11-01T00:00:00.000Z"),
            lt: new Date("2026-12-01T00:00:00.000Z"),
          });
          return [{
            amount: "2499.00",
            currency: "INR",
            paidAt: new Date("2026-11-25T00:00:00.000Z"),
            organisationId: "org-1",
            invoice: { organisationId: "org-1" },
          }];
        },
      },
      invoice: {
        findMany: async () => [{
          total: "110.00",
          currency: "INR",
          invoiceDate: new Date("2026-11-25T00:00:00.000Z"),
        }],
      },
      receiptAllocation: {
        findMany: async () => [{
          amount: "40.00",
          organisationId: "org-1",
        status: "POSTED",
        reversedAt: null,
          invoice: { organisationId: "org-1", currency: "INR" },
          receipt: {
            organisationId: "org-1",
            currency: "INR",
            receiptDate: new Date("2026-11-28T00:00:00.000Z"),
            status: "POSTED",
          },
        }],
      },
    },
  });
  const res = response();
  await controller.getBillingAnalytics({
    query: { dateFrom: "2026-11-01", dateTo: "2026-11-30" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.analytics.platform.billed.monthly, [{
    period: "2026-11",
    currency: "INR",
    amount: "2499.00",
    count: 1,
  }]);
  assert.deepEqual(res.body.analytics.business.paid.daily, [{
    period: "2026-11-28",
    currency: "INR",
    amount: "40.00",
    count: 1,
  }]);
});

test("invalid dates fail before database access and database errors are explicit", async () => {
  let called = false;
  const controller = createPlatformAdminBillingController({
    clock: () => now,
    db: {
      billingInvoice: {
        findMany: async () => { called = true; throw new Error("database down"); },
        count: async () => 0,
      },
    },
  });
  const invalid = response();
  await controller.listPlatformInvoices({ query: { dateFrom: "2026-02-31" } }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(called, false);

  const failure = response();
  await controller.listPlatformInvoices({ query: {} }, failure);
  assert.equal(failure.statusCode, 500);
  assert.equal(failure.body.success, false);
});
