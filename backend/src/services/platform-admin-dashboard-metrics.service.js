import { Prisma } from "@prisma/client";
import prisma from "../config/prisma.js";

const MONTHS_TO_SHOW = 12;

const toDecimal = (value) => new Prisma.Decimal(value ?? 0);
const toMoneyString = (value) =>
  toDecimal(value).toDecimalPlaces(2).toFixed(2);

const monthKey = (value) => {
  const date = new Date(value);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
};

const makeMonthRange = (now) => {
  const firstMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - MONTHS_TO_SHOW + 1, 1),
  );
  const months = Array.from({ length: MONTHS_TO_SHOW }, (_, index) => {
    const start = new Date(firstMonth);
    start.setUTCMonth(start.getUTCMonth() + index);
    return { month: monthKey(start), start };
  });

  return {
    months,
    start: firstMonth,
    end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
  };
};

export const activeSubscriptionWhere = (now) => ({
  status: "ACTIVE",
  startsAt: { lte: now },
  OR: [{ endsAt: null }, { endsAt: { gt: now } }, { autoRenew: true }],
});

export const paidMrrSubscriptionWhere = (now) => ({
  ...activeSubscriptionWhere(now),
  billingAmount: { gt: 0 },
  payment: {
    is: {
      status: "PAID",
      paidAt: { not: null },
    },
  },
});

export const summarizeMrrGroups = (mrrGroups) => {
  const mrrByCurrency = new Map();
  let includedMrrSubscriptions = 0;
  for (const group of mrrGroups) {
    const billingCycle = String(group.billingCycle || "").trim().toUpperCase();
    const count = group._count._all;
    if (billingCycle !== "MONTHLY" && billingCycle !== "YEARLY") continue;

    includedMrrSubscriptions += count;
    const currency = String(group.currency || "").trim().toUpperCase();
    const amount = toDecimal(group._sum.billingAmount);
    const monthlyAmount =
      billingCycle === "YEARLY" ? amount.dividedBy(12) : amount;
    mrrByCurrency.set(
      currency,
      (mrrByCurrency.get(currency) || toDecimal(0)).plus(monthlyAmount),
    );
  }

  return {
    includedMrrSubscriptions,
    mrrByCurrency: [...mrrByCurrency.entries()]
      .map(([currency, amount]) => ({
        currency,
        amount: toMoneyString(amount),
      }))
      .sort((left, right) => left.currency.localeCompare(right.currency)),
  };
};

export const getPlatformAdminDashboardMetrics = async ({
  db = prisma,
  now = new Date(),
} = {}) => {
  const currentTime = new Date(now);
  const { months, start, end } = makeMonthRange(currentTime);
  const activeWhere = activeSubscriptionWhere(currentTime);

  const [
    totalOrganisations,
    organisationStatusGroups,
    totalBusinessUsers,
    totalCustomers,
    activeSubscriptions,
    mrrGroups,
    collectionGroups,
    organisationGrowthRows,
    revenueTrendRows,
  ] = await Promise.all([
    db.organisation.count(),
    db.organisation.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    db.user.count(),
    db.customer.count(),
    db.subscription.count({ where: activeWhere }),
    db.subscription.groupBy({
      by: ["currency", "billingCycle"],
      where: paidMrrSubscriptionWhere(currentTime),
      _sum: { billingAmount: true },
      _count: { _all: true },
    }),
    db.receipt.groupBy({
      by: ["currency"],
      where: { status: "POSTED" },
      _sum: { amount: true },
    }),
    db.$queryRaw`
      SELECT date_trunc('month', "createdAt") AS "month",
             COUNT(*)::int AS "count"
      FROM "Organisation"
      WHERE "createdAt" >= ${start} AND "createdAt" < ${end}
      GROUP BY 1
      ORDER BY 1
    `,
    db.$queryRaw`
      SELECT date_trunc('month', "paidAt") AS "month",
             "currency",
             SUM("amount") AS "amount"
      FROM "BillingPayment"
      WHERE "status" = 'PAID'
        AND "paidAt" IS NOT NULL
        AND "paidAt" >= ${start}
        AND "paidAt" < ${end}
      GROUP BY 1, "currency"
      ORDER BY 1, "currency"
    `,
  ]);

  let activeOrganisations = 0;
  let suspendedOrganisations = 0;
  for (const group of organisationStatusGroups) {
    const status = String(group.status || "").trim().toUpperCase();
    if (status === "ACTIVE") activeOrganisations = group._count._all;
    if (status === "SUSPENDED") suspendedOrganisations = group._count._all;
  }

  const { includedMrrSubscriptions, mrrByCurrency } =
    summarizeMrrGroups(mrrGroups);

  const totalCollectionsByCurrency = collectionGroups
    .map((group) => ({
      currency: String(group.currency || "").trim().toUpperCase(),
      amount: toMoneyString(group._sum.amount),
    }))
    .sort((left, right) => left.currency.localeCompare(right.currency));

  const organisationCountsByMonth = new Map(
    organisationGrowthRows.map((row) => [monthKey(row.month), Number(row.count)]),
  );
  const organisationGrowth = months.map(({ month }) => ({
    month,
    count: organisationCountsByMonth.get(month) || 0,
  }));

  const revenueTrends = new Map();
  for (const row of revenueTrendRows) {
    const currency = String(row.currency || "").trim().toUpperCase();
    if (!revenueTrends.has(currency)) revenueTrends.set(currency, new Map());
    revenueTrends.get(currency).set(monthKey(row.month), toMoneyString(row.amount));
  }

  return {
    metrics: {
      totalOrganisations,
      activeOrganisations,
      suspendedOrganisations,
      totalBusinessUsers,
      totalCustomers,
      activeSubscriptions,
      mrrByCurrency,
      mrrExcludedSubscriptions: Math.max(
        0,
        activeSubscriptions - includedMrrSubscriptions,
      ),
      totalCollectionsByCurrency,
    },
    charts: {
      organisationGrowth,
      revenueByCurrency: [...revenueTrends.entries()]
        .map(([currency, amounts]) => ({
          currency,
          values: months.map(({ month }) => ({
            month,
            amount: amounts.get(month) || "0.00",
          })),
        }))
        .sort((left, right) => left.currency.localeCompare(right.currency)),
    },
  };
};
