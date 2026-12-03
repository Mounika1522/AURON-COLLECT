import prisma from "../config/prisma.js";
import { renderSubscriptionBillingInvoicePdf } from "../services/subscription-billing-invoice-pdf.service.js";

const PAGE_SIZE_DEFAULT = 25;
const PAGE_SIZE_MAX = 100;
const PAGE_MAX = 1_000_000;
const SEARCH_MAX = 120;
const ID_MAX = 128;
const MAX_ANALYTICS_DAYS = 5 * 366;
const EXCLUDED_BUSINESS_STATUSES = ["DRAFT", "CANCELLED", "WRITTEN_OFF"];
const SAFE_PAYMENT_METHODS = new Set([
  "BANK_TRANSFER",
  "CARD",
  "CASH",
  "EMANDATE",
  "EMI",
  "NACH",
  "NETBANKING",
  "PAYLATER",
  "UPI",
  "WALLET",
]);
const PLATFORM_INVOICE_SELECT = {
  id: true,
  organisationId: true,
  paymentId: true,
  invoiceNumber: true,
  planName: true,
  billingCycle: true,
  amount: true,
  currency: true,
  periodStart: true,
  periodEnd: true,
  createdAt: true,
  organisation: { select: { id: true, name: true } },
  payment: {
    select: {
      id: true,
      organisationId: true,
      status: true,
      amount: true,
      currency: true,
      paidAt: true,
      razorpayOrderId: true,
      razorpayPaymentId: true,
      paymentMethod: true,
      subscription: { select: { id: true } },
    },
  },
};
const BUSINESS_SUMMARY_SELECT = {
  id: true,
  organisationId: true,
  dueDate: true,
  currency: true,
  total: true,
  status: true,
  allocations: {
    select: {
      amount: true,
      organisationId: true,
      status: true,
      reversedAt: true,
      receipt: {
        select: {
          currency: true,
          status: true,
          organisationId: true,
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
};
const BUSINESS_INVOICE_SELECT = {
  id: true,
  organisationId: true,
  customerId: true,
  invoiceNumber: true,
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
  customer: { select: { customerCode: true, organisationId: true } },
  allocations: {
    select: {
      id: true,
      amount: true,
      organisationId: true,
      status: true,
      reversedAt: true,
      receipt: {
        select: {
          id: true,
          receiptNumber: true,
          receiptDate: true,
          currency: true,
          paymentMethod: true,
          transactionReference: true,
          status: true,
          organisationId: true,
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
};
const PLATFORM_SORT_FIELDS = new Set([
  "createdAt",
  "invoiceNumber",
  "planName",
  "amount",
  "periodStart",
  "organisationName",
  "id",
]);
const BUSINESS_SORT_FIELDS = new Set([
  "createdAt",
  "invoiceDate",
  "dueDate",
  "invoiceNumber",
  "total",
  "status",
  "organisationName",
  "id",
]);

export class PlatformBillingError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "PlatformBillingError";
    this.status = status;
  }
}

const hasControlCharacters = (value) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

const parsePositiveInteger = (value, field, fallback, maximum) => {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new PlatformBillingError(`${field} must be a positive integer.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new PlatformBillingError(`${field} is outside the supported range.`);
  }
  return parsed;
};

const parseDate = (value, field, endExclusive = false) => {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new PlatformBillingError(`${field} must use YYYY-MM-DD format.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new PlatformBillingError(`${field} is not a valid date.`);
  }
  if (endExclusive) date.setUTCDate(date.getUTCDate() + 1);
  return date;
};

const parseRange = (query, { prefix = "", now, defaultDays = null } = {}) => {
  const fromKey = prefix ? `${prefix}DateFrom` : "dateFrom";
  const toKey = prefix ? `${prefix}DateTo` : "dateTo";
  const defaultTo = defaultDays
    ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
    : undefined;
  const to = parseDate(query[toKey], toKey, true) || defaultTo;
  const from = parseDate(query[fromKey], fromKey) ||
    (defaultDays && to ? new Date(to.getTime() - defaultDays * 86_400_000) : undefined);
  if (from && to && from >= to) {
    throw new PlatformBillingError(`${fromKey} must be earlier than ${toKey}.`);
  }
  if (
    defaultDays &&
    from &&
    to &&
    to.getTime() - from.getTime() > MAX_ANALYTICS_DAYS * 86_400_000
  ) {
    throw new PlatformBillingError("The analytics date range is too large.");
  }
  return { from, to };
};

const parseText = (value, field, maximum = ID_MAX) => {
  if (value === undefined || value === "") return "";
  if (
    typeof value !== "string" ||
    value.length > maximum ||
    hasControlCharacters(value)
  ) {
    throw new PlatformBillingError(`${field} is invalid.`);
  }
  return value.trim();
};

const parseCurrency = (value) => {
  if (value === undefined || value === "") return "";
  if (typeof value !== "string" || !/^[A-Za-z]{3}$/.test(value)) {
    throw new PlatformBillingError("currency must be a three-letter code.");
  }
  return value.toUpperCase();
};

const parseStatus = (value) => {
  if (value === undefined || value === "") return "";
  if (typeof value !== "string" || !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(value)) {
    throw new PlatformBillingError("status is invalid.");
  }
  return value.toUpperCase();
};

const parseSort = (query, fields) => {
  const sortBy = query.sortBy || "createdAt";
  if (typeof sortBy !== "string" || !fields.has(sortBy)) {
    throw new PlatformBillingError("sortBy is not supported.");
  }
  const sortDirection = query.sortDirection || "desc";
  if (!["asc", "desc"].includes(sortDirection)) {
    throw new PlatformBillingError("sortDirection must be asc or desc.");
  }
  return { sortBy, sortDirection };
};

const parseListQuery = (query, now, sortFields) => {
  const page = parsePositiveInteger(query.page, "page", 1, PAGE_MAX);
  const pageSize = parsePositiveInteger(
    query.pageSize,
    "pageSize",
    PAGE_SIZE_DEFAULT,
    PAGE_SIZE_MAX,
  );
  const search = parseText(query.search, "search", SEARCH_MAX);
  const organisationId = parseText(query.organisationId, "organisationId");
  const planName = parseText(query.planName, "planName");
  const status = parseStatus(query.status);
  const currency = parseCurrency(query.currency);
  const dateRange = parseRange(query, { now });
  const dueDateRange = parseRange(query, { prefix: "due", now });
  const sorting = parseSort(query, sortFields);
  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    search,
    organisationId,
    planName,
    status,
    currency,
    ...dateRange,
    dueFrom: dueDateRange.from,
    dueTo: dueDateRange.to,
    ...sorting,
  };
};

const dateWhere = (field, from, to) => {
  if (!from && !to) return undefined;
  return {
    [field]: {
      ...(from ? { gte: from } : {}),
      ...(to ? { lt: to } : {}),
    },
  };
};

const moneyString = (value) => {
  if (value === null || value === undefined) return "0.00";
  if (typeof value?.toFixed === "function") return value.toFixed(2);
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(2) : "0.00";
};

const toCents = (value) => {
  const normalized = moneyString(value);
  const match = /^(-?)(\d+)\.(\d{2})$/.exec(normalized);
  if (!match) return 0n;
  const cents = BigInt(match[2]) * 100n + BigInt(match[3]);
  return match[1] ? -cents : cents;
};

const fromCents = (value) => {
  const sign = value < 0n ? "-" : "";
  const absolute = value < 0n ? -value : value;
  return `${sign}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
};

const addAmount = (totals, currency, value) => {
  const key = String(currency || "").toUpperCase();
  if (!key) return;
  totals.set(key, (totals.get(key) || 0n) + toCents(value));
};

const formatTotals = (totals) =>
  [...totals.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, cents]) => ({ currency, amount: fromCents(cents) }));

const safeCode = (value) =>
  typeof value === "string" && /^[A-Z0-9_.-]{1,80}$/i.test(value)
    ? value.toUpperCase()
    : "UNKNOWN";

const safePaymentMethod = (value) => {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return SAFE_PAYMENT_METHODS.has(normalized) ? normalized : null;
};

const maskReference = (value) => {
  if (typeof value !== "string") return null;
  const normalized = Array.from(value)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join("")
    .trim();
  return normalized ? `****${normalized.slice(-4)}` : null;
};

const matchesOrganisation = (row, organisationId) =>
  row.organisationId === organisationId &&
  row.receipt?.organisationId === organisationId;

export const businessBalance = (invoice, now = new Date()) => {
  let paidCents = 0n;
  let creditCents = 0n;
  for (const allocation of invoice.allocations || []) {
    if (
      matchesOrganisation(allocation, invoice.organisationId) &&
      allocation.status === "POSTED" &&
      allocation.reversedAt === null &&
      allocation.receipt.status === "POSTED" &&
      String(allocation.receipt.currency || "").toUpperCase() ===
        String(invoice.currency || "").toUpperCase()
    ) {
      paidCents += toCents(allocation.amount);
    }
  }
  for (const adjustment of invoice.creditAdjustments || []) {
    if (
      adjustment.organisationId === invoice.organisationId &&
      adjustment.status === "APPROVED"
    ) {
      creditCents += toCents(adjustment.amount);
    }
  }
  const totalCents = toCents(invoice.total);
  const outstandingCents =
    totalCents - paidCents - creditCents > 0n
      ? totalCents - paidCents - creditCents
      : 0n;
  const recordedStatus = safeCode(invoice.status);
  const today = startOfDay(now);
  let balanceStatus = "OPEN";
  if (EXCLUDED_BUSINESS_STATUSES.includes(recordedStatus)) {
    balanceStatus = recordedStatus;
  } else if (outstandingCents === 0n) {
    balanceStatus = "PAID";
  } else if (paidCents > 0n) {
    balanceStatus = "PARTIALLY_PAID";
  } else if (new Date(invoice.dueDate) < today) {
    balanceStatus = "OVERDUE";
  }
  return {
    paidCents,
    creditCents,
    totalCents,
    outstandingCents,
    recordedStatus,
    balanceStatus,
  };
};

const formatAllocation = (invoice, allocation) => ({
  id: allocation.id,
  paymentReference: allocation.receipt.receiptNumber,
  paymentDate: allocation.receipt.receiptDate,
  paymentMethod: safePaymentMethod(allocation.receipt.paymentMethod),
  amount: moneyString(allocation.amount),
  currency: String(invoice.currency || "").toUpperCase(),
  paymentStatus: safeCode(allocation.receipt.status),
  allocationStatus: safeCode(allocation.status),
  gatewayReference: maskReference(allocation.receipt.transactionReference),
});

export const formatBusinessInvoice = (invoice, { details = false, now = new Date() } = {}) => {
  const balance = businessBalance(invoice, now);
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    organisation: invoice.organisation
      ? { id: invoice.organisation.id, name: invoice.organisation.name }
      : null,
    customerReference:
      invoice.customer?.organisationId === invoice.organisationId
        ? invoice.customer.customerCode || null
        : null,
    invoiceDate: invoice.invoiceDate,
    dueDate: invoice.dueDate,
    currency: String(invoice.currency || "").toUpperCase(),
    subtotal: moneyString(invoice.subtotal),
    tax: moneyString(invoice.tax),
    discount: moneyString(invoice.discount),
    total: moneyString(invoice.total),
    paidAmount: fromCents(balance.paidCents),
    approvedCredits: fromCents(balance.creditCents),
    outstandingAmount: fromCents(balance.outstandingCents),
    status: balance.recordedStatus,
    balanceStatus: balance.balanceStatus,
    lineItemsAvailable: false,
    ...(details
      ? {
          paymentHistory: (invoice.allocations || [])
            .filter(
              (allocation) =>
                matchesOrganisation(allocation, invoice.organisationId) &&
                allocation.receipt.currency &&
                String(allocation.receipt.currency).toUpperCase() ===
                  String(invoice.currency || "").toUpperCase(),
            )
            .sort(
              (left, right) =>
                new Date(right.receipt.receiptDate) -
                new Date(left.receipt.receiptDate),
            )
            .map((allocation) => formatAllocation(invoice, allocation)),
        }
      : {}),
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
  };
};

const platformWhere = (query) => {
  const where = {
    ...(query.organisationId ? { organisationId: query.organisationId } : {}),
    ...(query.planName
      ? { planName: { contains: query.planName, mode: "insensitive" } }
      : {}),
    ...(query.currency ? { currency: query.currency } : {}),
    ...(query.status
      ? { payment: { is: { status: query.status } } }
      : {}),
    ...dateWhere("createdAt", query.from, query.to),
  };
  if (query.search) {
    where.OR = [
      { invoiceNumber: { contains: query.search, mode: "insensitive" } },
      { organisation: { name: { contains: query.search, mode: "insensitive" } } },
    ];
  }
  return where;
};

const businessWhere = (query) => {
  const where = {
    ...(query.organisationId ? { organisationId: query.organisationId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.currency ? { currency: query.currency } : {}),
    ...dateWhere("invoiceDate", query.from, query.to),
    ...dateWhere("dueDate", query.dueFrom, query.dueTo),
  };
  if (query.search) {
    where.OR = [
      { invoiceNumber: { contains: query.search, mode: "insensitive" } },
      { organisation: { name: { contains: query.search, mode: "insensitive" } } },
      { customer: { customerCode: { contains: query.search, mode: "insensitive" } } },
    ];
  }
  return where;
};

const orderBy = (sortBy, sortDirection, fields) => [
  fields[sortBy](sortDirection),
  { id: "asc" },
];

const PLATFORM_ORDER_FIELDS = {
  createdAt: (direction) => ({ createdAt: direction }),
  invoiceNumber: (direction) => ({ invoiceNumber: direction }),
  planName: (direction) => ({ planName: direction }),
  amount: (direction) => ({ amount: direction }),
  periodStart: (direction) => ({ periodStart: direction }),
  organisationName: (direction) => ({ organisation: { name: direction } }),
  id: (direction) => ({ id: direction }),
};
const BUSINESS_ORDER_FIELDS = {
  createdAt: (direction) => ({ createdAt: direction }),
  invoiceDate: (direction) => ({ invoiceDate: direction }),
  dueDate: (direction) => ({ dueDate: direction }),
  invoiceNumber: (direction) => ({ invoiceNumber: direction }),
  total: (direction) => ({ total: direction }),
  status: (direction) => ({ status: direction }),
  organisationName: (direction) => ({ organisation: { name: direction } }),
  id: (direction) => ({ id: direction }),
};

const sendError = (res, error, operation) => {
  if (error instanceof PlatformBillingError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  console.error(`${operation} failed:`, error?.code || error?.name || "UNKNOWN");
  return res.status(500).json({
    success: false,
    message: `Unable to load ${operation}.`,
  });
};

const validBusinessAllocation = (invoice, allocation) =>
  matchesOrganisation(allocation, invoice.organisationId) &&
  allocation.receipt.status === "POSTED" &&
  allocation.status === "POSTED" &&
  !allocation.reversedAt &&
  String(allocation.receipt.currency || "").toUpperCase() ===
    String(invoice.currency || "").toUpperCase();

const startOfDay = (date) => {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  return value;
};

export const summaryForInvoices = (businessInvoices, platformInvoices, now) => {
  const platformBilled = new Map();
  const platformPaid = new Map();
  const platformOutstanding = new Map();
  let platformPaidInvoices = 0;
  let platformCurrencyMismatch = false;
  for (const invoice of platformInvoices) {
    const currency = String(invoice.currency || "").toUpperCase();
    addAmount(platformBilled, currency, invoice.amount);
    const payment =
      invoice.payment?.organisationId === invoice.organisationId
        ? invoice.payment
        : null;
    const isPaid = payment?.status === "PAID" && payment.paidAt;
    if (isPaid) {
      platformPaidInvoices += 1;
      addAmount(platformPaid, payment.currency, payment.amount);
    }
    if (payment && String(payment.currency).toUpperCase() !== currency) {
      platformCurrencyMismatch = true;
      continue;
    }
    const paidCents = isPaid ? toCents(payment.amount) : 0n;
    const dueCents = toCents(invoice.amount) - paidCents;
    addAmount(platformOutstanding, currency, dueCents > 0n ? fromCents(dueCents) : "0.00");
  }

  const businessBilled = new Map();
  const businessPaid = new Map();
  const businessOutstanding = new Map();
  const businessCounts = new Map();
  let issuedBusinessInvoices = 0;
  for (const invoice of businessInvoices) {
    const balance = businessBalance(invoice, now);
    businessCounts.set(
      balance.balanceStatus,
      (businessCounts.get(balance.balanceStatus) || 0) + 1,
    );
    if (EXCLUDED_BUSINESS_STATUSES.includes(balance.recordedStatus)) continue;
    issuedBusinessInvoices += 1;
    addAmount(businessBilled, invoice.currency, fromCents(balance.totalCents));
    addAmount(businessPaid, invoice.currency, fromCents(balance.paidCents));
    addAmount(businessOutstanding, invoice.currency, fromCents(balance.outstandingCents));
  }

  return {
    platform: {
      totalInvoices: platformInvoices.length,
      paidInvoices: platformPaidInvoices,
      pendingInvoices: null,
      overdueInvoices: null,
      partiallyPaidInvoices: null,
      cancelledInvoices: null,
      unsupportedStatuses: ["pending", "overdue", "partiallyPaid", "cancelled"],
      totalBilledByCurrency: formatTotals(platformBilled),
      totalPaidByCurrency: formatTotals(platformPaid),
      outstandingByCurrency: platformCurrencyMismatch
        ? null
        : formatTotals(platformOutstanding),
      outstandingAvailable: !platformCurrencyMismatch,
    },
    business: {
      totalInvoices: businessInvoices.length,
      issuedInvoices: issuedBusinessInvoices,
      paidInvoices: businessCounts.get("PAID") || 0,
      pendingInvoices: businessCounts.get("OPEN") || 0,
      overdueInvoices: businessCounts.get("OVERDUE") || 0,
      partiallyPaidInvoices: businessCounts.get("PARTIALLY_PAID") || 0,
      cancelledInvoices: businessCounts.get("CANCELLED") || 0,
      recordedStatusCounts: Object.fromEntries(businessCounts),
      totalBilledByCurrency: formatTotals(businessBilled),
      totalPaidByCurrency: formatTotals(businessPaid),
      outstandingByCurrency: formatTotals(businessOutstanding),
    },
  };
};

const periodKey = (dateValue, granularity) => {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  const day = date.toISOString().slice(0, 10);
  if (granularity === "daily") return day;
  if (granularity === "monthly") return day.slice(0, 7);
  return day.slice(0, 4);
};

const aggregateEvents = (rows, amountField, dateField, granularity) => {
  const groups = new Map();
  for (const row of rows) {
    const period = periodKey(row[dateField], granularity);
    const currency = String(row.currency || "").toUpperCase();
    if (!period || !currency) continue;
    const key = `${period}\u0000${currency}`;
    const current = groups.get(key) || {
      period,
      currency,
      cents: 0n,
      count: 0,
    };
    current.cents += toCents(row[amountField]);
    current.count += 1;
    groups.set(key, current);
  }
  return [...groups.values()]
    .sort((left, right) =>
      left.period.localeCompare(right.period) ||
      left.currency.localeCompare(right.currency),
    )
    .map(({ period, currency, cents, count }) => ({
      period,
      currency,
      amount: fromCents(cents),
      count,
    }));
};

export const createPlatformAdminBillingController = ({
  db = prisma,
  clock = () => new Date(),
  renderPdf = renderSubscriptionBillingInvoicePdf,
} = {}) => {
  const listPlatformInvoices = async (req, res) => {
    try {
      const query = parseListQuery(
        req.query || {},
        clock(),
        PLATFORM_SORT_FIELDS,
      );
      if (query.dueFrom || query.dueTo || query.status === "OVERDUE") {
        throw new PlatformBillingError(
          "Due-date and overdue filters are unavailable for platform invoices.",
        );
      }
      const where = platformWhere(query);
      const [invoices, total] = await Promise.all([
        db.billingInvoice.findMany({
          where,
          select: PLATFORM_INVOICE_SELECT,
          orderBy: orderBy(query.sortBy, query.sortDirection, PLATFORM_ORDER_FIELDS),
          skip: query.skip,
          take: query.pageSize,
        }),
        db.billingInvoice.count({ where }),
      ]);
      return res.status(200).json({
        success: true,
        invoices: invoices.map(formatPlatformInvoice),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.ceil(total / query.pageSize),
        },
      });
    } catch (error) {
      return sendError(res, error, "platform billing invoices");
    }
  };

  const getPlatformInvoice = async (req, res) => {
    try {
      const invoiceId = parseText(req.params?.invoiceId, "invoiceId");
      if (!invoiceId) throw new PlatformBillingError("invoiceId is required.");
      const invoice = await db.billingInvoice.findUnique({
        where: { id: invoiceId },
        select: PLATFORM_INVOICE_SELECT,
      });
      if (!invoice) {
        return res.status(404).json({
          success: false,
          message: "Platform invoice was not found.",
        });
      }
      const [businessAudit, platformAudit] = await Promise.all([
        db.auditLog.findMany({
          where: {
            organisationId: invoice.organisationId,
            entityId: { in: [invoice.id, invoice.paymentId] },
            entityType: { in: ["BILLING_INVOICE", "BillingInvoice", "BILLING_PAYMENT", "BillingPayment"] },
          },
          select: { action: true, entityType: true, createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          take: 100,
        }),
        db.platformAuditLog.findMany({
          where: {
            entityId: { in: [invoice.id, invoice.paymentId] },
            entityType: { in: ["BILLING_INVOICE", "BillingInvoice", "BILLING_PAYMENT", "BillingPayment"] },
          },
          select: { action: true, entityType: true, createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          take: 100,
        }),
      ]);
      return res.status(200).json({
        success: true,
        invoice: formatPlatformInvoice(invoice, { details: true }),
        auditHistory: [...businessAudit, ...platformAudit]
          .map(formatAuditEvent)
          .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt)),
      });
    } catch (error) {
      return sendError(res, error, "platform invoice details");
    }
  };

  const downloadPlatformInvoicePdf = async (req, res) => {
    try {
      const invoiceId = parseText(req.params?.invoiceId, "invoiceId");
      if (!invoiceId) throw new PlatformBillingError("invoiceId is required.");
      const invoice = await db.billingInvoice.findUnique({
        where: { id: invoiceId },
        select: {
          id: true,
          invoiceNumber: true,
          planName: true,
          billingCycle: true,
          amount: true,
          currency: true,
          periodStart: true,
          periodEnd: true,
          createdAt: true,
          organisationId: true,
          organisation: {
            select: {
              id: true,
              name: true,
              settings: {
                select: {
                  legalName: true,
                  registeredAddress: true,
                  businessAddress: true,
                },
              },
            },
          },
          payment: {
            select: {
              organisationId: true,
              status: true,
              paidAt: true,
              razorpayPaymentId: true,
            },
          },
        },
      });
      if (!invoice) {
        return res.status(404).json({
          success: false,
          message: "Platform invoice was not found.",
        });
      }
      if (invoice.organisation?.id !== invoice.organisationId) {
        return res.status(404).json({
          success: false,
          message: "Platform invoice was not found.",
        });
      }
      const pdf = await renderPdf(invoice);
      const filename = String(invoice.invoiceNumber).replace(/[^a-zA-Z0-9._-]/g, "_");
      const preview = req.query?.preview === "1";
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `${preview ? "inline" : "attachment"}; filename="${filename}.pdf"`,
      );
      res.setHeader("Cache-Control", "private, no-store");
      return res.status(200).send(pdf);
    } catch (error) {
      return sendError(res, error, "platform invoice PDF");
    }
  };

  const listBusinessInvoices = async (req, res) => {
    try {
      const query = parseListQuery(
        req.query || {},
        clock(),
        BUSINESS_SORT_FIELDS,
      );
      if (query.planName) {
        throw new PlatformBillingError("Plan filters are not available for business invoices.");
      }
      const where = businessWhere(query);
      const [invoices, total] = await Promise.all([
        db.invoice.findMany({
          where,
          select: BUSINESS_INVOICE_SELECT,
          orderBy: orderBy(query.sortBy, query.sortDirection, BUSINESS_ORDER_FIELDS),
          skip: query.skip,
          take: query.pageSize,
        }),
        db.invoice.count({ where }),
      ]);
      return res.status(200).json({
        success: true,
        invoices: invoices.map((invoice) =>
          formatBusinessInvoice(invoice, { now: clock() }),
        ),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.ceil(total / query.pageSize),
        },
      });
    } catch (error) {
      return sendError(res, error, "business invoices");
    }
  };

  const getBusinessInvoice = async (req, res) => {
    try {
      const invoiceId = parseText(req.params?.invoiceId, "invoiceId");
      if (!invoiceId) throw new PlatformBillingError("invoiceId is required.");
      const invoice = await db.invoice.findUnique({
        where: { id: invoiceId },
        select: BUSINESS_INVOICE_SELECT,
      });
      if (!invoice) {
        return res.status(404).json({
          success: false,
          message: "Business invoice was not found.",
        });
      }
      const auditEvents = await db.auditLog.findMany({
        where: {
          organisationId: invoice.organisationId,
          entityId: invoice.id,
          entityType: { in: ["INVOICE", "Invoice"] },
        },
        select: { action: true, entityType: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: 100,
      });
      return res.status(200).json({
        success: true,
        invoice: formatBusinessInvoice(invoice, { details: true, now: clock() }),
        auditHistory: auditEvents.map(formatAuditEvent),
      });
    } catch (error) {
      return sendError(res, error, "business invoice details");
    }
  };

  const getBillingSummary = async (_req, res) => {
    try {
      const [platformInvoices, businessInvoices] = await Promise.all([
        db.billingInvoice.findMany({
          select: {
            organisationId: true,
            amount: true,
            currency: true,
            payment: {
              select: {
                organisationId: true,
                amount: true,
                currency: true,
                status: true,
                paidAt: true,
              },
            },
          },
        }),
        db.invoice.findMany({ select: BUSINESS_SUMMARY_SELECT }),
      ]);
      return res.status(200).json({
        success: true,
        summary: summaryForInvoices(businessInvoices, platformInvoices, clock()),
      });
    } catch (error) {
      return sendError(res, error, "billing summary");
    }
  };

  const getBillingFilterOptions = async (_req, res) => {
    try {
      const [organisations, platformPlans, platformStatuses, businessStatuses, platformCurrencies, businessCurrencies] =
        await Promise.all([
          db.organisation.findMany({
            select: { id: true, name: true },
            orderBy: [{ name: "asc" }, { id: "asc" }],
          }),
          db.billingInvoice.findMany({
            select: { planName: true },
            distinct: ["planName"],
            orderBy: { planName: "asc" },
          }),
          db.billingPayment.findMany({
            where: { invoice: { isNot: null } },
            select: { status: true },
            distinct: ["status"],
            orderBy: { status: "asc" },
          }),
          db.invoice.findMany({
            select: { status: true },
            distinct: ["status"],
            orderBy: { status: "asc" },
          }),
          db.billingInvoice.findMany({
            select: { currency: true },
            distinct: ["currency"],
            orderBy: { currency: "asc" },
          }),
          db.invoice.findMany({
            select: { currency: true },
            distinct: ["currency"],
            orderBy: { currency: "asc" },
          }),
        ]);
      return res.status(200).json({
        success: true,
        filterOptions: {
          organisations,
          platformPlans: [...new Set(platformPlans.map((row) => row.planName))].filter(Boolean),
          platformPaymentStatuses: [...new Set(platformStatuses.map((row) => safeCode(row.status)))],
          businessInvoiceStatuses: [...new Set(businessStatuses.map((row) => safeCode(row.status)))],
          currencies: [...new Set([
            ...platformCurrencies.map((row) => String(row.currency || "").toUpperCase()),
            ...businessCurrencies.map((row) => String(row.currency || "").toUpperCase()),
          ])].filter(Boolean).sort(),
        },
      });
    } catch (error) {
      return sendError(res, error, "billing filter options");
    }
  };

  const getBillingAnalytics = async (req, res) => {
    try {
      const { from, to } = parseRange(req.query || {}, {
        now: clock(),
        defaultDays: 365,
      });
      const [platformInvoices, platformPayments, businessInvoices, allocations] =
        await Promise.all([
          db.billingInvoice.findMany({
            where: dateWhere("createdAt", from, to),
            select: { amount: true, currency: true, createdAt: true, organisationId: true },
          }),
          db.billingPayment.findMany({
            where: {
              invoice: { isNot: null },
              status: "PAID",
              paidAt: { not: null, ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) },
            },
            select: {
              amount: true,
              currency: true,
              paidAt: true,
              organisationId: true,
              invoice: { select: { organisationId: true } },
            },
          }),
          db.invoice.findMany({
            where: {
              status: { notIn: EXCLUDED_BUSINESS_STATUSES },
              ...dateWhere("invoiceDate", from, to),
            },
            select: { total: true, currency: true, invoiceDate: true },
          }),
          db.receiptAllocation.findMany({
            where: {
              status: "POSTED",
              reversedAt: null,
              invoice: { status: { notIn: EXCLUDED_BUSINESS_STATUSES } },
              receipt: {
                status: "POSTED",
                ...dateWhere("receiptDate", from, to),
              },
            },
            select: {
              amount: true,
              organisationId: true,
              invoice: {
                select: { organisationId: true, currency: true },
              },
              receipt: {
                select: {
                  organisationId: true,
                  currency: true,
                  receiptDate: true,
                  status: true,
                },
              },
            },
          }),
        ]);
      const businessPayments = allocations
        .filter((allocation) => validBusinessAllocation(allocation.invoice, allocation))
        .map((allocation) => ({
          amount: allocation.amount,
          currency: allocation.invoice.currency,
          receiptDate: allocation.receipt.receiptDate,
        }));
      const analyticsFor = (rows, amountField, dateField) => ({
        daily: aggregateEvents(rows, amountField, dateField, "daily"),
        monthly: aggregateEvents(rows, amountField, dateField, "monthly"),
        annual: aggregateEvents(rows, amountField, dateField, "annual"),
      });
      return res.status(200).json({
        success: true,
        dateRange: {
          from: from?.toISOString() || null,
          to: to?.toISOString() || null,
        },
        analytics: {
          platform: {
            billed: analyticsFor(platformInvoices, "amount", "createdAt"),
              paid: analyticsFor(
                platformPayments.filter(
                  (payment) => payment.organisationId === payment.invoice?.organisationId,
                ),
                "amount",
                "paidAt",
              ),
          },
          business: {
            billed: analyticsFor(businessInvoices, "total", "invoiceDate"),
            paid: analyticsFor(businessPayments, "amount", "receiptDate"),
          },
        },
      });
    } catch (error) {
      return sendError(res, error, "billing analytics");
    }
  };

  return {
    listPlatformInvoices,
    getPlatformInvoice,
    downloadPlatformInvoicePdf,
    listBusinessInvoices,
    getBusinessInvoice,
    getBillingSummary,
    getBillingFilterOptions,
    getBillingAnalytics,
  };
};

export const {
  listPlatformInvoices,
  getPlatformInvoice,
  downloadPlatformInvoicePdf,
  listBusinessInvoices,
  getBusinessInvoice,
  getBillingSummary,
  getBillingFilterOptions,
  getBillingAnalytics,
} = createPlatformAdminBillingController();

function formatPlatformInvoice(invoice, { details = false } = {}) {
  const payment =
    invoice.payment?.organisationId === invoice.organisationId
      ? invoice.payment
      : null;
  const isCaptured = payment?.status === "PAID" && Boolean(payment.paidAt);
  const paidCents =
    isCaptured &&
    String(payment.currency || "").toUpperCase() ===
      String(invoice.currency || "").toUpperCase()
      ? toCents(payment.amount)
      : 0n;
  const totalCents = toCents(invoice.amount);
  const outstandingCents =
    totalCents - paidCents > 0n ? totalCents - paidCents : 0n;
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    organisation:
      invoice.organisation?.id === invoice.organisationId
      ? { id: invoice.organisation.id, name: invoice.organisation.name }
      : null,
    planName: invoice.planName,
    billingCycle: safeCode(invoice.billingCycle),
    billingPeriod: { start: invoice.periodStart, end: invoice.periodEnd },
    invoiceDate: invoice.createdAt,
    dueDate: null,
    amount: moneyString(invoice.amount),
    currency: String(invoice.currency || "").toUpperCase(),
    taxAmount: null,
    taxAvailable: false,
    status: safeCode(payment?.status),
    paymentReference: payment?.razorpayPaymentId || null,
    gatewayOrderReference: payment?.razorpayOrderId || null,
    paymentMethod: safePaymentMethod(payment?.paymentMethod),
    paidAt: payment?.paidAt || null,
    paymentAmount: moneyString(payment?.amount),
    paidAmount: fromCents(paidCents),
    paymentCurrency: String(payment?.currency || "").toUpperCase(),
    outstandingAmount: fromCents(outstandingCents),
    subscriptionId: payment?.subscription?.id || null,
    ...(details
      ? {
          subtotal: null,
          lineItems: null,
          lineItemsAvailable: false,
          billedRecipient:
            invoice.organisation?.id === invoice.organisationId
              ? invoice.organisation.name
              : null,
          paymentHistory: payment
            ? [{
                paymentId: payment.id,
                paymentReference: payment.razorpayPaymentId || payment.razorpayOrderId || payment.id,
                paymentDate: payment.paidAt,
                paymentMethod: safePaymentMethod(payment.paymentMethod),
                amount: isCaptured ? moneyString(payment.amount) : "0.00",
                currency: String(payment.currency || "").toUpperCase(),
                status: safeCode(payment.status),
              }]
            : [],
        }
      : {}),
    createdAt: invoice.createdAt,
  };
}

function formatAuditEvent(event) {
  return {
    action: safeCode(event.action),
    entityType: safeCode(event.entityType),
    createdAt: event.createdAt,
  };
}
