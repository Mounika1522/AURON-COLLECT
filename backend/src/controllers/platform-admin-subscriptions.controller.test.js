import assert from "node:assert/strict";
import test from "node:test";
import {
  createPlatformAdminSubscriptionsController,
} from "./platform-admin-subscriptions.controller.js";

const now = new Date("2026-12-03T10:00:00.000Z");

const createResponse = () => ({
  statusCode: null,
  body: null,
  status(statusCode) {
    this.statusCode = statusCode;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const makeSubscription = (overrides = {}) => ({
  id: "subscription-1",
  organisationId: "organisation-1",
  planId: "plan-growth",
  status: "ACTIVE",
  billingCycle: "MONTHLY",
  startsAt: new Date("2026-11-26T10:00:00.000Z"),
  endsAt: new Date("2026-12-26T10:00:00.000Z"),
  trialEndsAt: null,
  cancelledAt: null,
  createdAt: new Date("2026-11-03T10:00:00.000Z"),
  updatedAt: new Date("2026-11-03T10:00:00.000Z"),
  billingAmount: "2499.00",
  currency: "INR",
  autoRenew: false,
  autoRenewRequested: false,
  nextRenewalDate: null,
  lastRenewalStatus: "NOT_SCHEDULED",
  renewalAttempts: 0,
  organisation: {
    id: "organisation-1",
    name: "Auron Example",
    status: "ACTIVE",
    createdAt: new Date("2025-01-01T00:00:00.000Z"),
  },
  plan: {
    id: "plan-growth",
    code: "GROWTH",
    name: "Growth",
    description: "Growth plan",
    currency: "INR",
    monthlyPrice: "2499.00",
    yearlyPrice: null,
    features: [],
    isActive: true,
  },
  ...overrides,
});

test("global list searches, filters, paginates stably, and selects no payment credentials", async () => {
  const calls = {};
  const controller = createPlatformAdminSubscriptionsController({
    clock: () => now,
    db: {
      subscription: {
        findMany: async (args) => {
          if (args.distinct) return [{ currency: "INR" }, { currency: "USD" }];
          calls.list = args;
          return [makeSubscription()];
        },
        count: async ({ where }) => {
          calls.count = where;
          return 31;
        },
      },
      organisation: {
        findMany: async () => [{ id: "organisation-1", name: "Auron Example" }],
      },
      subscriptionPlan: {
        findMany: async () => [{ id: "plan-growth", code: "GROWTH", name: "Growth" }],
      },
    },
  });
  const response = createResponse();

  await controller.listSubscriptions({
    query: {
      page: "2",
      pageSize: "10",
      search: "auron",
      organisationId: "organisation-1",
      planId: "plan-growth",
      status: "ACTIVE",
      billingCycle: "MONTHLY",
      currency: "INR",
      startDateFrom: "2026-11-01",
      startDateTo: "2026-11-30",
      renewalDateFrom: "2026-12-01",
      renewalDateTo: "2026-12-31",
      sortBy: "organisationName",
      sortDirection: "asc",
    },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.subscriptions.length, 1);
  assert.equal(response.body.subscriptions[0].billingAmount, "2499.00");
  assert.equal(response.body.subscriptions[0].lifecycleStatus, "ACTIVE");
  assert.deepEqual(response.body.filterOptions.currencies, ["INR", "USD"]);
  assert.deepEqual(response.body.pagination, {
    page: 2,
    pageSize: 10,
    total: 31,
    totalPages: 4,
  });
  assert.deepEqual(calls.list.orderBy, [
    { organisation: { name: "asc" } },
    { id: "asc" },
  ]);
  assert.deepEqual(calls.list.skip, 10);
  assert.deepEqual(calls.list.take, 10);
  assert.equal(calls.list.where.AND.some((item) => item.organisationId), true);
  assert.equal(calls.list.where.AND.some((item) => item.planId), true);
  assert.equal(
    calls.list.where.AND.some((item) =>
      item.OR?.some((part) => part.id?.contains === "auron"),
    ),
    true,
  );
  assert.equal(calls.list.select.razorpayTokenId, undefined);
  assert.equal(calls.list.select.razorpayCustomerId, undefined);
  assert.equal(calls.list.select.paymentMethod, undefined);
});

test("invalid list filters are rejected before database access", async () => {
  let queries = 0;
  const controller = createPlatformAdminSubscriptionsController({
    db: {
      subscription: {
        findMany: async () => { queries += 1; return []; },
        count: async () => { queries += 1; return 0; },
      },
      organisation: { findMany: async () => { queries += 1; return []; } },
      subscriptionPlan: { findMany: async () => { queries += 1; return []; } },
    },
  });

  for (const query of [
    { page: "0" },
    { pageSize: "101" },
    { status: "WAITING" },
    { billingCycle: "QUARTERLY" },
    { currency: "INR1" },
    { sortBy: "razorpayTokenId" },
    { startDateFrom: "2026-02-31" },
    { renewalDateFrom: "2026-12-10", renewalDateTo: "2026-12-01" },
  ]) {
    const response = createResponse();
    await controller.listSubscriptions({ query }, response);
    assert.equal(response.statusCode, 400);
    assert.equal(response.body.success, false);
  }
  assert.equal(queries, 0);
});

test("analytics uses Dashboard active and verified MRR definitions with currency separation", async () => {
  const calls = [];
  const controller = createPlatformAdminSubscriptionsController({
    clock: () => now,
    db: {
      subscription: {
        count: async (args) => {
          calls.push(args);
          return args?.where?.status === "ACTIVE" ? 4 : 9;
        },
        groupBy: async (args) => {
          calls.push(args);
          return [
            {
              currency: "INR",
              billingCycle: "MONTHLY",
              _sum: { billingAmount: "1200.00" },
              _count: { _all: 1 },
            },
            {
              currency: "INR",
              billingCycle: "YEARLY",
              _sum: { billingAmount: "12000.00" },
              _count: { _all: 1 },
            },
            {
              currency: "USD",
              billingCycle: "MONTHLY",
              _sum: { billingAmount: "30.00" },
              _count: { _all: 1 },
            },
          ];
        },
      },
    },
  });
  const response = createResponse();

  await controller.getSubscriptionAnalytics({}, response);

  assert.equal(response.statusCode, 200, response.body?.message);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.analytics.totalSubscriptions, 9);
  assert.equal(response.body.analytics.activeSubscriptions, 4);
  assert.equal(response.body.analytics.upcomingRenewalWindowDays, 30);
  assert.deepEqual(response.body.analytics.mrrByCurrency, [
    { currency: "INR", amount: "2200.00" },
    { currency: "USD", amount: "30.00" },
  ]);
  const groupQuery = calls.find((item) => item?.by);
  assert.deepEqual(groupQuery.where.payment, {
    is: { status: "PAID", paidAt: { not: null } },
  });
  assert.deepEqual(groupQuery.where.billingAmount, { gt: 0 });
});

test("details scope payments and audit history to the subscription organisation and omit credentials", async () => {
  const calls = {};
  const subscription = makeSubscription({
    razorpaySubscriptionId: "private-subscription-ref",
    razorpayCustomerId: "private-customer-ref",
    razorpayTokenId: "private-token",
    paymentMethod: "card",
  });
  const controller = createPlatformAdminSubscriptionsController({
    clock: () => now,
    db: {
      subscription: {
        findUnique: async () => subscription,
        findMany: async (args) => {
          calls.subscriptionQueries ||= [];
          calls.subscriptionQueries.push(args);
          return [];
        },
      },
      billingPayment: {
        findMany: async (args) => {
          calls.paymentWhere = args.where;
          calls.paymentSelect = args.select;
          return [{
            id: "billing-payment-1",
            status: "FAILED",
            billingCycle: "MONTHLY",
            amount: "2499.00",
            currency: "INR",
            effectiveAt: now,
            periodEndsAt: new Date("2027-01-03T10:00:00.000Z"),
            paidAt: null,
            createdAt: now,
            errorCode: "PAYMENT_FAILED",
            plan: { id: "plan-growth", code: "GROWTH", name: "Growth" },
            invoice: null,
            razorpayOrderId: "should-not-be-selected",
          }];
        },
        count: async ({ where }) => {
          assert.deepEqual(where, calls.paymentWhere);
          return 1;
        },
      },
      platformAuditLog: {
        findMany: async () => [{
          action: "SUBSCRIPTION_AUTO_RENEW_DISABLED",
          entityType: "SUBSCRIPTION",
          entityId: subscription.id,
          createdAt: now,
        }],
      },
      auditLog: { findMany: async () => [] },
    },
  });
  const response = createResponse();

  await controller.getSubscription({ params: { subscriptionId: subscription.id } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.subscription.lifecycleStatus, "ACTIVE");
  assert.equal(response.body.paymentHistory.payments[0].amount, "2499.00");
  assert.equal(response.body.paymentHistory.payments[0].razorpayOrderId, undefined);
  assert.equal(response.body.subscription.razorpayTokenId, undefined);
  assert.equal(response.body.subscription.paymentMethod, undefined);
  assert.deepEqual(calls.paymentWhere, {
    organisationId: "organisation-1",
    OR: [
      { subscriptionId: "subscription-1" },
      { renewalSourceSubscriptionId: "subscription-1" },
    ],
  });
  assert.equal(calls.paymentSelect.razorpayOrderId, undefined);
  assert.equal(response.body.auditHistory[0].source, "PLATFORM_ADMIN");
});

test("payment history validates pagination and never queries payments without an organisation scope", async () => {
  let paymentQuery;
  const controller = createPlatformAdminSubscriptionsController({
    db: {
      subscription: {
        findUnique: async () => ({ id: "subscription-1", organisationId: "organisation-1" }),
      },
      billingPayment: {
        findMany: async (args) => { paymentQuery = args; return []; },
        count: async () => 0,
      },
    },
  });
  const response = createResponse();
  await controller.getSubscriptionPayments({
    params: { subscriptionId: "subscription-1" },
    query: { page: "2", pageSize: "5" },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(paymentQuery.where.organisationId, "organisation-1");
  assert.equal(paymentQuery.skip, 5);
  assert.equal(paymentQuery.take, 5);
  assert.deepEqual(paymentQuery.where.OR, [
    { subscriptionId: "subscription-1" },
    { renewalSourceSubscriptionId: "subscription-1" },
  ]);
});

test("unsupported action body, disabled auto-renew, missing subscription, and database errors are explicit", async () => {
  const baseDb = {
    $transaction: async (callback) => callback({
      subscription: {
        findFirst: async () => ({
          id: "subscription-1",
          organisationId: "organisation-1",
          status: "ACTIVE",
          autoRenew: false,
          autoRenewRequested: false,
        }),
      },
    }),
  };
  const controller = createPlatformAdminSubscriptionsController({ db: baseDb });

  const invalidBody = createResponse();
  await controller.disableAutoRenew({
    body: { cancel: true },
    params: { subscriptionId: "subscription-1" },
    platformAdmin: { id: "admin-1" },
  }, invalidBody);
  assert.equal(invalidBody.statusCode, 400);

  const notEnabled = createResponse();
  await controller.disableAutoRenew({
    body: {},
    params: { subscriptionId: "subscription-1" },
    platformAdmin: { id: "admin-1" },
  }, notEnabled);
  assert.equal(notEnabled.statusCode, 409);

  const missingController = createPlatformAdminSubscriptionsController({
    db: {
      subscription: { findUnique: async () => null },
    },
  });
  const missing = createResponse();
  await missingController.getSubscription({
    params: { subscriptionId: "missing" },
  }, missing);
  assert.equal(missing.statusCode, 404);

  const failingController = createPlatformAdminSubscriptionsController({
    db: {
      subscription: {
        count: async () => { throw Object.assign(new Error(), { code: "P1001" }); },
        groupBy: async () => [],
      },
    },
  });
  const failing = createResponse();
  await failingController.getSubscriptionAnalytics({}, failing);
  assert.equal(failing.statusCode, 500);
  assert.match(failing.body.message, /Unable to process/);
});
