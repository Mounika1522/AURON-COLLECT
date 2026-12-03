import { Prisma } from "@prisma/client";
import prisma from "../config/prisma.js";
import {
  activeSubscriptionWhere,
} from "../services/platform-admin-dashboard-metrics.service.js";
import {
  formatBusinessInvoice,
  summaryForInvoices,
} from "./platform-admin-billing.controller.js";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
const MAX_PAGE = 1_000_000;
const MAX_EXPORT_ROWS = 5_000;
const MAX_DATE_RANGE_DAYS = 5 * 366;
const CATEGORIES = new Set([
  "organisations",
  "business-users",
  "subscriptions",
  "platform-revenue",
  "business-collections",
  "billing",
  "growth",
]);
const CATEGORY_LABELS = {
  organisations: "Organisation Reports",
  "business-users": "Business User Reports",
  subscriptions: "Subscription Reports",
  "platform-revenue": "Platform Revenue Reports",
  "business-collections": "Business Collection Reports",
  billing: "Billing Reports",
  growth: "Growth Reports",
};
const CATEGORY_STATUSES = {
  organisations: ["ACTIVE", "SUSPENDED"],
  "business-users": ["ACTIVE", "INACTIVE"],
  subscriptions: ["ACTIVE", "TRIAL", "EXPIRED", "CANCELLED", "PENDING", "PAST_DUE"],
  "platform-revenue": ["PAID", "CREATING", "CREATED", "PROCESSING", "FAILED"],
  "business-collections": ["POSTED"],
  billing: ["PAID", "OPEN", "OVERDUE", "PARTIALLY_PAID", "CANCELLED", "FAILED"],
  growth: [],
};
const BUSINESS_INVOICE_EXCLUDED_STATUSES = ["DRAFT", "CANCELLED", "WRITTEN_OFF"];
const MAX_TEXT_LENGTH = 128;

export class PlatformAdminReportsError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "PlatformAdminReportsError";
    this.status = status;
  }
}

const hasControlCharacters = (value) =>
  Array.from(value).some((character) => {
    const code = character.codePointAt(0);
    return code < 32 || code === 127;
  });

const parseDate = (value, field, endExclusive = false) => {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new PlatformAdminReportsError(`${field} must use YYYY-MM-DD format.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new PlatformAdminReportsError(`${field} is not a valid date.`);
  }
  if (endExclusive) date.setUTCDate(date.getUTCDate() + 1);
  return date;
};

const parsePositiveInteger = (value, field, fallback, maximum) => {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new PlatformAdminReportsError(`${field} must be a positive integer.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new PlatformAdminReportsError(`${field} is outside the supported range.`);
  }
  return parsed;
};

const parseTextFilter = (value, field) => {
  if (value === undefined || value === "") return undefined;
  if (
    typeof value !== "string" ||
    value.length > MAX_TEXT_LENGTH ||
    hasControlCharacters(value)
  ) {
    throw new PlatformAdminReportsError(`${field} is invalid.`);
  }
  return value.trim();
};

const parseFilters = (query = {}, now = new Date(), exporting = false) => {
  const allowedKeys = new Set([
    "category",
    "dateFrom",
    "dateTo",
    "organisationId",
    "planId",
    "status",
    "currency",
    "billingCycle",
    "page",
    "pageSize",
  ]);
  if (Object.keys(query).some((key) => !allowedKeys.has(key))) {
    throw new PlatformAdminReportsError("One or more report filters are not supported.");
  }
  const category = query.category;
  if (typeof category !== "string" || !CATEGORIES.has(category)) {
    throw new PlatformAdminReportsError("A supported report category is required.");
  }
  const from = parseDate(query.dateFrom, "dateFrom");
  const to = parseDate(query.dateTo, "dateTo", true);
  if (from && to && from >= to) {
    throw new PlatformAdminReportsError("dateFrom must be earlier than or equal to dateTo.");
  }
  if (
    from &&
    to &&
    to.getTime() - from.getTime() > MAX_DATE_RANGE_DAYS * 86_400_000
  ) {
    throw new PlatformAdminReportsError("The report date range is too large.");
  }
  const currency = parseTextFilter(query.currency, "currency");
  if (currency && !/^[A-Za-z]{3}$/.test(currency)) {
    throw new PlatformAdminReportsError("currency must be a three-letter code.");
  }
  const billingCycle = parseTextFilter(query.billingCycle, "billingCycle");
  if (billingCycle && !["MONTHLY", "YEARLY"].includes(billingCycle.toUpperCase())) {
    throw new PlatformAdminReportsError("billingCycle must be MONTHLY or YEARLY.");
  }
  const status = parseTextFilter(query.status, "status");
  if (status && !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(status)) {
    throw new PlatformAdminReportsError("status is invalid.");
  }
  const normalizedStatus = status?.toUpperCase();
  if (
    normalizedStatus &&
    !CATEGORY_STATUSES[category].includes(normalizedStatus)
  ) {
    throw new PlatformAdminReportsError(
      `status is not supported for ${CATEGORY_LABELS[category].toLowerCase()}.`,
    );
  }
  const page = exporting ? 1 : parsePositiveInteger(query.page, "page", 1, MAX_PAGE);
  const pageSize = exporting
    ? MAX_EXPORT_ROWS + 1
    : parsePositiveInteger(query.pageSize, "pageSize", DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  const filters = {
    category,
    from,
    to,
    organisationId: parseTextFilter(query.organisationId, "organisationId"),
    planId: parseTextFilter(query.planId, "planId"),
    status: normalizedStatus,
    currency: currency?.toUpperCase(),
    billingCycle: billingCycle?.toUpperCase(),
    page,
    pageSize,
    exporting,
  };
  return filters;
};

const dateWhere = (field, filters) => {
  if (!filters.from && !filters.to) return {};
  return {
    [field]: {
      ...(filters.from ? { gte: filters.from } : {}),
      ...(filters.to ? { lt: filters.to } : {}),
    },
  };
};

const formatMoney = (value) => {
  if (value === null || value === undefined) return "0.00";
  if (typeof value?.toFixed === "function") return value.toFixed(2);
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : "0.00";
};

const normalizeCurrency = (value) => String(value || "").trim().toUpperCase();

const monthKey = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || "");
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
};

const yearKey = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || "");
  return String(date.getUTCFullYear());
};

const trendRange = (filters, now) => {
  const end = filters.to || new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const start = filters.from || new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 11, 1));
  return { start, end };
};

const column = (key, label) => ({ key, label });
const makeTable = (key, title, columns, rows, pagination) => ({
  key,
  title,
  columns,
  rows,
  pagination,
});
const makeChart = (key, title, type, data, currency = null) => ({
  key,
  title,
  type,
  currency,
  data,
});

const pagination = (total, filters) => ({
  page: filters.page,
  pageSize: filters.exporting ? MAX_EXPORT_ROWS : filters.pageSize,
  total,
  totalPages: Math.ceil(total / (filters.exporting ? MAX_EXPORT_ROWS : filters.pageSize)),
});

const rejectLargeExport = (total, filters) => {
  if (filters.exporting && total > MAX_EXPORT_ROWS) {
    throw new PlatformAdminReportsError(
      `This export contains more than ${MAX_EXPORT_ROWS} rows. Narrow the filters and try again.`,
      413,
    );
  }
};

const paginationArgs = (filters) => ({
  skip: filters.exporting ? 0 : (filters.page - 1) * filters.pageSize,
  take: filters.pageSize,
});

const sqlColumn = (name) => Prisma.raw(`"${name}"`);
const sqlTable = (name) => Prisma.raw(`"${name}"`);

const queryTimeSeries = (
  db,
  {
    table,
    dateField,
    from,
    to,
    granularity = "month",
    amountField = null,
    filters,
    statusField = "status",
    includePlan = false,
    includeBillingCycle = false,
  },
) => {
  const dateColumn = sqlColumn(dateField);
  const conditions = [
    Prisma.sql`${dateColumn} >= ${from}`,
    Prisma.sql`${dateColumn} < ${to}`,
  ];
  if (filters.organisationId) {
    const organisationField = table === "Organisation" ? "id" : "organisationId";
    conditions.push(Prisma.sql`${sqlColumn(organisationField)} = ${filters.organisationId}`);
  }
  if (filters.planId && includePlan) {
    conditions.push(Prisma.sql`"planId" = ${filters.planId}`);
  }
  if (filters.billingCycle && includeBillingCycle) {
    conditions.push(Prisma.sql`"billingCycle" = ${filters.billingCycle}`);
  }
  if (filters.currency && amountField) {
    conditions.push(Prisma.sql`"currency" = ${filters.currency}`);
  }
  if (filters.status && statusField) {
    if (statusField === "isActive") {
      conditions.push(Prisma.sql`"isActive" = ${filters.status === "ACTIVE"}`);
    } else {
      conditions.push(Prisma.sql`${sqlColumn(statusField)} = ${filters.status}`);
    }
  }
  const period = Prisma.sql`date_trunc(${granularity}, ${dateColumn})`;
  const value = amountField
    ? Prisma.sql`SUM(${sqlColumn(amountField)})`
    : Prisma.sql`COUNT(*)::int`;
  const currencyProjection = amountField
    ? Prisma.sql`, "currency" AS "currency"`
    : Prisma.empty;
  const currencyGrouping = amountField ? Prisma.sql`, "currency"` : Prisma.empty;
  return db.$queryRaw(Prisma.sql`
    SELECT ${period} AS "period",
           ${value} AS "value"${currencyProjection}
    FROM ${sqlTable(table)}
    WHERE ${Prisma.join(conditions, " AND ")}
    GROUP BY 1${currencyGrouping}
    ORDER BY 1${currencyGrouping}
  `);
};

const timeSeriesData = (rows, amountField = false, granularity = "month") =>
  rows.map((row) => ({
    period: granularity === "year" ? yearKey(row.period) : monthKey(row.period),
    ...(amountField
      ? {
          currency: normalizeCurrency(row.currency),
          amount: formatMoney(row.value),
        }
      : { count: Number(row.value || 0) }),
  }));

const countStatus = (groups, key, predicate) =>
  groups.reduce(
    (total, group) => total + (predicate(group[key]) ? Number(group._count._all) : 0),
    0,
  );

const safeCsvCell = (value) => {
  let text = value instanceof Date
    ? value.toISOString()
    : value === null || value === undefined
      ? ""
      : String(value);
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

const csvForReport = (report) => {
  const lines = [
    `Report,${safeCsvCell(report.title)}`,
    `Generated at,${safeCsvCell(report.generatedAt)}`,
    `Currency totals are kept separate; see the currency column for each amount.`,
    "",
  ];
  for (const table of report.tables) {
    lines.push(safeCsvCell(table.title));
    lines.push(table.columns.map(({ label }) => safeCsvCell(label)).join(","));
    for (const row of table.rows) {
      lines.push(table.columns.map(({ key }) => safeCsvCell(row[key])).join(","));
    }
    lines.push("");
  }
  return `${lines.join("\r\n")}\r\n`;
};

const currentPageArgs = (filters) => paginationArgs(filters);

const organizationReport = async (db, filters, now) => {
  const where = {
    ...(filters.organisationId ? { id: filters.organisationId } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...dateWhere("createdAt", filters),
  };
  const [total, statusGroups, rows, monthly] = await Promise.all([
    db.organisation.count({ where }),
    db.organisation.groupBy({
      by: ["status"],
      where,
      _count: { _all: true },
    }),
    db.organisation.findMany({
      where,
      select: { id: true, name: true, status: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      ...currentPageArgs(filters),
    }),
    queryTimeSeries(db, {
      table: "Organisation",
      dateField: "createdAt",
      ...trendRange(filters, now),
      filters,
    }),
  ]);
  rejectLargeExport(total, filters);
  const active = countStatus(statusGroups, "status", (status) => status === "ACTIVE");
  const suspended = countStatus(statusGroups, "status", (status) => status === "SUSPENDED");
  return {
    summary: [
      { label: "Organisations in range", value: total },
      { label: "Active", value: active },
      { label: "Suspended", value: suspended },
    ],
    charts: [
      makeChart(
        "organisation-growth",
        "Monthly registrations",
        "line",
        timeSeriesData(monthly),
      ),
      makeChart(
        "organisation-status",
        "Organisation status",
        "donut",
        [
          { label: "Active", value: active },
          { label: "Suspended", value: suspended },
          { label: "Other", value: Math.max(0, total - active - suspended) },
        ].filter((item) => item.value > 0),
      ),
    ],
    tables: [
      makeTable(
        "organisations",
        "Organisations",
        [
          column("name", "Organisation"),
          column("status", "Status"),
          column("createdAt", "Registered"),
        ],
        rows,
        pagination(total, filters),
      ),
    ],
  };
};

const businessUserReport = async (db, filters, now) => {
  const where = {
    ...(filters.organisationId ? { organisationId: filters.organisationId } : {}),
    ...(filters.status ? { isActive: filters.status === "ACTIVE" } : {}),
    ...dateWhere("createdAt", filters),
  };
  const [total, statusGroups, roles, organisationCounts, rows, monthly] = await Promise.all([
    db.user.count({ where }),
    db.user.groupBy({
      by: ["isActive"],
      where,
      _count: { _all: true },
    }),
    db.user.groupBy({
      by: ["role"],
      where,
      _count: { _all: true },
      orderBy: { role: "asc" },
    }),
    db.user.groupBy({
      by: ["organisationId"],
      where,
      _count: { _all: true },
      orderBy: { organisationId: "asc" },
    }),
    db.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        role: true,
        isActive: true,
        createdAt: true,
        organisation: { select: { id: true, name: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      ...currentPageArgs(filters),
    }),
    queryTimeSeries(db, {
      table: "User",
      dateField: "createdAt",
      ...trendRange(filters, now),
      filters,
      statusField: "isActive",
    }),
  ]);
  rejectLargeExport(total, filters);
  const active = countStatus(statusGroups, "isActive", Boolean);
  const inactive = countStatus(statusGroups, "isActive", (value) => !value);
  const organisationIds = organisationCounts.map((row) => row.organisationId);
  const organisations = organisationIds.length
    ? await db.organisation.findMany({
        where: { id: { in: organisationIds } },
        select: { id: true, name: true },
      })
    : [];
  const organisationNames = new Map(organisations.map((item) => [item.id, item.name]));
  return {
    summary: [
      { label: "Business users in range", value: total },
      { label: "Active accounts", value: active },
      { label: "Inactive accounts", value: inactive },
    ],
    charts: [
      makeChart(
        "business-user-growth",
        "Monthly business-user registrations",
        "line",
        timeSeriesData(monthly),
      ),
      makeChart(
        "user-roles",
        "Role distribution",
        "bar",
        roles.map((item) => ({ label: item.role, value: item._count._all })),
      ),
      makeChart(
        "users-by-organisation",
        "Business users by organisation",
        "bar",
        organisationCounts.map((item) => ({
          label: organisationNames.get(item.organisationId) || "Organisation",
          value: item._count._all,
        })),
      ),
      makeChart(
        "user-status",
        "Account status",
        "donut",
        [
          { label: "Active", value: active },
          { label: "Inactive", value: inactive },
        ].filter((item) => item.value > 0),
      ),
    ],
    tables: [
      makeTable(
        "business-users",
        "Business users",
        [
          column("name", "Name"),
          column("organisation", "Organisation"),
          column("role", "Role"),
          column("status", "Status"),
          column("createdAt", "Registered"),
        ],
        rows.map((user) => ({
          name: user.name,
          email: user.email,
          organisation: user.organisation?.name || "—",
          role: user.role,
          status: user.isActive ? "ACTIVE" : "INACTIVE",
          createdAt: user.createdAt,
        })),
        pagination(total, filters),
      ),
    ],
  };
};

const activeStatusWhere = (now) => ({
  AND: [
    activeSubscriptionWhere(now),
    { OR: [{ trialEndsAt: null }, { trialEndsAt: { lte: now } }] },
  ],
});

const subscriptionStatusWhere = (status, now) => {
  if (status === "ACTIVE") return activeStatusWhere(now);
  if (status === "TRIAL") {
    return { AND: [activeSubscriptionWhere(now), { trialEndsAt: { gt: now } }] };
  }
  if (status === "CANCELLED") {
    return {
      OR: [
        { status: { in: ["CANCELLED", "CANCELED"] } },
        { cancelledAt: { not: null } },
      ],
    };
  }
  if (status === "EXPIRED") {
    return {
      OR: [
        { status: "EXPIRED" },
        {
          AND: [
            { status: { in: ["ACTIVE", "SCHEDULED"] } },
            { endsAt: { lte: now } },
            { autoRenew: false },
            { cancelledAt: null },
          ],
        },
      ],
    };
  }
  if (status === "PENDING") return { status: { in: ["PENDING", "SCHEDULED"] } };
  if (status === "PAST_DUE") return { status: "PAST_DUE" };
  throw new PlatformAdminReportsError("status is not supported for subscription reports.");
};

const subscriptionReport = async (db, filters, now) => {
  const baseWhere = {
    ...(filters.organisationId ? { organisationId: filters.organisationId } : {}),
    ...(filters.planId ? { planId: filters.planId } : {}),
    ...(filters.currency ? { currency: filters.currency } : {}),
    ...(filters.billingCycle ? { billingCycle: filters.billingCycle } : {}),
    ...dateWhere("createdAt", filters),
  };
  const where = filters.status
    ? { AND: [baseWhere, subscriptionStatusWhere(filters.status, now)] }
    : baseWhere;
  const [total, subscriptions, planGroups, cycleGroups, active, trial, cancelled, expired, pending, pastDue, upcoming, monthly, plans] =
    await Promise.all([
      db.subscription.count({ where }),
      db.subscription.findMany({
        where,
        select: {
          id: true,
          status: true,
          billingCycle: true,
          billingAmount: true,
          currency: true,
          startsAt: true,
          endsAt: true,
          nextRenewalDate: true,
          createdAt: true,
          autoRenew: true,
          trialEndsAt: true,
          cancelledAt: true,
          organisation: { select: { name: true } },
          plan: { select: { id: true, name: true, code: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        ...currentPageArgs(filters),
      }),
      db.subscription.groupBy({
        by: ["planId", "currency"],
        where: baseWhere,
        _count: { _all: true },
        _sum: { billingAmount: true },
      }),
      db.subscription.groupBy({
        by: ["billingCycle"],
        where: baseWhere,
        _count: { _all: true },
      }),
      db.subscription.count({ where: { AND: [baseWhere, activeStatusWhere(now)] } }),
      db.subscription.count({
        where: { AND: [baseWhere, subscriptionStatusWhere("TRIAL", now)] },
      }),
      db.subscription.count({
        where: { AND: [baseWhere, subscriptionStatusWhere("CANCELLED", now)] },
      }),
      db.subscription.count({
        where: { AND: [baseWhere, subscriptionStatusWhere("EXPIRED", now)] },
      }),
      db.subscription.count({
        where: { AND: [baseWhere, subscriptionStatusWhere("PENDING", now)] },
      }),
      db.subscription.count({
        where: { AND: [baseWhere, subscriptionStatusWhere("PAST_DUE", now)] },
      }),
      db.subscription.count({
        where: {
          AND: [
            baseWhere,
            activeSubscriptionWhere(now),
            { autoRenew: true },
            { nextRenewalDate: { gte: now, lte: new Date(now.getTime() + 30 * 86_400_000) } },
          ],
        },
      }),
      queryTimeSeries(db, {
        table: "Subscription",
        dateField: "createdAt",
        ...trendRange(filters, now),
        filters,
        includePlan: true,
        includeBillingCycle: true,
      }),
      db.subscriptionPlan.findMany({
        select: { id: true, name: true, code: true },
      }),
    ]);
  rejectLargeExport(total, filters);
  const planNames = new Map(plans.map((plan) => [plan.id, plan]));
  return {
    summary: [
      { label: "Subscriptions in range", value: total },
      { label: "Active", value: active },
      { label: "Expired", value: expired },
      { label: "Cancelled", value: cancelled },
      { label: "Upcoming renewals (30 days)", value: upcoming },
    ],
    charts: [
      makeChart(
        "subscription-growth",
        "Monthly subscription registrations",
        "line",
        timeSeriesData(monthly),
      ),
      makeChart(
        "subscriptions-by-plan",
        "Subscriptions by plan and currency",
        "bar",
        planGroups.map((item) => ({
          label: `${planNames.get(item.planId)?.name || "Plan"} · ${normalizeCurrency(item.currency)}`,
          value: item._count._all,
          currency: normalizeCurrency(item.currency),
          amount: formatMoney(item._sum.billingAmount),
        })),
      ),
      makeChart(
        "subscriptions-by-cycle",
        "Billing cycle distribution",
        "donut",
        cycleGroups.map((item) => ({ label: item.billingCycle, value: item._count._all })),
      ),
      makeChart(
        "subscription-status",
        "Subscription lifecycle",
        "donut",
        [
          { label: "Active", value: active },
          { label: "Trial", value: trial },
          { label: "Expired", value: expired },
          { label: "Cancelled", value: cancelled },
          { label: "Pending", value: pending },
          { label: "Past due", value: pastDue },
        ].filter((item) => item.value > 0),
      ),
    ],
    tables: [
      makeTable(
        "subscriptions",
        "Subscriptions",
        [
          column("organisation", "Organisation"),
          column("plan", "Plan"),
          column("status", "Status"),
          column("billingCycle", "Billing cycle"),
          column("amount", "Billing amount"),
          column("currency", "Currency"),
          column("nextRenewalDate", "Next renewal"),
          column("createdAt", "Created"),
        ],
        subscriptions.map((item) => ({
          organisation: item.organisation?.name || "—",
          plan: item.plan?.name || "—",
          status: item.status,
          billingCycle: item.billingCycle,
          amount: formatMoney(item.billingAmount),
          currency: normalizeCurrency(item.currency),
          nextRenewalDate: item.nextRenewalDate,
          createdAt: item.createdAt,
        })),
        pagination(total, filters),
      ),
    ],
  };
};

const revenueReport = async (db, filters, now) => {
  const paymentWhere = {
    ...(filters.organisationId ? { organisationId: filters.organisationId } : {}),
    ...(filters.planId ? { planId: filters.planId } : {}),
    ...(filters.currency ? { currency: filters.currency } : {}),
    ...(filters.billingCycle ? { billingCycle: filters.billingCycle } : {}),
  };
  const capturedWhere = {
    ...paymentWhere,
    status: filters.status && filters.status !== "PAID"
      ? "__NO_CAPTURED_STATUS__"
      : "PAID",
    paidAt: {
      not: null,
      ...(filters.from ? { gte: filters.from } : {}),
      ...(filters.to ? { lt: filters.to } : {}),
    },
  };
  const attemptsWhere = {
    ...paymentWhere,
    ...(filters.status ? { status: filters.status } : {}),
    ...dateWhere("createdAt", filters),
  };
  const [total, payments, paidGroups, planGroups, statusGroups, monthly, annual] =
    await Promise.all([
      db.billingPayment.count({ where: attemptsWhere }),
      db.billingPayment.findMany({
        where: attemptsWhere,
        select: {
          amount: true,
          currency: true,
          status: true,
          billingCycle: true,
          paidAt: true,
          createdAt: true,
          organisation: { select: { name: true } },
          plan: { select: { name: true, code: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        ...currentPageArgs(filters),
      }),
      db.billingPayment.groupBy({
        by: ["currency"],
        where: capturedWhere,
        _sum: { amount: true },
        _count: { _all: true },
      }),
      db.billingPayment.groupBy({
        by: ["planId", "currency"],
        where: capturedWhere,
        _sum: { amount: true },
        _count: { _all: true },
      }),
      db.billingPayment.groupBy({
        by: ["status", "currency"],
        where: {
          ...paymentWhere,
          ...(filters.status ? { status: filters.status } : {}),
          ...dateWhere("createdAt", filters),
        },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      queryTimeSeries(db, {
        table: "BillingPayment",
        dateField: "paidAt",
        ...trendRange(filters, now),
        filters: { ...filters, status: "PAID" },
        amountField: "amount",
        includePlan: true,
        includeBillingCycle: true,
      }),
      queryTimeSeries(db, {
        table: "BillingPayment",
        dateField: "paidAt",
        ...trendRange(filters, now),
        granularity: "year",
        filters: { ...filters, status: "PAID" },
        amountField: "amount",
        includePlan: true,
        includeBillingCycle: true,
      }),
    ]);
  rejectLargeExport(total, filters);
  const plans = await db.subscriptionPlan.findMany({
    select: { id: true, name: true },
  });
  const planNames = new Map(plans.map((plan) => [plan.id, plan.name]));
  const totalsByCurrency = paidGroups
    .map((item) => ({
      currency: normalizeCurrency(item.currency),
      amount: formatMoney(item._sum.amount),
      count: item._count._all,
    }))
    .sort((left, right) => left.currency.localeCompare(right.currency));
  const statusData = statusGroups.map((item) => ({
    label: `${item.status} · ${normalizeCurrency(item.currency)}`,
    value: item._count._all,
    currency: normalizeCurrency(item.currency),
    amount: formatMoney(item._sum.amount),
  }));
  const byPlan = planGroups.map((item) => ({
    label: `${planNames.get(item.planId) || "Plan"} · ${normalizeCurrency(item.currency)}`,
    value: item._count._all,
    currency: normalizeCurrency(item.currency),
    amount: formatMoney(item._sum.amount),
  }));
  const monthlyData = timeSeriesData(monthly, true);
  const annualData = timeSeriesData(annual, true, "year");
  const charts = [];
  const currencies = [...new Set(monthlyData.map((item) => item.currency))].sort();
  for (const currency of currencies) {
    charts.push(makeChart(
      `revenue-monthly-${currency}`,
      "Monthly captured SaaS revenue",
      "line",
      monthlyData.filter((item) => item.currency === currency),
      currency,
    ));
    charts.push(makeChart(
      `revenue-annual-${currency}`,
      "Annual captured SaaS revenue",
      "bar",
      annualData.filter((item) => item.currency === currency)
        .map((item) => ({ label: item.period, value: Number(item.amount), currency })),
      currency,
    ));
  }
  if (byPlan.length) charts.push(makeChart("revenue-by-plan", "Captured revenue by plan", "bar", byPlan));
  if (statusData.length) charts.push(makeChart("revenue-payment-status", "Payment status distribution", "bar", statusData));
  return {
    summary: [
      { label: "Payment attempts in range", value: total },
      ...totalsByCurrency.map((item) => ({
        label: `Captured SaaS revenue · ${item.currency}`,
        value: item.amount,
        currency: item.currency,
      })),
    ],
    charts,
    tables: [
      makeTable(
        "platform-revenue",
        "Canonical SaaS BillingPayment records",
        [
          column("organisation", "Organisation"),
          column("plan", "Plan"),
          column("billingCycle", "Billing cycle"),
          column("status", "Payment status"),
          column("amount", "Amount"),
          column("currency", "Currency"),
          column("paidAt", "Captured at"),
          column("createdAt", "Created"),
        ],
        payments.map((payment) => ({
          organisation: payment.organisation?.name || "—",
          plan: payment.plan?.name || "—",
          billingCycle: payment.billingCycle,
          status: payment.status,
          amount: formatMoney(payment.amount),
          currency: normalizeCurrency(payment.currency),
          paidAt: payment.paidAt,
          createdAt: payment.createdAt,
        })),
        pagination(total, filters),
      ),
    ],
  };
};

const businessCollectionsReport = async (db, filters, now) => {
  if (filters.status && filters.status !== "POSTED") {
    return {
      summary: [
        { label: "Posted CRM receipts", value: 0 },
      ],
      charts: [],
      tables: [
        makeTable(
          "business-collections",
          "Posted CRM receipts",
          [
            column("organisation", "Organisation"),
            column("receiptNumber", "Receipt"),
            column("receiptDate", "Receipt date"),
            column("amount", "Amount"),
            column("currency", "Currency"),
          ],
          [],
          pagination(0, filters),
        ),
      ],
    };
  }
  const where = {
    status: "POSTED",
    ...(filters.organisationId ? { organisationId: filters.organisationId } : {}),
    ...(filters.currency ? { currency: filters.currency } : {}),
    ...dateWhere("receiptDate", filters),
  };
  const [total, receipts, totals, organisationGroups, monthly] = await Promise.all([
    db.receipt.count({ where }),
    db.receipt.findMany({
      where,
      select: {
        receiptNumber: true,
        receiptDate: true,
        amount: true,
        currency: true,
        organisation: { select: { name: true } },
      },
      orderBy: [{ receiptDate: "desc" }, { receiptNumber: "asc" }, { id: "asc" }],
      ...currentPageArgs(filters),
    }),
    db.receipt.groupBy({
      by: ["currency"],
      where,
      _sum: { amount: true },
      _count: { _all: true },
    }),
    db.receipt.groupBy({
      by: ["organisationId", "currency"],
      where,
      _sum: { amount: true },
      _count: { _all: true },
    }),
    queryTimeSeries(db, {
      table: "Receipt",
      dateField: "receiptDate",
      ...trendRange(filters, now),
      filters: { ...filters, status: "POSTED" },
      amountField: "amount",
    }),
  ]);
  rejectLargeExport(total, filters);
  const organisationIds = [...new Set(organisationGroups.map((row) => row.organisationId))];
  const organisations = organisationIds.length
    ? await db.organisation.findMany({
        where: { id: { in: organisationIds } },
        select: { id: true, name: true },
      })
    : [];
  const organisationNames = new Map(organisations.map((row) => [row.id, row.name]));
  const byCurrency = totals.map((item) => ({
    currency: normalizeCurrency(item.currency),
    amount: formatMoney(item._sum.amount),
    count: item._count._all,
  }));
  const monthlyData = timeSeriesData(monthly, true);
  const charts = [...new Set(monthlyData.map((item) => item.currency))]
    .sort()
    .map((currency) => makeChart(
      `collections-monthly-${currency}`,
      "Monthly posted CRM collections",
      "line",
      monthlyData.filter((item) => item.currency === currency),
      currency,
    ));
  charts.push(makeChart(
    "collections-by-organisation",
    "Posted collections by organisation and currency",
    "bar",
    organisationGroups.map((item) => ({
      label: `${organisationNames.get(item.organisationId) || "Organisation"} · ${normalizeCurrency(item.currency)}`,
      value: Number(formatMoney(item._sum.amount)),
      currency: normalizeCurrency(item.currency),
      amount: formatMoney(item._sum.amount),
    })),
  ));
  return {
    summary: [
      { label: "Posted CRM receipts", value: total },
      ...byCurrency.map((item) => ({
        label: `Posted collections · ${item.currency}`,
        value: item.amount,
        currency: item.currency,
      })),
    ],
    charts,
    tables: [
      makeTable(
        "business-collections",
        "Canonical posted CRM receipts",
        [
          column("organisation", "Organisation"),
          column("receiptNumber", "Receipt"),
          column("receiptDate", "Receipt date"),
          column("amount", "Amount"),
          column("currency", "Currency"),
        ],
        receipts.map((receipt) => ({
          organisation: receipt.organisation?.name || "—",
          receiptNumber: receipt.receiptNumber,
          receiptDate: receipt.receiptDate,
          amount: formatMoney(receipt.amount),
          currency: normalizeCurrency(receipt.currency),
        })),
        pagination(total, filters),
      ),
    ],
  };
};

const moneyToCents = (value) => {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(formatMoney(value));
  if (!match) return 0n;
  const cents = BigInt(match[2]) * 100n + BigInt((match[3] || "").padEnd(2, "0"));
  return match[1] ? -cents : cents;
};

const centsToMoney = (value) => {
  const absolute = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
};

const aggregateMoneyByPeriod = (rows, getDate, getAmount, getCurrency) => {
  const groups = new Map();
  for (const row of rows) {
    const date = getDate(row);
    const currency = normalizeCurrency(getCurrency(row));
    if (!date || !currency) continue;
    const period = monthKey(date);
    const key = `${period}:${currency}`;
    groups.set(key, (groups.get(key) || 0n) + moneyToCents(getAmount(row)));
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, cents]) => {
      const [period, currency] = key.split(":");
      return { period, currency, amount: centsToMoney(cents) };
    });
};

const billingReport = async (db, filters, now) => {
  const platformWhere = {
    ...(filters.organisationId ? { organisationId: filters.organisationId } : {}),
    ...(filters.currency ? { currency: filters.currency } : {}),
    ...(filters.billingCycle ? { billingCycle: filters.billingCycle } : {}),
    ...((filters.planId || filters.status)
      ? {
          payment: {
            is: {
              ...(filters.planId ? { planId: filters.planId } : {}),
              ...(filters.status ? { status: filters.status } : {}),
            },
          },
        }
      : {}),
    ...dateWhere("createdAt", filters),
  };
  const businessWhere = {
    ...(filters.organisationId ? { organisationId: filters.organisationId } : {}),
    ...(filters.currency ? { currency: filters.currency } : {}),
    ...dateWhere("invoiceDate", filters),
  };
  const [platformTotal, platformRowsAll, platformRowsPage, businessRowsFetched, businessRowsPage] =
    await Promise.all([
      db.billingInvoice.count({ where: platformWhere }),
      db.billingInvoice.findMany({
        where: platformWhere,
        select: {
          id: true,
          organisationId: true,
          invoiceNumber: true,
          planName: true,
          billingCycle: true,
          amount: true,
          currency: true,
          periodStart: true,
          periodEnd: true,
          createdAt: true,
          organisation: { select: { name: true } },
          payment: {
            select: {
              organisationId: true,
              status: true,
              amount: true,
              currency: true,
              paidAt: true,
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      }),
      db.billingInvoice.findMany({
        where: platformWhere,
        select: {
          id: true,
          organisationId: true,
          invoiceNumber: true,
          planName: true,
          billingCycle: true,
          amount: true,
          currency: true,
          createdAt: true,
          organisation: { select: { name: true } },
          payment: {
            select: {
              organisationId: true,
              status: true,
              amount: true,
              currency: true,
              paidAt: true,
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        ...paginationArgs(filters),
      }),
      db.invoice.findMany({
        where: businessWhere,
        select: {
          id: true,
          invoiceNumber: true,
          organisationId: true,
          invoiceDate: true,
          dueDate: true,
          currency: true,
          subtotal: true,
          tax: true,
          discount: true,
          total: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          organisation: { select: { id: true, name: true } },
          allocations: {
            select: {
              amount: true,
              organisationId: true,
              status: true,
              reversedAt: true,
              receipt: {
                select: {
                  organisationId: true,
                  currency: true,
                  status: true,
                  receiptDate: true,
                },
              },
            },
          },
          creditAdjustments: {
            select: {
              amount: true,
              organisationId: true,
              status: true,
            },
          },
        },
        orderBy: [{ invoiceDate: "desc" }, { id: "asc" }],
      }),
      filters.status
        ? Promise.resolve(null)
        : db.invoice.findMany({
            where: businessWhere,
            select: {
              id: true,
              invoiceNumber: true,
              organisationId: true,
              invoiceDate: true,
              dueDate: true,
              currency: true,
              subtotal: true,
              tax: true,
              discount: true,
              total: true,
              status: true,
              createdAt: true,
              updatedAt: true,
              organisation: { select: { id: true, name: true } },
              allocations: {
                select: {
                  amount: true,
                  organisationId: true,
                  status: true,
                  reversedAt: true,
                  receipt: {
                    select: {
                      organisationId: true,
                      currency: true,
                      status: true,
                      receiptDate: true,
                    },
                  },
                },
              },
              creditAdjustments: {
                select: {
                  amount: true,
                  organisationId: true,
                  status: true,
                },
              },
            },
            orderBy: [{ invoiceDate: "desc" }, { id: "asc" }],
            ...paginationArgs(filters),
          }),
    ]);
  const businessPairs = businessRowsFetched.map((invoice) => ({
    invoice,
    formatted: formatBusinessInvoice(invoice, { now }),
  }));
  const filteredBusinessPairs = filters.status
    ? businessPairs.filter(({ formatted }) =>
        formatted.balanceStatus === filters.status ||
        formatted.status === filters.status,
      )
    : businessPairs;
  const businessRowsAll = filteredBusinessPairs.map(({ invoice }) => invoice);
  const formattedBusinessRowsAll = filteredBusinessPairs.map(({ formatted }) => formatted);
  const businessTotal = filteredBusinessPairs.length;
  rejectLargeExport(platformTotal + businessTotal, filters);
  const billingSummary = summaryForInvoices(businessRowsAll, platformRowsAll, now);
  const platformRows = platformRowsPage.map((invoice) => {
    const payment = invoice.payment?.organisationId === invoice.organisationId
      ? invoice.payment
      : null;
    const paid = payment?.status === "PAID" && payment.paidAt;
    const currencyMismatch = payment &&
      normalizeCurrency(payment.currency) !== normalizeCurrency(invoice.currency);
    const paidAmount = paid && !currencyMismatch ? formatMoney(payment.amount) : "0.00";
    const outstandingAmount = currencyMismatch
      ? null
      : centsToMoney(
          moneyToCents(invoice.amount) -
          (paid ? moneyToCents(payment.amount) : 0n) > 0n
            ? moneyToCents(invoice.amount) - (paid ? moneyToCents(payment.amount) : 0n)
            : 0n,
        );
    return {
      organisation: invoice.organisation?.name || "—",
      invoiceNumber: invoice.invoiceNumber,
      plan: invoice.planName,
      billingCycle: invoice.billingCycle,
      status: payment?.status || "UNKNOWN",
      invoiceDate: invoice.createdAt,
      amount: formatMoney(invoice.amount),
      paidAmount,
      outstandingAmount,
      currency: normalizeCurrency(invoice.currency),
    };
  });
  const pageArgs = paginationArgs(filters);
  const platformPage = platformRows;
  const businessPage = filters.status
    ? formattedBusinessRowsAll.slice(pageArgs.skip, pageArgs.skip + pageArgs.take)
    : (businessRowsPage || []).map((invoice) => formatBusinessInvoice(invoice, { now }));
  const platformBilledMonthly = aggregateMoneyByPeriod(
    platformRowsAll,
    (row) => row.createdAt,
    (row) => row.amount,
    (row) => row.currency,
  );
  const platformPaidMonthly = aggregateMoneyByPeriod(
    platformRowsAll.filter((row) =>
      row.payment?.organisationId === row.organisationId &&
      row.payment.status === "PAID" &&
      row.payment.paidAt &&
      (!filters.from || row.payment.paidAt >= filters.from) &&
      (!filters.to || row.payment.paidAt < filters.to) &&
      normalizeCurrency(row.payment.currency) === normalizeCurrency(row.currency),
    ),
    (row) => row.payment.paidAt,
    (row) => row.payment.amount,
    (row) => row.payment.currency,
  );
  const businessBilledMonthly = aggregateMoneyByPeriod(
    businessRowsAll.filter((row) =>
      !BUSINESS_INVOICE_EXCLUDED_STATUSES.includes(String(row.status).toUpperCase()),
    ),
    (row) => row.invoiceDate,
    (row) => row.total,
    (row) => row.currency,
  );
  const businessPaidEvents = businessRowsAll.flatMap((invoice) =>
    (invoice.allocations || [])
      .filter((allocation) =>
        allocation.organisationId === invoice.organisationId &&
        allocation.status === "POSTED" &&
        allocation.reversedAt === null &&
        allocation.receipt.status === "POSTED" &&
        (!filters.from || allocation.receipt.receiptDate >= filters.from) &&
        (!filters.to || allocation.receipt.receiptDate < filters.to) &&
        normalizeCurrency(allocation.receipt.currency) === normalizeCurrency(invoice.currency),
      )
      .map((allocation) => ({
        receiptDate: allocation.receipt.receiptDate,
        amount: allocation.amount,
        currency: invoice.currency,
      })),
  );
  const businessPaidMonthly = aggregateMoneyByPeriod(
    businessPaidEvents,
    (row) => row.receiptDate,
    (row) => row.amount,
    (row) => row.currency,
  );
  const totals = [
    ...billingSummary.platform.totalBilledByCurrency.map((item) => ({
      label: `SaaS invoices billed · ${item.currency}`,
      value: item.amount,
      currency: item.currency,
    })),
    ...billingSummary.platform.totalPaidByCurrency.map((item) => ({
      label: `SaaS invoices paid · ${item.currency}`,
      value: item.amount,
      currency: item.currency,
    })),
    ...billingSummary.business.totalBilledByCurrency.map((item) => ({
      label: `CRM invoices billed · ${item.currency}`,
      value: item.amount,
      currency: item.currency,
    })),
    ...billingSummary.business.totalPaidByCurrency.map((item) => ({
      label: `CRM invoices paid · ${item.currency}`,
      value: item.amount,
      currency: item.currency,
    })),
  ];
  const monthlyCharts = (key, title, data) =>
    [...new Set(data.map((item) => item.currency))]
      .sort()
      .map((currency) => makeChart(
        `${key}-${currency}`,
        `${title} · ${currency}`,
        "line",
        data.filter((item) => item.currency === currency)
          .map(({ period, amount }) => ({ period, amount })),
        currency,
      ));
  const charts = [
    ...monthlyCharts("platform-billed", "SaaS invoices billed", platformBilledMonthly),
    ...monthlyCharts("platform-paid", "SaaS invoices paid", platformPaidMonthly),
    ...monthlyCharts("business-billed", "CRM invoices billed", businessBilledMonthly),
    ...monthlyCharts("business-paid", "CRM allocations posted", businessPaidMonthly),
  ];
  return {
    summary: [
      { label: "SaaS invoices", value: billingSummary.platform.totalInvoices },
      { label: "SaaS invoices paid", value: billingSummary.platform.paidInvoices },
      { label: "CRM invoices", value: billingSummary.business.totalInvoices },
      { label: "CRM invoices overdue", value: billingSummary.business.overdueInvoices },
      ...totals,
    ],
    charts,
    tables: [
      makeTable(
        "platform-invoices",
        "Platform SaaS invoices",
        [
          column("organisation", "Organisation"),
          column("invoiceNumber", "Invoice"),
          column("plan", "Plan"),
          column("billingCycle", "Billing cycle"),
          column("status", "Payment status"),
          column("invoiceDate", "Issued"),
          column("amount", "Billed"),
          column("paidAmount", "Paid"),
          column("outstandingAmount", "Outstanding"),
          column("currency", "Currency"),
        ],
        platformPage,
        pagination(platformTotal, filters),
      ),
      makeTable(
        "business-invoices",
        "Business CRM invoices",
        [
          column("organisation", "Organisation"),
          column("invoiceNumber", "Invoice"),
          column("invoiceDate", "Issued"),
          column("dueDate", "Due"),
          column("status", "Recorded status"),
          column("balanceStatus", "Balance status"),
          column("total", "Billed"),
          column("paidAmount", "Paid"),
          column("outstandingAmount", "Outstanding"),
          column("currency", "Currency"),
        ],
        businessPage,
        pagination(businessTotal, filters),
      ),
    ],
  };
};

const growthReport = async (db, filters, now) => {
  const { start, end } = trendRange(filters, now);
  const organisationFilters = {
    ...filters,
    status: filters.status,
  };
  const subscriptionFilters = {
    ...filters,
    status: undefined,
  };
  const [organisations, users, subscriptions] = await Promise.all([
    queryTimeSeries(db, {
      table: "Organisation",
      dateField: "createdAt",
      from: start,
      to: end,
      filters: organisationFilters,
    }),
    queryTimeSeries(db, {
      table: "User",
      dateField: "createdAt",
      from: start,
      to: end,
      filters: { ...filters, status: filters.status === "ACTIVE" || filters.status === "INACTIVE" ? filters.status : undefined },
      statusField: "isActive",
    }),
    queryTimeSeries(db, {
      table: "Subscription",
      dateField: "createdAt",
      from: start,
      to: end,
      filters: subscriptionFilters,
      includePlan: true,
      includeBillingCycle: true,
    }),
  ]);
  const orgData = timeSeriesData(organisations);
  const userData = timeSeriesData(users);
  const subscriptionData = timeSeriesData(subscriptions);
  const periods = [...new Set([
    ...orgData.map((row) => row.period),
    ...userData.map((row) => row.period),
    ...subscriptionData.map((row) => row.period),
  ])].sort();
  const mapOf = (rows) => new Map(rows.map((row) => [row.period, row.count]));
  const orgMap = mapOf(orgData);
  const userMap = mapOf(userData);
  const subscriptionMap = mapOf(subscriptionData);
  const rows = periods.map((period) => ({
    period,
    organisations: orgMap.get(period) || 0,
    businessUsers: userMap.get(period) || 0,
    subscriptions: subscriptionMap.get(period) || 0,
  }));
  const pageRows = rows.slice(
    (filters.page - 1) * filters.pageSize,
    (filters.page - 1) * filters.pageSize + filters.pageSize,
  );
  return {
    summary: [
      { label: "Organisation registrations", value: orgData.reduce((sum, item) => sum + item.count, 0) },
      { label: "Business-user registrations", value: userData.reduce((sum, item) => sum + item.count, 0) },
      { label: "Subscription registrations", value: subscriptionData.reduce((sum, item) => sum + item.count, 0) },
    ],
    charts: [
      makeChart("growth-organisations", "Organisation registrations", "line", orgData),
      makeChart("growth-business-users", "Business-user growth", "line", userData),
      makeChart("growth-subscriptions", "Subscription growth", "line", subscriptionData),
    ],
    tables: [
      makeTable(
        "growth",
        "Monthly platform growth",
        [
          column("period", "Month"),
          column("organisations", "Organisations"),
          column("businessUsers", "Business users"),
          column("subscriptions", "Subscriptions"),
        ],
        pageRows,
        pagination(rows.length, filters),
      ),
    ],
  };
};

export const createPlatformAdminReportsController = ({
  db = prisma,
  clock = () => new Date(),
} = {}) => {
  const buildReport = async (filters) => {
    const now = clock();
    const builders = {
      organisations: organizationReport,
      "business-users": businessUserReport,
      subscriptions: subscriptionReport,
      "platform-revenue": revenueReport,
      "business-collections": businessCollectionsReport,
      billing: billingReport,
      growth: growthReport,
    };
    const result = await builders[filters.category](db, filters, now);
    if (filters.exporting) {
      const count = result.tables.reduce(
        (sum, table) => sum + table.pagination.total,
        0,
      );
      rejectLargeExport(count, filters);
    }
    return {
      category: filters.category,
      title: CATEGORY_LABELS[filters.category],
      generatedAt: now.toISOString(),
      filters: {
        dateFrom: filters.from?.toISOString().slice(0, 10) || null,
        dateTo: filters.to
          ? new Date(filters.to.getTime() - 1).toISOString().slice(0, 10)
          : null,
        organisationId: filters.organisationId || null,
        planId: filters.planId || null,
        status: filters.status || null,
        currency: filters.currency || null,
        billingCycle: filters.billingCycle || null,
      },
      ...result,
    };
  };

  const getFilterOptions = async (_req, res) => {
    try {
      const [organisations, plans, paymentCurrencies, receiptCurrencies, invoiceCurrencies] =
        await Promise.all([
          db.organisation.findMany({
            select: { id: true, name: true },
            orderBy: [{ name: "asc" }, { id: "asc" }],
          }),
          db.subscriptionPlan.findMany({
            select: { id: true, name: true, code: true },
            orderBy: [{ name: "asc" }, { id: "asc" }],
          }),
          db.billingPayment.findMany({
            distinct: ["currency"],
            select: { currency: true },
          }),
          db.receipt.findMany({
            distinct: ["currency"],
            select: { currency: true },
          }),
          db.invoice.findMany({
            distinct: ["currency"],
            select: { currency: true },
          }),
        ]);
      const currencies = [...new Set([
        ...paymentCurrencies,
        ...receiptCurrencies,
        ...invoiceCurrencies,
      ].map((row) => normalizeCurrency(row.currency)).filter(Boolean))].sort();
      return res.status(200).json({
        success: true,
        filterOptions: {
          organisations,
          plans,
          currencies,
          billingCycles: ["MONTHLY", "YEARLY"],
          statuses: {
            organisations: ["ACTIVE", "SUSPENDED"],
            "business-users": ["ACTIVE", "INACTIVE"],
            subscriptions: ["ACTIVE", "TRIAL", "EXPIRED", "CANCELLED", "PENDING", "PAST_DUE"],
            "platform-revenue": ["PAID", "CREATING", "CREATED", "PROCESSING", "FAILED"],
            "business-collections": ["POSTED"],
            billing: ["PAID", "OPEN", "OVERDUE", "PARTIALLY_PAID", "CANCELLED", "FAILED"],
          },
        },
      });
    } catch (error) {
      return sendFailure(res, error, "report filter options");
    }
  };

  const getReport = async (req, res) => {
    try {
      const filters = parseFilters(req.query || {}, clock());
      const report = await buildReport(filters);
      return res.status(200).json({ success: true, report });
    } catch (error) {
      return sendFailure(res, error, "platform report");
    }
  };

  const exportReport = async (req, res) => {
    try {
      const filters = parseFilters(req.query || {}, clock(), true);
      const report = await buildReport(filters);
      return res.status(200).json({
        success: true,
        filename: `auron-collect-${filters.category}-${report.generatedAt.slice(0, 10)}.csv`,
        csv: csvForReport(report),
        generatedAt: report.generatedAt,
        category: report.category,
      });
    } catch (error) {
      return sendFailure(res, error, "platform report export");
    }
  };

  return { getFilterOptions, getReport, exportReport };
};

const sendFailure = (res, error, operation) => {
  if (error instanceof PlatformAdminReportsError) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
    });
  }
  console.error(`${operation} failed:`, error?.code || error?.name || "UNKNOWN");
  return res.status(500).json({
    success: false,
    message: "Unable to load the requested platform report.",
  });
};

const controller = createPlatformAdminReportsController();
export const getPlatformAdminReportFilterOptions = controller.getFilterOptions;
export const getPlatformAdminReport = controller.getReport;
export const exportPlatformAdminReport = controller.exportReport;
