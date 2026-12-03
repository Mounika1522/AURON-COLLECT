import assert from "node:assert/strict";
import test from "node:test";
import { getPlatformAdminDashboardMetrics } from "./platform-admin-dashboard-metrics.service.js";

const now = new Date("2026-12-15T12:00:00.000Z");

const createDatabase = () => {
  const calls = {};
  const db = {
    organisation: {
      count: async () => {
        calls.organisationCount = (calls.organisationCount || 0) + 1;
        return 7;
      },
      groupBy: async (args) => {
        calls.organisationGroupBy = args;
        return [
          { status: "ACTIVE", _count: { _all: 3 } },
          { status: "SUSPENDED", _count: { _all: 1 } },
          { status: "PENDING", _count: { _all: 3 } },
        ];
      },
    },
    user: {
      count: async () => {
        calls.userCount = (calls.userCount || 0) + 1;
        return 12;
      },
    },
    customer: {
      count: async () => {
        calls.customerCount = (calls.customerCount || 0) + 1;
        return 35;
      },
    },
    subscription: {
      count: async (args) => {
        calls.activeSubscriptionCount = args;
        return 5;
      },
      groupBy: async (args) => {
        calls.mrrGroupBy = args;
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
          {
            currency: "INR",
            billingCycle: "QUARTERLY",
            _sum: { billingAmount: "600.00" },
            _count: { _all: 1 },
          },
        ];
      },
    },
    receipt: {
      groupBy: async (args) => {
        calls.collectionGroupBy = args;
        return [
          { currency: "USD", _sum: { amount: "20.25" } },
          { currency: "INR", _sum: { amount: "500.00" } },
        ];
      },
    },
    $queryRaw: async (strings, ...values) => {
      const query = strings.join(" ");
      calls.rawQueries ||= [];
      calls.rawQueries.push({ query, values });
      if (query.includes('"Organisation"')) {
        return [
          { month: new Date("2026-01-01T00:00:00.000Z"), count: 2 },
          { month: new Date("2026-12-01T00:00:00.000Z"), count: 3 },
        ];
      }
      return [
        {
          month: new Date("2026-01-01T00:00:00.000Z"),
          currency: "USD",
          amount: "4.25",
        },
        {
          month: new Date("2026-12-01T00:00:00.000Z"),
          currency: "INR",
          amount: "125.50",
        },
      ];
    },
  };
  return { db, calls };
};

test("aggregates platform counts, verified MRR and collections without mixing currencies", async () => {
  const { db, calls } = createDatabase();
  const result = await getPlatformAdminDashboardMetrics({ db, now });

  assert.deepEqual(result.metrics, {
    totalOrganisations: 7,
    activeOrganisations: 3,
    suspendedOrganisations: 1,
    totalBusinessUsers: 12,
    totalCustomers: 35,
    activeSubscriptions: 5,
    mrrByCurrency: [
      { currency: "INR", amount: "2200.00" },
      { currency: "USD", amount: "30.00" },
    ],
    mrrExcludedSubscriptions: 2,
    totalCollectionsByCurrency: [
      { currency: "INR", amount: "500.00" },
      { currency: "USD", amount: "20.25" },
    ],
  });

  assert.equal(calls.organisationCount, 1);
  assert.deepEqual(calls.organisationGroupBy.by, ["status"]);
  assert.equal(calls.userCount, 1);
  assert.equal(calls.customerCount, 1);
  assert.equal(calls.activeSubscriptionCount.where.status, "ACTIVE");
  assert.deepEqual(calls.activeSubscriptionCount.where.startsAt, { lte: now });
  assert.deepEqual(calls.mrrGroupBy.where.payment, {
    is: { status: "PAID", paidAt: { not: null } },
  });
  assert.deepEqual(calls.mrrGroupBy.where.billingAmount, { gt: 0 });
  assert.deepEqual(calls.collectionGroupBy.where, { status: "POSTED" });
});

test("returns twelve real date-based organisation and revenue chart buckets", async () => {
  const { db, calls } = createDatabase();
  const result = await getPlatformAdminDashboardMetrics({ db, now });

  assert.equal(result.charts.organisationGrowth.length, 12);
  assert.deepEqual(result.charts.organisationGrowth[0], {
    month: "2026-01",
    count: 2,
  });
  assert.deepEqual(result.charts.organisationGrowth[1], {
    month: "2026-02",
    count: 0,
  });
  assert.deepEqual(result.charts.organisationGrowth[11], {
    month: "2026-12",
    count: 3,
  });
  assert.deepEqual(result.charts.revenueByCurrency, [
    {
      currency: "INR",
      values: [
        { month: "2026-01", amount: "0.00" },
        { month: "2026-02", amount: "0.00" },
        { month: "2026-03", amount: "0.00" },
        { month: "2026-04", amount: "0.00" },
        { month: "2026-05", amount: "0.00" },
        { month: "2026-06", amount: "0.00" },
        { month: "2026-07", amount: "0.00" },
        { month: "2026-08", amount: "0.00" },
        { month: "2026-09", amount: "0.00" },
        { month: "2026-10", amount: "0.00" },
        { month: "2026-11", amount: "0.00" },
        { month: "2026-12", amount: "125.50" },
      ],
    },
    {
      currency: "USD",
      values: [
        { month: "2026-01", amount: "4.25" },
        { month: "2026-02", amount: "0.00" },
        { month: "2026-03", amount: "0.00" },
        { month: "2026-04", amount: "0.00" },
        { month: "2026-05", amount: "0.00" },
        { month: "2026-06", amount: "0.00" },
        { month: "2026-07", amount: "0.00" },
        { month: "2026-08", amount: "0.00" },
        { month: "2026-09", amount: "0.00" },
        { month: "2026-10", amount: "0.00" },
        { month: "2026-11", amount: "0.00" },
        { month: "2026-12", amount: "0.00" },
      ],
    },
  ]);
  assert.equal(calls.rawQueries.length, 2);
  assert.match(calls.rawQueries[1].query, /FROM "BillingPayment"/);
  assert.match(calls.rawQueries[1].query, /"status" = 'PAID'/);
  assert.deepEqual(calls.rawQueries[0].values, [
    new Date("2026-01-01T00:00:00.000Z"),
    new Date("2027-01-01T00:00:00.000Z"),
  ]);
});

test("propagates data-layer failures for the controller to report", async () => {
  const { db } = createDatabase();
  db.customer.count = async () => {
    throw new Error("database details must not reach the response");
  };

  await assert.rejects(
    getPlatformAdminDashboardMetrics({ db, now }),
    /database details must not reach the response/,
  );
});
