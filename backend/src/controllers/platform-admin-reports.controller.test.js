import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformAdminReportsController } from "./platform-admin-reports.controller.js";

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const queryRaw = async () => [];

test("organisation reports apply date and status filters with stable pagination", async () => {
  const calls = {};
  const db = {
    organisation: {
      count: async (args) => {
        calls.count = args;
        return 2;
      },
      groupBy: async () => [
        { status: "ACTIVE", _count: { _all: 1 } },
        { status: "SUSPENDED", _count: { _all: 1 } },
      ],
      findMany: async (args) => {
        calls.findMany = args;
        return [{ id: "org-1", name: "Example", status: "ACTIVE", createdAt: new Date("2026-05-01T00:00:00Z") }];
      },
    },
    $queryRaw: queryRaw,
  };
  const controller = createPlatformAdminReportsController({
    db,
    clock: () => new Date("2026-06-01T00:00:00Z"),
  });
  const res = response();

  await controller.getReport({
    query: {
      category: "organisations",
      organisationId: "org-1",
      status: "ACTIVE",
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
      page: "2",
      pageSize: "10",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.report.tables[0].pagination.page, 2);
  assert.equal(res.body.report.tables[0].pagination.total, 2);
  assert.equal(res.body.report.tables[0].rows[0].name, "Example");
  assert.equal(calls.count.where.id, "org-1");
  assert.equal(calls.count.where.status, "ACTIVE");
  assert.equal(calls.count.where.createdAt.gte.toISOString(), "2026-05-01T00:00:00.000Z");
  assert.equal(calls.count.where.createdAt.lt.toISOString(), "2026-06-01T00:00:00.000Z");
  assert.deepEqual(calls.findMany.orderBy, [{ createdAt: "desc" }, { id: "asc" }]);
  assert.equal(calls.findMany.skip, 10);
  assert.equal(calls.findMany.take, 10);
});

test("business-user export excludes credential fields and neutralizes spreadsheet formulas", async () => {
  const calls = { selectedFields: null };
  const db = {
    user: {
      count: async () => 1,
      groupBy: async ({ by }) => {
        if (by[0] === "isActive") return [{ isActive: true, _count: { _all: 1 } }];
        if (by[0] === "role") return [{ role: "OWNER", _count: { _all: 1 } }];
        return [{ organisationId: "org-1", _count: { _all: 1 } }];
      },
      findMany: async ({ select }) => {
        calls.selectedFields = select;
        return [{
          id: "user-1",
          name: "=HYPERLINK(\"https://example.test\")",
          role: "OWNER",
          isActive: true,
          createdAt: new Date("2026-05-01T00:00:00Z"),
          organisation: { id: "org-1", name: "Example Org" },
        }];
      },
    },
    organisation: {
      findMany: async () => [{ id: "org-1", name: "Example Org" }],
    },
    $queryRaw: queryRaw,
  };
  const controller = createPlatformAdminReportsController({
    db,
    clock: () => new Date("2026-06-01T00:00:00Z"),
  });
  const res = response();

  await controller.exportReport({ query: { category: "business-users" } }, res);

  assert.equal(res.statusCode, 200);
  assert.match(res.body.csv, /"'=HYPERLINK\(""https:\/\/example\.test""\)"/);
  assert.match(res.body.csv, /2026-05-01T00:00:00\.000Z/);
  assert.equal(JSON.stringify(calls.selectedFields).includes("password"), false);
  assert.equal(JSON.stringify(calls.selectedFields).includes("token"), false);
  assert.equal(JSON.stringify(calls.selectedFields).includes("mfa"), false);
  assert.equal(JSON.stringify(calls.selectedFields).includes("email"), false);
  assert.equal(res.body.csv.includes("passwordHash"), false);
  assert.equal(res.body.csv.includes("owner@example.test"), false);
});

test("platform revenue aggregates only captured payments and keeps currencies separate", async () => {
  const paidGroupFilters = [];
  const db = {
    billingPayment: {
      count: async () => 2,
      findMany: async () => [],
      groupBy: async ({ by, where }) => {
        if (by.length === 1 && by[0] === "currency") {
          paidGroupFilters.push(where);
          return [
            { currency: "INR", _sum: { amount: "150.00" }, _count: { _all: 1 } },
            { currency: "USD", _sum: { amount: "20.00" }, _count: { _all: 1 } },
          ];
        }
        return [];
      },
    },
    subscriptionPlan: {
      findMany: async () => [],
    },
    $queryRaw: queryRaw,
  };
  const controller = createPlatformAdminReportsController({
    db,
    clock: () => new Date("2026-06-01T00:00:00Z"),
  });
  const res = response();

  await controller.getReport({
    query: {
      category: "platform-revenue",
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    res.body.report.summary.filter(({ currency }) => currency).map(({ currency, value }) => [currency, value]),
    [["INR", "150.00"], ["USD", "20.00"]],
  );
  assert.equal(paidGroupFilters[0].status, "PAID");
  assert.equal(paidGroupFilters[0].paidAt.gte.toISOString(), "2026-05-01T00:00:00.000Z");
  assert.equal(paidGroupFilters[0].paidAt.lt.toISOString(), "2026-06-01T00:00:00.000Z");
});

test("subscription reports apply plan, organisation, cycle, currency, dates, and stable pagination", async () => {
  const countFilters = [];
  let listQuery;
  const counts = [4, 2, 1, 1, 0, 0, 0, 1];
  const db = {
    subscription: {
      count: async ({ where }) => {
        countFilters.push(where);
        return counts[countFilters.length - 1] || 0;
      },
      findMany: async (args) => {
        listQuery = args;
        return [{
          id: "sub-1",
          status: "ACTIVE",
          billingCycle: "YEARLY",
          billingAmount: "1200.00",
          currency: "USD",
          startsAt: new Date("2026-05-01T00:00:00Z"),
          endsAt: new Date("2027-05-01T00:00:00Z"),
          nextRenewalDate: new Date("2027-05-01T00:00:00Z"),
          createdAt: new Date("2026-05-01T00:00:00Z"),
          autoRenew: true,
          trialEndsAt: null,
          cancelledAt: null,
          organisation: { name: "Example Org" },
          plan: { id: "plan-1", name: "Growth", code: "GROWTH" },
        }];
      },
      groupBy: async ({ by }) => by.includes("planId")
        ? [{ planId: "plan-1", currency: "USD", _count: { _all: 4 }, _sum: { billingAmount: "4800.00" } }]
        : [{ billingCycle: "YEARLY", _count: { _all: 4 } }],
    },
    subscriptionPlan: {
      findMany: async () => [{ id: "plan-1", name: "Growth", code: "GROWTH" }],
    },
    $queryRaw: queryRaw,
  };
  const controller = createPlatformAdminReportsController({
    db,
    clock: () => new Date("2026-06-01T00:00:00Z"),
  });
  const res = response();

  await controller.getReport({
    query: {
      category: "subscriptions",
      organisationId: "org-1",
      planId: "plan-1",
      currency: "USD",
      billingCycle: "YEARLY",
      dateFrom: "2026-05-01",
      dateTo: "2026-05-31",
      page: "2",
      pageSize: "10",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.report.summary[0].value, 4);
  assert.equal(res.body.report.tables[0].rows[0].amount, "1200.00");
  assert.equal(listQuery.skip, 10);
  assert.equal(listQuery.take, 10);
  assert.equal(listQuery.where.organisationId, "org-1");
  assert.equal(listQuery.where.planId, "plan-1");
  assert.equal(listQuery.where.currency, "USD");
  assert.equal(listQuery.where.billingCycle, "YEARLY");
  assert.equal(listQuery.where.createdAt.gte.toISOString(), "2026-05-01T00:00:00.000Z");
  assert.equal(countFilters.length, 8);
});

test("business collection reports query posted receipts, not SaaS payments or allocations", async () => {
  let receiptWhere;
  const db = {
    receipt: {
      count: async ({ where }) => {
        receiptWhere = where;
        return 2;
      },
      findMany: async () => [],
      groupBy: async ({ by }) => {
        if (by[0] === "currency") {
          return [
            { currency: "INR", _sum: { amount: "500.00" }, _count: { _all: 1 } },
            { currency: "USD", _sum: { amount: "30.00" }, _count: { _all: 1 } },
          ];
        }
        return [];
      },
    },
    organisation: { findMany: async () => [] },
    $queryRaw: queryRaw,
  };
  const controller = createPlatformAdminReportsController({ db });
  const res = response();

  await controller.getReport({
    query: {
      category: "business-collections",
      organisationId: "org-1",
      currency: "INR",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(receiptWhere.status, "POSTED");
  assert.equal(receiptWhere.organisationId, "org-1");
  assert.equal(receiptWhere.currency, "INR");
  assert.deepEqual(
    res.body.report.summary.filter(({ currency }) => currency).map(({ currency }) => currency),
    ["INR", "USD"],
  );
});

test("billing report fetches detailed invoice pages with stable server-side bounds", async () => {
  const platformQueries = [];
  const businessQueries = [];
  const db = {
    billingInvoice: {
      count: async () => 27,
      findMany: async (args) => {
        platformQueries.push(args);
        return [];
      },
    },
    invoice: {
      findMany: async (args) => {
        businessQueries.push(args);
        return [];
      },
    },
  };
  const controller = createPlatformAdminReportsController({ db });
  const res = response();

  await controller.getReport({
    query: {
      category: "billing",
      planId: "plan-1",
      billingCycle: "YEARLY",
      page: "2",
      pageSize: "10",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.report.tables[0].pagination.total, 27);
  assert.equal(platformQueries.some(({ skip, take }) => skip === 10 && take === 10), true);
  assert.equal(businessQueries.some(({ skip, take }) => skip === 10 && take === 10), true);
  assert.equal(platformQueries[1].orderBy[1].id, "asc");
  assert.equal(platformQueries[0].where.payment.is.planId, "plan-1");
  assert.equal(platformQueries[0].where.billingCycle, "YEARLY");
  assert.equal(businessQueries[0].where.id, undefined);
});

test("report validation rejects unsupported filters and caps CSV exports", async () => {
  let countCalls = 0;
  const db = {
    organisation: {
      count: async () => {
        countCalls += 1;
        return 5_001;
      },
      groupBy: async () => [],
      findMany: async () => [],
    },
    $queryRaw: queryRaw,
  };
  const controller = createPlatformAdminReportsController({ db });
  const invalid = response();
  await controller.getReport({
    query: { category: "organisations", status: "DELETED" },
  }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(countCalls, 0);

  const oversized = response();
  await controller.exportReport({ query: { category: "organisations" } }, oversized);
  assert.equal(oversized.statusCode, 413);
  assert.match(oversized.body.message, /Narrow the filters/);
});

test("database errors return a generic report error without leaking details", async () => {
  const originalError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  try {
    const controller = createPlatformAdminReportsController({
      db: {
        organisation: {
          count: async () => {
            throw new Error("sensitive database connection detail");
          },
          groupBy: async () => [],
          findMany: async () => [],
        },
        $queryRaw: queryRaw,
      },
    });
    const res = response();

    await controller.getReport({ query: { category: "organisations" } }, res);

    assert.equal(res.statusCode, 500);
    assert.match(res.body.message, /Unable to load/);
    assert.equal(JSON.stringify(res.body).includes("sensitive database connection detail"), false);
    assert.equal(JSON.stringify(logged).includes("sensitive database connection detail"), false);
  } finally {
    console.error = originalError;
  }
});
