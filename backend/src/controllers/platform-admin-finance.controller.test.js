import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformAdminFinanceController } from "./platform-admin-finance.controller.js";

const now = new Date("2026-12-03T10:00:00.000Z");

const response = () => ({
  statusCode: null,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const makePayment = (overrides = {}) => ({
  id: "billing-payment-1",
  organisationId: "organisation-1",
  planId: "plan-growth",
  subscriptionId: "subscription-1",
  billingCycle: "MONTHLY",
  amount: "2499.00",
  currency: "INR",
  status: "PAID",
  razorpayOrderId: "order_safe_123",
  razorpayPaymentId: "pay_safe_456",
  paymentMethod: "upi",
  errorCode: null,
  effectiveAt: new Date("2026-11-26T00:00:00.000Z"),
  periodEndsAt: new Date("2026-12-26T00:00:00.000Z"),
  paidAt: new Date("2026-11-26T00:00:00.000Z"),
  createdAt: new Date("2026-11-26T00:00:00.000Z"),
  updatedAt: new Date("2026-11-26T00:00:00.000Z"),
  organisation: { id: "organisation-1", name: "Auron Example" },
  plan: { id: "plan-growth", code: "GROWTH", name: "Growth" },
  subscription: {
    id: "subscription-1",
    status: "ACTIVE",
    startsAt: new Date("2026-11-26T00:00:00.000Z"),
    endsAt: new Date("2026-12-26T00:00:00.000Z"),
  },
  invoice: { invoiceNumber: "AUR-INV-100" },
  razorpayCustomerId: "must-not-be-returned",
  razorpayTokenId: "must-not-be-returned",
  customerId: "must-not-be-returned",
  ...overrides,
});

const makeReceipt = (overrides = {}) => ({
  id: "receipt-1",
  receiptNumber: "RCPT-100",
  receiptDate: new Date("2026-11-27T00:00:00.000Z"),
  amount: "100.00",
  currency: "INR",
  paymentMethod: "bank_transfer",
  transactionReference: "account 123456",
  status: "POSTED",
  createdAt: new Date("2026-11-27T00:00:00.000Z"),
  updatedAt: new Date("2026-11-27T00:00:00.000Z"),
  organisationId: "organisation-1",
  organisation: { id: "organisation-1", name: "Auron Example" },
  customer: {
    customerCode: "CUS-100",
    name: "Private Customer",
    email: "private@example.test",
    phone: "9999999999",
  },
  allocations: [
    {
      organisationId: "organisation-1",
      amount: "50.00",
      status: "POSTED",
      reversedAt: null,
      invoice: { invoiceNumber: "INV-100", organisationId: "organisation-1" },
    },
    {
      organisationId: "organisation-1",
      amount: "20.00",
      status: "REVERSED",
      reversedAt: new Date("2026-11-28T00:00:00.000Z"),
      invoice: { invoiceNumber: "INV-101", organisationId: "organisation-1" },
    },
    {
      organisationId: "organisation-2",
      amount: "900.00",
      status: "POSTED",
      reversedAt: null,
      invoice: { invoiceNumber: "FOREIGN-INV", organisationId: "organisation-2" },
    },
    {
      organisationId: "organisation-1",
      amount: "800.00",
      status: "POSTED",
      reversedAt: null,
      invoice: { invoiceNumber: "MISMATCH-INV", organisationId: "organisation-2" },
    },
  ],
  ...overrides,
});

test("platform payment listing filters, paginates stably, and omits credentials", async () => {
  let listArgs;
  const payment = makePayment();
  const controller = createPlatformAdminFinanceController({
    clock: () => now,
    db: {
      billingPayment: {
        findMany: async (args) => { listArgs = args; return [payment]; },
        count: async () => 37,
      },
    },
  });
  const res = response();

  await controller.listPlatformPayments({
    query: {
      page: "2",
      pageSize: "10",
      search: "auron",
      organisationId: "organisation-1",
      planId: "plan-growth",
      status: "PAID",
      currency: "inr",
      gateway: "razorpay",
      dateFrom: "2026-11-01",
      dateTo: "2026-11-30",
      dateField: "paidAt",
      sortBy: "amount",
      sortDirection: "asc",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.pagination, {
    page: 2,
    pageSize: 10,
    total: 37,
    totalPages: 4,
  });
  assert.equal(listArgs.where.organisationId, "organisation-1");
  assert.equal(listArgs.where.planId, "plan-growth");
  assert.deepEqual(listArgs.where.paidAt, {
    gte: new Date("2026-11-01T00:00:00.000Z"),
    lt: new Date("2026-12-01T00:00:00.000Z"),
  });
  assert.deepEqual(listArgs.orderBy, [{ amount: "asc" }, { id: "asc" }]);
  assert.equal(res.body.payments[0].gateway, "RAZORPAY");
  assert.equal(res.body.payments[0].paymentMethod, "UPI");
  const serialized = JSON.stringify(res.body);
  assert.equal(serialized.includes("must-not-be-returned"), false);
  assert.equal(serialized.includes("razorpayTokenId"), false);
});

test("invalid list filters are rejected before database access", async () => {
  let called = false;
  const controller = createPlatformAdminFinanceController({
    clock: () => now,
    db: {
      billingPayment: {
        findMany: async () => { called = true; return []; },
        count: async () => 0,
      },
    },
  });
  const res = response();
  await controller.listPlatformPayments({ query: { dateFrom: "2026-02-31" } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(called, false);
});

test("payment details include scoped webhook history without exposing gateway secrets", async () => {
  const controller = createPlatformAdminFinanceController({
    db: {
      billingPayment: { findUnique: async () => makePayment() },
      razorpayWebhookEvent: {
        findMany: async ({ where }) => {
          assert.deepEqual(where, {
            billingPaymentId: "billing-payment-1",
            organisationId: "organisation-1",
          });
          return [{
            id: "event-1",
            eventType: "payment.captured",
            status: "PROCESSED",
            receivedAt: now,
            processedAt: now,
            errorCode: null,
          }];
        },
      },
      auditLog: { findMany: async () => [{ action: "SUBSCRIPTION_PAYMENT_VERIFIED", entityType: "BILLING_PAYMENT", createdAt: now, metadata: { secret: true } }] },
    },
  });
  const res = response();

  await controller.getPlatformPayment({ params: { paymentId: "billing-payment-1" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.payment.gatewayTransactionReference, "pay_safe_456");
  assert.equal(res.body.reconciliationHistory[0].status, "PROCESSED");
  assert.equal(res.body.auditHistory[0].action, "SUBSCRIPTION_PAYMENT_VERIFIED");
  assert.equal(JSON.stringify(res.body).includes("secret"), false);
  assert.equal(JSON.stringify(res.body).includes("must-not-be-returned"), false);
});

test("business receipt details retain only customer reference and same-organisation allocations", async () => {
  const receipt = makeReceipt();
  const controller = createPlatformAdminFinanceController({
    db: {
      receipt: { findUnique: async () => receipt },
      auditLog: { findMany: async () => [] },
    },
  });
  const res = response();

  await controller.getBusinessCollection({ params: { receiptId: "receipt-1" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.collection.customerReference, "CUS-100");
  assert.equal(res.body.collection.transactionReference, "****3456");
  assert.equal(res.body.collection.allocationStatus, "PARTIALLY_ALLOCATED");
  assert.equal(res.body.collection.allocatedAmount, "50.00");
  assert.deepEqual(res.body.collection.invoiceReferences, ["INV-100", "INV-101"]);
  assert.equal(res.body.allocationHistory.length, 2);
  const serialized = JSON.stringify(res.body);
  assert.equal(serialized.includes("Private Customer"), false);
  assert.equal(serialized.includes("private@example.test"), false);
  assert.equal(serialized.includes("9999999999"), false);
  assert.equal(serialized.includes("FOREIGN-INV"), false);
});

test("business collection listing filters canonical receipts and paginates stably", async () => {
  let listArgs;
  const controller = createPlatformAdminFinanceController({
    clock: () => now,
    db: {
      receipt: {
        findMany: async (args) => { listArgs = args; return [makeReceipt()]; },
        count: async () => 26,
      },
    },
  });
  const res = response();

  await controller.listBusinessCollections({
    query: {
      page: "2",
      pageSize: "10",
      search: "CUS-100",
      organisationId: "organisation-1",
      status: "POSTED",
      currency: "INR",
      dateFrom: "2026-11-01",
      dateTo: "2026-11-30",
      sortBy: "receiptDate",
      sortDirection: "asc",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(listArgs.where.organisationId, "organisation-1");
  assert.equal(listArgs.where.status, "POSTED");
  assert.equal(listArgs.where.currency, "INR");
  assert.deepEqual(listArgs.where.receiptDate, {
    gte: new Date("2026-11-01T00:00:00.000Z"),
    lt: new Date("2026-12-01T00:00:00.000Z"),
  });
  assert.deepEqual(listArgs.orderBy, [{ receiptDate: "asc" }, { id: "asc" }]);
  assert.deepEqual(res.body.pagination, {
    page: 2,
    pageSize: 10,
    total: 26,
    totalPages: 3,
  });
  assert.equal(res.body.collections[0].allocationStatus, "PARTIALLY_ALLOCATED");
});

test("financial filter options are derived from persisted payment and receipt records", async () => {
  const controller = createPlatformAdminFinanceController({
    db: {
      billingPayment: {
        findMany: async ({ distinct }) => {
          if (distinct[0] === "organisationId") return [{ organisationId: "organisation-1" }];
          if (distinct[0] === "currency") return [{ currency: "INR" }];
          return [{ status: "PAID" }];
        },
      },
      receipt: {
        findMany: async ({ distinct }) => {
          if (distinct[0] === "organisationId") return [{ organisationId: "organisation-2" }];
          if (distinct[0] === "currency") return [{ currency: "USD" }];
          return [{ status: "POSTED" }];
        },
      },
      subscriptionPlan: {
        findMany: async () => [{ id: "plan-growth", code: "GROWTH", name: "Growth" }],
      },
      organisation: {
        findMany: async () => [
          { id: "organisation-1", name: "Auron Example" },
          { id: "organisation-2", name: "Other Business" },
        ],
      },
    },
  });
  const res = response();

  await controller.getAvailableFilterOptions({}, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.filterOptions.currencies, ["INR", "USD"]);
  assert.deepEqual(res.body.filterOptions.paymentStatuses, ["PAID"]);
  assert.deepEqual(res.body.filterOptions.receiptStatuses, ["POSTED"]);
  assert.deepEqual(res.body.filterOptions.gateways, ["RAZORPAY"]);
  assert.equal(res.body.filterOptions.organisations.length, 2);
});

test("database failures return explicit generic financial errors", async () => {
  const controller = createPlatformAdminFinanceController({
    db: {
      billingPayment: {
        findMany: async () => { throw Object.assign(new Error("private db details"), { code: "P1001" }); },
        count: async () => 0,
      },
    },
  });
  const res = response();

  await controller.listPlatformPayments({ query: {} }, res);
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.message, "Unable to load platform payments.");
  assert.equal(JSON.stringify(res.body).includes("private db details"), false);
});

test("payment summary separates currency and CRM collections from SaaS revenue", async () => {
  const controller = createPlatformAdminFinanceController({
    db: {
      billingPayment: {
        groupBy: async ({ where }) => {
          if (where?.status === "PAID") {
            return [
              { currency: "INR", _sum: { amount: "2499.00" }, _count: { _all: 1 } },
              { currency: "USD", _sum: { amount: "20.00" }, _count: { _all: 1 } },
            ];
          }
          return [
            { status: "PAID", currency: "INR", _sum: { amount: "2499.00" }, _count: { _all: 1 } },
            { status: "PAID", currency: "USD", _sum: { amount: "20.00" }, _count: { _all: 1 } },
            { status: "CREATED", currency: "INR", _sum: { amount: "999.00" }, _count: { _all: 2 } },
            { status: "FAILED", currency: "INR", _sum: { amount: "499.00" }, _count: { _all: 1 } },
          ];
        },
      },
      receipt: {
        groupBy: async () => [
          { status: "POSTED", currency: "INR", _sum: { amount: "5000.00" }, _count: { _all: 3 } },
          { status: "REVERSED", currency: "INR", _sum: { amount: "300.00" }, _count: { _all: 1 } },
          { status: "POSTED", currency: "USD", _sum: { amount: "75.00" }, _count: { _all: 1 } },
        ],
      },
    },
  });
  const res = response();

  await controller.getPaymentSummary({}, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.summary.totalPlatformPayments, 5);
  assert.equal(res.body.summary.successfulPlatformPayments, 2);
  assert.equal(res.body.summary.pendingPlatformPayments, 2);
  assert.equal(res.body.summary.failedPlatformPayments, 1);
  assert.deepEqual(res.body.summary.totalPlatformRevenue, [
    { currency: "INR", amount: "2499.00", count: 1 },
    { currency: "USD", amount: "20.00", count: 1 },
  ]);
  assert.deepEqual(res.body.summary.businessCollections, [
    { currency: "INR", amount: "5000.00", count: 3 },
    { currency: "USD", amount: "75.00", count: 1 },
  ]);
  assert.equal(res.body.summary.refundedPayments, null);
  assert.equal(res.body.summary.outstandingPaymentAmountAvailable, false);
});

test("analytics use captured paid dates and provide distinct currency trends", async () => {
  const queries = [];
  const controller = createPlatformAdminFinanceController({
    clock: () => now,
    db: {
      billingPayment: {
        groupBy: async (args) => {
          if (args.by.includes("status")) {
            if (args.where.status === "PAID") {
              return [{ status: "PAID", currency: "INR", _sum: { amount: "2499.00" }, _count: { _all: 1 } }];
            }
            return [{ status: "CREATED", currency: "INR", _sum: { amount: "999.00" }, _count: { _all: 1 } }];
          }
          if (args.by.includes("planId")) {
            return [{ planId: "plan-growth", currency: "INR", _sum: { amount: "2499.00" }, _count: { _all: 1 } }];
          }
          return [{ currency: "INR", _sum: { amount: "2499.00" }, _count: { _all: 1 } }];
        },
      },
      subscriptionPlan: {
        findMany: async () => [{ id: "plan-growth", code: "GROWTH", name: "Growth" }],
      },
      receipt: {
        groupBy: async () => [{ currency: "INR", _sum: { amount: "500.00" }, _count: { _all: 1 } }],
      },
      $queryRaw: async (strings, from, to) => {
        const sql = strings.join(" ");
        queries.push({ sql, from, to });
        return [{ period: new Date("2026-11-26T00:00:00.000Z"), currency: "INR", amount: "2499.00", count: 1 }];
      },
    },
  });
  const res = response();

  await controller.getRevenueAnalytics({
    query: { dateFrom: "2026-11-01", dateTo: "2026-11-30" },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.analytics.platformRevenue.daily[0].amount, "2499.00");
  assert.equal(res.body.analytics.platformRevenue.byPlan[0].plan.name, "Growth");
  assert.equal(
    res.body.analytics.platformRevenue.byStatus.find((row) => row.status === "CREATED").capturedRevenue,
    "0.00",
  );
  assert.equal(res.body.analytics.platformRevenue.byGateway[0].amount, "2499.00");
  assert.equal(res.body.analytics.businessCollections.monthly[0].currency, "INR");
  assert.equal(queries.length, 6);
  assert.ok(queries.every(({ sql }) => sql.includes('"BillingPayment"') || sql.includes('"Receipt"')));
  assert.ok(queries.every(({ from, to }) =>
    from.getTime() === new Date("2026-11-01T00:00:00.000Z").getTime() &&
    to.getTime() === new Date("2026-12-01T00:00:00.000Z").getTime(),
  ));
});

test("reconciliation reports persisted mismatches and makes untracked duplicate counts explicit", async () => {
  const controller = createPlatformAdminFinanceController({
    clock: () => now,
    db: {
      billingPayment: {
        count: async ({ where }) =>
          where.status === "PAID" ? 4 : 2,
      },
      razorpayWebhookEvent: {
        count: async () => 1,
        findMany: async () => [{
          id: "event-1",
          eventType: "payment.captured",
          status: "REJECTED",
          errorCode: "BILLING_PAYMENT_MISMATCH",
          receivedAt: now,
          billingPayment: {
            id: "billing-payment-1",
            amount: "2499.00",
            currency: "INR",
            razorpayOrderId: "order_1",
            razorpayPaymentId: null,
            organisation: { id: "organisation-1", name: "Auron Example" },
            plan: { id: "plan-growth", code: "GROWTH", name: "Growth" },
          },
        }],
      },
    },
  });
  const res = response();

  await controller.getReconciliation({ query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.reconciliation.verifiedPayments, 4);
  assert.equal(res.body.reconciliation.unverifiedPayments, 2);
  assert.equal(res.body.reconciliation.rejectedMismatchEvents, 1);
  assert.equal(res.body.reconciliation.duplicateEvents, null);
  assert.equal(res.body.reconciliation.duplicateEventTrackingAvailable, false);
});
