import prisma from "../config/prisma.js";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
const MAX_PAGE = 1_000_000;
const MAX_SEARCH_LENGTH = 120;
const MAX_ID_LENGTH = 128;
const MAX_ANALYTICS_DAYS = 5 * 366;
const PENDING_PAYMENT_STATUSES = ["CREATING", "CREATED", "PROCESSING"];
const PAYMENT_SORT_FIELDS = new Set([
  "createdAt",
  "paidAt",
  "amount",
  "status",
  "organisationName",
  "planName",
  "id",
]);
const RECEIPT_SORT_FIELDS = new Set([
  "receiptDate",
  "createdAt",
  "amount",
  "status",
  "organisationName",
  "receiptNumber",
]);
const SAFE_PAYMENT_METHODS = new Set([
  "BANK_TRANSFER",
  "CARD",
  "EMANDATE",
  "EMI",
  "NACH",
  "NETBANKING",
  "PAYLATER",
  "UPI",
  "WALLET",
]);
const PAYMENT_SELECT = {
  id: true,
  organisationId: true,
  planId: true,
  subscriptionId: true,
  billingCycle: true,
  amount: true,
  currency: true,
  status: true,
  razorpayOrderId: true,
  razorpayPaymentId: true,
  paymentMethod: true,
  errorCode: true,
  effectiveAt: true,
  periodEndsAt: true,
  paidAt: true,
  createdAt: true,
  updatedAt: true,
  organisation: { select: { id: true, name: true } },
  plan: { select: { id: true, code: true, name: true } },
  subscription: {
    select: { id: true, status: true, startsAt: true, endsAt: true },
  },
  invoice: { select: { invoiceNumber: true } },
};
const RECEIPT_SELECT = {
  id: true,
  receiptNumber: true,
  receiptDate: true,
  amount: true,
  currency: true,
  paymentMethod: true,
  transactionReference: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  organisation: { select: { id: true, name: true } },
  customer: { select: { customerCode: true } },
  allocations: {
    select: {
      organisationId: true,
      amount: true,
      status: true,
      reversedAt: true,
      invoice: {
        select: { invoiceNumber: true, organisationId: true },
      },
    },
  },
};

const hasControlCharacters = (value) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

export class PlatformFinanceError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "PlatformFinanceError";
    this.status = status;
  }
}

const parsePositiveInteger = (value, field, fallback, maximum) => {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new PlatformFinanceError(`${field} must be a positive integer.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new PlatformFinanceError(`${field} is outside the supported range.`);
  }
  return parsed;
};

const parseDate = (value, field, inclusiveEnd = false) => {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new PlatformFinanceError(`${field} must use YYYY-MM-DD format.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new PlatformFinanceError(`${field} is not a valid date.`);
  }
  if (inclusiveEnd) date.setUTCDate(date.getUTCDate() + 1);
  return date;
};

const parseSearch = (value) => {
  if (value === undefined || value === "") return "";
  if (
    typeof value !== "string" ||
    value.length > MAX_SEARCH_LENGTH ||
    hasControlCharacters(value)
  ) {
    throw new PlatformFinanceError("search is invalid.");
  }
  return value.trim();
};

const parseOptionalId = (value, field) => {
  if (value === undefined || value === "") return undefined;
  if (
    typeof value !== "string" ||
    value.length > MAX_ID_LENGTH ||
    hasControlCharacters(value)
  ) {
    throw new PlatformFinanceError(`${field} is invalid.`);
  }
  return value;
};

const parseCurrency = (value) => {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^[A-Za-z]{3}$/.test(value)) {
    throw new PlatformFinanceError("currency must be a three-letter code.");
  }
  return value.toUpperCase();
};

const parseStatus = (value, field = "status") => {
  if (value === undefined || value === "") return undefined;
  if (
    typeof value !== "string" ||
    !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(value)
  ) {
    throw new PlatformFinanceError(`${field} is invalid.`);
  }
  return value.toUpperCase();
};

const parseRange = (query, now, defaultDays = null) => {
  const endOfToday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
  const to =
    parseDate(query.dateTo, "dateTo", true) ||
    (defaultDays ? endOfToday : undefined);
  const from =
    parseDate(query.dateFrom, "dateFrom") ||
    (defaultDays && to
      ? new Date(to.getTime() - defaultDays * 86_400_000)
      : undefined);
  if (from && to && from >= to) {
    throw new PlatformFinanceError("dateFrom must be earlier than dateTo.");
  }
  if (
    defaultDays &&
    from &&
    to &&
    to.getTime() - from.getTime() > MAX_ANALYTICS_DAYS * 86_400_000
  ) {
    throw new PlatformFinanceError("The analytics date range is too large.");
  }
  return { from, to };
};

const parseListQuery = (query, now, sortFields) => {
  const page = parsePositiveInteger(query.page, "page", 1, MAX_PAGE);
  const pageSize = parsePositiveInteger(
    query.pageSize,
    "pageSize",
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
  );
  const sortBy =
    typeof query.sortBy === "string" && sortFields.has(query.sortBy)
      ? query.sortBy
      : "createdAt";
  if (query.sortBy !== undefined && sortBy !== query.sortBy) {
    throw new PlatformFinanceError("sortBy is not supported.");
  }
  const sortDirection = query.sortDirection || "desc";
  if (!["asc", "desc"].includes(sortDirection)) {
    throw new PlatformFinanceError("sortDirection must be asc or desc.");
  }
  const { from, to } = parseRange(query, now);
  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    search: parseSearch(query.search),
    organisationId: parseOptionalId(query.organisationId, "organisationId"),
    planId: parseOptionalId(query.planId, "planId"),
    status: parseStatus(query.status),
    currency: parseCurrency(query.currency),
    gateway: parseStatus(query.gateway, "gateway"),
    dateField: query.dateField || "createdAt",
    from,
    to,
    sortBy,
    sortDirection,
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

const countOf = (value) => Number(value || 0);

const safePaymentMethod = (value) => {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return SAFE_PAYMENT_METHODS.has(normalized) ? normalized : null;
};

const safeCode = (value) =>
  typeof value === "string" && /^[A-Z0-9_]{1,60}$/i.test(value)
    ? value.toUpperCase()
    : null;

const safeEventType = (value) =>
  typeof value === "string" && /^[A-Z0-9_.-]{1,80}$/i.test(value)
    ? value.toUpperCase()
    : null;

const maskReference = (value) => {
  if (typeof value !== "string") return null;
  const normalized = Array.from(value)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join("")
    .trim();
  if (!normalized) return null;
  return `****${normalized.slice(-4)}`;
};

const formatPayment = (payment) => ({
  id: payment.id,
  organisation: payment.organisation
    ? { id: payment.organisation.id, name: payment.organisation.name }
    : null,
  plan: payment.plan
    ? { id: payment.plan.id, code: payment.plan.code, name: payment.plan.name }
    : null,
  subscription: payment.subscription
    ? {
        id: payment.subscription.id,
        status: payment.subscription.status,
        startsAt: payment.subscription.startsAt,
        endsAt: payment.subscription.endsAt,
      }
    : null,
  invoiceNumber: payment.invoice?.invoiceNumber || null,
  gateway: "RAZORPAY",
  gatewayOrderReference: payment.razorpayOrderId || null,
  gatewayTransactionReference: payment.razorpayPaymentId || null,
  amount: moneyString(payment.amount),
  currency: String(payment.currency || "").toUpperCase(),
  status: safeCode(payment.status) || "UNKNOWN",
  paymentMethod: safePaymentMethod(payment.paymentMethod),
  errorCode: safeCode(payment.errorCode),
  billingCycle: payment.billingCycle,
  effectiveAt: payment.effectiveAt,
  periodEndsAt: payment.periodEndsAt,
  createdAt: payment.createdAt,
  updatedAt: payment.updatedAt,
  paidAt: payment.paidAt,
});

const toCents = (value) => {
  const normalized = moneyString(value);
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!match) return 0n;
  const cents = BigInt(match[2]) * 100n + BigInt((match[3] || "").padEnd(2, "0"));
  return match[1] ? -cents : cents;
};

const fromCents = (value) => {
  const sign = value < 0n ? "-" : "";
  const absolute = value < 0n ? -value : value;
  return `${sign}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
};

const summarizeAllocations = (receipt, allocations) => {
  let postedCents = 0n;
  let reversedCents = 0n;
  const invoiceReferences = new Set();
  for (const allocation of allocations || []) {
    if (
      allocation.organisationId !== receipt.organisationId ||
      allocation.invoice?.organisationId !== receipt.organisationId
    ) {
      continue;
    }
    const amount = toCents(allocation.amount);
    if (allocation.status === "POSTED" && !allocation.reversedAt) {
      postedCents += amount;
    } else if (allocation.status === "REVERSED" || allocation.reversedAt) {
      reversedCents += amount;
    }
    if (allocation.invoice?.invoiceNumber) {
      invoiceReferences.add(allocation.invoice.invoiceNumber);
    }
  }
  const receiptCents = toCents(receipt.amount);
  let allocationStatus = "UNALLOCATED";
  if (postedCents > 0n && postedCents < receiptCents) {
    allocationStatus = "PARTIALLY_ALLOCATED";
  } else if (postedCents >= receiptCents && receiptCents > 0n) {
    allocationStatus = "FULLY_ALLOCATED";
  } else if (reversedCents > 0n) {
    allocationStatus = "REVERSED";
  }
  return {
    allocationStatus,
    allocatedAmount: fromCents(postedCents),
    reversedAllocationAmount: fromCents(reversedCents),
    invoiceReferences: [...invoiceReferences].sort((a, b) => a.localeCompare(b)),
  };
};

const formatReceipt = (receipt) => ({
  id: receipt.id,
  receiptNumber: receipt.receiptNumber,
  organisation: receipt.organisation
    ? { id: receipt.organisation.id, name: receipt.organisation.name }
    : null,
  customerReference: receipt.customer?.customerCode || null,
  invoiceReferences: receipt.allocationSummary.invoiceReferences,
  amount: moneyString(receipt.amount),
  currency: String(receipt.currency || "").toUpperCase(),
  receiptDate: receipt.receiptDate,
  status: safeCode(receipt.status) || "UNKNOWN",
  paymentMethod: safePaymentMethod(receipt.paymentMethod) || "OTHER",
  transactionReference: maskReference(receipt.transactionReference),
  allocationStatus: receipt.allocationSummary.allocationStatus,
  allocatedAmount: receipt.allocationSummary.allocatedAmount,
  reversedAllocationAmount: receipt.allocationSummary.reversedAllocationAmount,
  createdAt: receipt.createdAt,
  updatedAt: receipt.updatedAt,
});

const aggregateReceiptRows = (rows) =>
  rows.map((row) => ({
    currency: String(row.currency || "").toUpperCase(),
    amount: moneyString(row._sum?.amount),
    count: countOf(row._count?._all),
  })).sort((a, b) => a.currency.localeCompare(b.currency));

const platformPaymentWhere = (query) => {
  const where = {
    ...(query.organisationId ? { organisationId: query.organisationId } : {}),
    ...(query.planId ? { planId: query.planId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.currency ? { currency: query.currency } : {}),
    ...(query.gateway && query.gateway !== "RAZORPAY"
      ? { id: "__no_supported_gateway__" }
      : {}),
    ...dateWhere(query.dateField, query.from, query.to),
  };
  if (query.search) {
    where.OR = [
      { id: { contains: query.search, mode: "insensitive" } },
      { razorpayOrderId: { contains: query.search, mode: "insensitive" } },
      { razorpayPaymentId: { contains: query.search, mode: "insensitive" } },
      { organisation: { name: { contains: query.search, mode: "insensitive" } } },
      { plan: { name: { contains: query.search, mode: "insensitive" } } },
      { plan: { code: { contains: query.search, mode: "insensitive" } } },
    ];
  }
  return where;
};

const receiptWhere = (query) => {
  const where = {
    ...(query.organisationId ? { organisationId: query.organisationId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.currency ? { currency: query.currency } : {}),
    ...dateWhere("receiptDate", query.from, query.to),
  };
  if (query.search) {
    where.OR = [
      { receiptNumber: { contains: query.search, mode: "insensitive" } },
      { organisation: { name: { contains: query.search, mode: "insensitive" } } },
      { customer: { customerCode: { contains: query.search, mode: "insensitive" } } },
    ];
  }
  return where;
};

const paymentOrderBy = (sortBy, sortDirection) => {
  const order = sortDirection;
  const stable = { id: "asc" };
  const fields = {
    createdAt: { createdAt: order },
    paidAt: { paidAt: order },
    amount: { amount: order },
    status: { status: order },
    id: { id: order },
    organisationName: { organisation: { name: order } },
    planName: { plan: { name: order } },
  };
  return [{ ...fields[sortBy] }, stable];
};

const receiptOrderBy = (sortBy, sortDirection) => {
  const order = sortDirection;
  const fields = {
    receiptDate: { receiptDate: order },
    createdAt: { createdAt: order },
    amount: { amount: order },
    status: { status: order },
    receiptNumber: { receiptNumber: order },
    organisationName: { organisation: { name: order } },
  };
  return [{ ...fields[sortBy] }, { id: "asc" }];
};

const respondWithError = (res, error, operation) => {
  if (error instanceof PlatformFinanceError) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
    });
  }
  console.error(`${operation} failed:`, error?.code || error?.name || "UNKNOWN");
  return res.status(500).json({
    success: false,
    message: `Unable to load ${operation}.`,
  });
};

export const createPlatformAdminFinanceController = ({
  db = prisma,
  clock = () => new Date(),
} = {}) => {
  const listPlatformPayments = async (req, res) => {
    try {
      const query = parseListQuery(req.query || {}, clock(), PAYMENT_SORT_FIELDS);
      if (!["createdAt", "paidAt"].includes(query.dateField)) {
        throw new PlatformFinanceError("dateField must be createdAt or paidAt.");
      }
      if (query.gateway && query.gateway !== "RAZORPAY") {
        throw new PlatformFinanceError("gateway is not supported.");
      }
      const where = platformPaymentWhere(query);
      const [payments, total] = await Promise.all([
        db.billingPayment.findMany({
          where,
          select: PAYMENT_SELECT,
          orderBy: paymentOrderBy(query.sortBy, query.sortDirection),
          skip: query.skip,
          take: query.pageSize,
        }),
        db.billingPayment.count({ where }),
      ]);
      return res.status(200).json({
        success: true,
        payments: payments.map(formatPayment),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.ceil(total / query.pageSize),
        },
      });
    } catch (error) {
      return respondWithError(res, error, "platform payments");
    }
  };

  const getPlatformPayment = async (req, res) => {
    try {
      const paymentId = parseOptionalId(req.params?.paymentId, "paymentId");
      if (!paymentId) throw new PlatformFinanceError("paymentId is required.");
      const payment = await db.billingPayment.findUnique({
        where: { id: paymentId },
        select: PAYMENT_SELECT,
      });
      if (!payment) {
        return res.status(404).json({
          success: false,
          message: "Platform payment was not found.",
        });
      }
      const [webhookEvents, auditEvents] = await Promise.all([
        db.razorpayWebhookEvent.findMany({
          where: {
            billingPaymentId: payment.id,
            organisationId: payment.organisationId,
          },
          select: {
            id: true,
            eventType: true,
            status: true,
            receivedAt: true,
            processedAt: true,
            errorCode: true,
          },
          orderBy: [{ receivedAt: "desc" }, { id: "asc" }],
          take: 100,
        }),
        db.auditLog.findMany({
          where: {
            organisationId: payment.organisationId,
            entityId: payment.id,
            entityType: { in: ["BILLING_PAYMENT", "BillingPayment"] },
          },
          select: { action: true, entityType: true, createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          take: 100,
        }),
      ]);
      return res.status(200).json({
        success: true,
        payment: formatPayment(payment),
        reconciliationHistory: webhookEvents.map((event) => ({
          id: event.id,
          eventType: safeEventType(event.eventType),
          status: safeCode(event.status),
          errorCode: safeCode(event.errorCode),
          receivedAt: event.receivedAt,
          processedAt: event.processedAt,
        })),
        auditHistory: auditEvents.map((event) => ({
          action: safeCode(event.action),
          entityType: safeCode(event.entityType),
          createdAt: event.createdAt,
        })),
      });
    } catch (error) {
      return respondWithError(res, error, "platform payment details");
    }
  };

  const listBusinessCollections = async (req, res) => {
    try {
      const query = parseListQuery(req.query || {}, clock(), RECEIPT_SORT_FIELDS);
      if (query.planId || query.gateway) {
        throw new PlatformFinanceError("planId and gateway filters are not available for receipts.");
      }
      const where = receiptWhere(query);
      const [receipts, total] = await Promise.all([
        db.receipt.findMany({
          where,
          select: RECEIPT_SELECT,
          orderBy: receiptOrderBy(query.sortBy, query.sortDirection),
          skip: query.skip,
          take: query.pageSize,
        }),
        db.receipt.count({ where }),
      ]);
      return res.status(200).json({
        success: true,
        collections: receipts.map((receipt) =>
          formatReceipt({
            ...receipt,
            allocationSummary: summarizeAllocations(receipt, receipt.allocations),
          }),
        ),
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          total,
          totalPages: Math.ceil(total / query.pageSize),
        },
      });
    } catch (error) {
      return respondWithError(res, error, "business collections");
    }
  };

  const getBusinessCollection = async (req, res) => {
    try {
      const receiptId = parseOptionalId(req.params?.receiptId, "receiptId");
      if (!receiptId) throw new PlatformFinanceError("receiptId is required.");
      const receipt = await db.receipt.findUnique({
        where: { id: receiptId },
        select: RECEIPT_SELECT,
      });
      if (!receipt) {
        return res.status(404).json({
          success: false,
          message: "Business receipt was not found.",
        });
      }
      const auditEvents = await db.auditLog.findMany({
        where: {
          organisationId: receipt.organisationId,
          entityId: receipt.id,
          entityType: { in: ["RECEIPT", "Receipt", "RECEIPT_ALLOCATION"] },
        },
        select: { action: true, entityType: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: 100,
      });
      return res.status(200).json({
        success: true,
        collection: formatReceipt({
          ...receipt,
          allocationSummary: summarizeAllocations(receipt, receipt.allocations),
        }),
        allocationHistory: (receipt.allocations || [])
          .filter(
            (allocation) =>
              allocation.organisationId === receipt.organisationId &&
              allocation.invoice?.organisationId === receipt.organisationId,
          )
          .map((allocation) => ({
            invoiceNumber: allocation.invoice.invoiceNumber,
            amount: moneyString(allocation.amount),
            status: safeCode(allocation.status),
            reversedAt: allocation.reversedAt,
          })),
        auditHistory: auditEvents.map((event) => ({
          action: safeCode(event.action),
          entityType: safeCode(event.entityType),
          createdAt: event.createdAt,
        })),
      });
    } catch (error) {
      return respondWithError(res, error, "business receipt details");
    }
  };

  const getPaymentSummary = async (_req, res) => {
    try {
      const [paymentGroups, receiptGroups, paidGroups] = await Promise.all([
        db.billingPayment.groupBy({
          by: ["status", "currency"],
          _sum: { amount: true },
          _count: { _all: true },
        }),
        db.receipt.groupBy({
          by: ["status", "currency"],
          _sum: { amount: true },
          _count: { _all: true },
        }),
        db.billingPayment.groupBy({
          by: ["currency"],
          where: { status: "PAID", paidAt: { not: null } },
          _sum: { amount: true },
          _count: { _all: true },
        }),
      ]);
      const paymentsByStatus = new Map();
      for (const row of paymentGroups) {
        const status = String(row.status || "").toUpperCase();
        paymentsByStatus.set(
          status,
          (paymentsByStatus.get(status) || 0) + countOf(row._count?._all),
        );
      }
      const paymentCount = (statuses) =>
        statuses.reduce((sum, status) => sum + (paymentsByStatus.get(status) || 0), 0);
      const platformRevenueByCurrency = paidGroups
        .map((row) => ({
          currency: String(row.currency || "").toUpperCase(),
          amount: moneyString(row._sum?.amount),
          count: countOf(row._count?._all),
        }))
        .sort((a, b) => a.currency.localeCompare(b.currency));
      const businessCollectionsByCurrency = aggregateReceiptRows(
        receiptGroups.filter((row) => String(row.status || "").toUpperCase() === "POSTED"),
      );
      const totalPlatformPayments = [...paymentsByStatus.values()].reduce(
        (sum, count) => sum + count,
        0,
      );
      const totalBusinessReceipts = receiptGroups.reduce(
        (sum, row) => sum + countOf(row._count?._all),
        0,
      );
      return res.status(200).json({
        success: true,
        summary: {
          totalPlatformPayments,
          successfulPlatformPayments: paymentCount(["PAID"]),
          pendingPlatformPayments: paymentCount(PENDING_PAYMENT_STATUSES),
          failedPlatformPayments: paymentCount(["FAILED"]),
          refundedPayments: null,
          refundsSupported: false,
          totalPlatformRevenue: platformRevenueByCurrency,
          businessCollections: businessCollectionsByCurrency,
          businessReceiptCount: totalBusinessReceipts,
          outstandingPaymentAmount: null,
          outstandingPaymentAmountAvailable: false,
        },
      });
    } catch (error) {
      return respondWithError(res, error, "payment summary");
    }
  };

  const getAvailableFilterOptions = async (_req, res) => {
    try {
      const [paymentOrganisations, receiptOrganisations, planRows, paymentRows, receiptRows, paymentStatuses, receiptStatuses] =
        await Promise.all([
          db.billingPayment.findMany({
            distinct: ["organisationId"],
            select: { organisationId: true },
          }),
          db.receipt.findMany({
            distinct: ["organisationId"],
            select: { organisationId: true },
          }),
          db.subscriptionPlan.findMany({
            where: { billingPayments: { some: {} } },
            select: { id: true, code: true, name: true },
            orderBy: { name: "asc" },
          }),
          db.billingPayment.findMany({
            distinct: ["currency"],
            select: { currency: true },
          }),
          db.receipt.findMany({
            distinct: ["currency"],
            select: { currency: true },
          }),
          db.billingPayment.findMany({
            distinct: ["status"],
            select: { status: true },
          }),
          db.receipt.findMany({
            distinct: ["status"],
            select: { status: true },
          }),
        ]);
      const organisationIds = [
        ...new Set([
          ...paymentOrganisations.map((row) => row.organisationId),
          ...receiptOrganisations.map((row) => row.organisationId),
        ]),
      ];
      const organisations = organisationIds.length
        ? await db.organisation.findMany({
            where: { id: { in: organisationIds } },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
          })
        : [];
      const currencies = [
        ...new Set(
          [...paymentRows, ...receiptRows]
            .map((row) => String(row.currency || "").toUpperCase())
            .filter(Boolean),
        ),
      ].sort();
      return res.status(200).json({
        success: true,
        filterOptions: {
          organisations,
          plans: planRows,
          paymentStatuses: [...new Set(paymentStatuses.map((row) => row.status))].sort(),
          receiptStatuses: [...new Set(receiptStatuses.map((row) => row.status))].sort(),
          currencies,
          gateways: paymentRows.length ? ["RAZORPAY"] : [],
        },
      });
    } catch (error) {
      return respondWithError(res, error, "financial filter options");
    }
  };

  const getRevenueAnalytics = async (req, res) => {
    try {
      const now = clock();
      const { from, to } = parseRange(req.query || {}, now, 365);
      const dateWindow = dateWhere("paidAt", from, to);
      const receiptDateWindow = dateWhere("receiptDate", from, to);
      const paidWhere = {
        status: "PAID",
        paidAt: { not: null, ...(dateWindow?.paidAt || {}) },
      };
      const [byStatus, paidByStatus, byPlan, paidByCurrency, planRows, postedCollections, dailyPlatform, monthlyPlatform, annualPlatform, dailyCollections, monthlyCollections, annualCollections] =
        await Promise.all([
          db.billingPayment.groupBy({
            by: ["status", "currency"],
            where: { ...dateWhere("createdAt", from, to) },
            _sum: { amount: true },
            _count: { _all: true },
          }),
          db.billingPayment.groupBy({
            by: ["status", "currency"],
            where: paidWhere,
            _sum: { amount: true },
            _count: { _all: true },
          }),
          db.billingPayment.groupBy({
            by: ["planId", "currency"],
            where: paidWhere,
            _sum: { amount: true },
            _count: { _all: true },
          }),
          db.billingPayment.groupBy({
            by: ["currency"],
            where: paidWhere,
            _sum: { amount: true },
            _count: { _all: true },
          }),
          db.subscriptionPlan.findMany({
            select: { id: true, code: true, name: true },
          }),
          db.receipt.groupBy({
            by: ["currency"],
            where: { status: "POSTED", ...receiptDateWindow },
            _sum: { amount: true },
            _count: { _all: true },
          }),
          db.$queryRaw`
            SELECT date_trunc('day', "paidAt") AS "period", "currency",
                   SUM("amount") AS "amount", COUNT(*)::int AS "count"
            FROM "BillingPayment"
            WHERE "status" = 'PAID' AND "paidAt" IS NOT NULL
              AND "paidAt" >= ${from} AND "paidAt" < ${to}
            GROUP BY 1, "currency" ORDER BY 1, "currency"
          `,
          db.$queryRaw`
            SELECT date_trunc('month', "paidAt") AS "period", "currency",
                   SUM("amount") AS "amount", COUNT(*)::int AS "count"
            FROM "BillingPayment"
            WHERE "status" = 'PAID' AND "paidAt" IS NOT NULL
              AND "paidAt" >= ${from} AND "paidAt" < ${to}
            GROUP BY 1, "currency" ORDER BY 1, "currency"
          `,
          db.$queryRaw`
            SELECT date_trunc('year', "paidAt") AS "period", "currency",
                   SUM("amount") AS "amount", COUNT(*)::int AS "count"
            FROM "BillingPayment"
            WHERE "status" = 'PAID' AND "paidAt" IS NOT NULL
              AND "paidAt" >= ${from} AND "paidAt" < ${to}
            GROUP BY 1, "currency" ORDER BY 1, "currency"
          `,
          db.$queryRaw`
            SELECT date_trunc('day', "receiptDate") AS "period", "currency",
                   SUM("amount") AS "amount", COUNT(*)::int AS "count"
            FROM "Receipt"
            WHERE "status" = 'POSTED'
              AND "receiptDate" >= ${from} AND "receiptDate" < ${to}
            GROUP BY 1, "currency" ORDER BY 1, "currency"
          `,
          db.$queryRaw`
            SELECT date_trunc('month', "receiptDate") AS "period", "currency",
                   SUM("amount") AS "amount", COUNT(*)::int AS "count"
            FROM "Receipt"
            WHERE "status" = 'POSTED'
              AND "receiptDate" >= ${from} AND "receiptDate" < ${to}
            GROUP BY 1, "currency" ORDER BY 1, "currency"
          `,
          db.$queryRaw`
            SELECT date_trunc('year', "receiptDate") AS "period", "currency",
                   SUM("amount") AS "amount", COUNT(*)::int AS "count"
            FROM "Receipt"
            WHERE "status" = 'POSTED'
              AND "receiptDate" >= ${from} AND "receiptDate" < ${to}
            GROUP BY 1, "currency" ORDER BY 1, "currency"
          `,
        ]);
      const planById = new Map(planRows.map((plan) => [plan.id, plan]));
      const formatTrend = (rows) =>
        rows.map((row) => ({
          period: new Date(row.period).toISOString(),
          currency: String(row.currency || "").toUpperCase(),
          amount: moneyString(row.amount),
          count: countOf(row.count),
        }));
      const revenueByPlan = byPlan
        .map((row) => {
          const plan = planById.get(row.planId);
          return {
            plan: plan ? { id: plan.id, code: plan.code, name: plan.name } : null,
            currency: String(row.currency || "").toUpperCase(),
            amount: moneyString(row._sum?.amount),
            count: countOf(row._count?._all),
          };
        })
        .sort((a, b) => (a.plan?.name || "").localeCompare(b.plan?.name || ""));
      const capturedByStatusCurrency = new Map(
        paidByStatus.map((row) => [
          `${String(row.status || "").toUpperCase()}:${String(row.currency || "").toUpperCase()}`,
          {
            amount: moneyString(row._sum?.amount),
            count: countOf(row._count?._all),
          },
        ]),
      );
      const revenueByStatus = byStatus
        .map((row) => {
          const key = `${String(row.status || "").toUpperCase()}:${String(row.currency || "").toUpperCase()}`;
          const captured = capturedByStatusCurrency.get(key);
          return {
            status: safeCode(row.status),
            currency: String(row.currency || "").toUpperCase(),
            paymentCount: countOf(row._count?._all),
            capturedPaymentCount: captured?.count || 0,
            capturedRevenue: captured?.amount || "0.00",
            recordedAttemptAmount: moneyString(row._sum?.amount),
          };
        })
        .sort((a, b) => a.status.localeCompare(b.status) || a.currency.localeCompare(b.currency));
      const collections = aggregateReceiptRows(postedCollections);
      const revenueByGateway = paidByCurrency
        .map((row) => ({
          gateway: "RAZORPAY",
          currency: String(row.currency || "").toUpperCase(),
          amount: moneyString(row._sum?.amount),
          count: countOf(row._count?._all),
        }))
        .sort((a, b) => a.currency.localeCompare(b.currency));
      return res.status(200).json({
        success: true,
        dateRange: { from, to },
        analytics: {
          platformRevenue: {
            daily: formatTrend(dailyPlatform),
            monthly: formatTrend(monthlyPlatform),
            annual: formatTrend(annualPlatform),
            byPlan: revenueByPlan,
            byStatus: revenueByStatus,
            byGateway: revenueByGateway,
          },
          businessCollections: {
            daily: formatTrend(dailyCollections),
            monthly: formatTrend(monthlyCollections),
            annual: formatTrend(annualCollections),
            totalsByCurrency: collections,
          },
        },
      });
    } catch (error) {
      return respondWithError(res, error, "revenue analytics");
    }
  };

  const getReconciliation = async (req, res) => {
    try {
      const { from, to } = parseRange(req.query || {}, clock(), 30);
      const [verifiedPayments, unverifiedPayments, mismatchEvents, recentMismatches] =
        await Promise.all([
          db.billingPayment.count({
            where: {
              status: "PAID",
              paidAt: { not: null, ...dateWhere("paidAt", from, to).paidAt },
              razorpayPaymentId: { not: null },
            },
          }),
          db.billingPayment.count({
            where: {
              status: { in: PENDING_PAYMENT_STATUSES },
              ...dateWhere("createdAt", from, to),
            },
          }),
          db.razorpayWebhookEvent.count({
            where: {
              status: "REJECTED",
              errorCode: "BILLING_PAYMENT_MISMATCH",
              ...dateWhere("receivedAt", from, to),
            },
          }),
          db.razorpayWebhookEvent.findMany({
            where: {
              status: "REJECTED",
              errorCode: "BILLING_PAYMENT_MISMATCH",
              ...dateWhere("receivedAt", from, to),
            },
            select: {
              id: true,
              eventType: true,
              status: true,
              errorCode: true,
              receivedAt: true,
              billingPayment: {
                select: {
                  id: true,
                  amount: true,
                  currency: true,
                  razorpayOrderId: true,
                  razorpayPaymentId: true,
                  organisation: { select: { id: true, name: true } },
                  plan: { select: { id: true, code: true, name: true } },
                },
              },
            },
            orderBy: [{ receivedAt: "desc" }, { id: "asc" }],
            take: 50,
          }),
        ]);
      return res.status(200).json({
        success: true,
        dateRange: { from, to },
        reconciliation: {
          verifiedPayments,
          unverifiedPayments,
          rejectedMismatchEvents: mismatchEvents,
          duplicateEvents: null,
          duplicateEventTrackingAvailable: false,
          failedSignatureVerifications: null,
          failedSignatureTrackingAvailable: false,
          recentMismatches: recentMismatches.map((event) => ({
            id: event.id,
            eventType: safeEventType(event.eventType),
            status: safeCode(event.status),
            errorCode: safeCode(event.errorCode),
            receivedAt: event.receivedAt,
            payment: event.billingPayment
              ? {
                  id: event.billingPayment.id,
                  amount: moneyString(event.billingPayment.amount),
                  currency: String(event.billingPayment.currency || "").toUpperCase(),
                  gateway: "RAZORPAY",
                  gatewayOrderReference: event.billingPayment.razorpayOrderId,
                  gatewayTransactionReference: event.billingPayment.razorpayPaymentId,
                  organisation: event.billingPayment.organisation
                    ? {
                        id: event.billingPayment.organisation.id,
                        name: event.billingPayment.organisation.name,
                      }
                    : null,
                  plan: event.billingPayment.plan
                    ? {
                        id: event.billingPayment.plan.id,
                        code: event.billingPayment.plan.code,
                        name: event.billingPayment.plan.name,
                      }
                    : null,
                }
              : null,
          })),
        },
      });
    } catch (error) {
      return respondWithError(res, error, "payment reconciliation");
    }
  };

  return {
    listPlatformPayments,
    getPlatformPayment,
    listBusinessCollections,
    getBusinessCollection,
    getPaymentSummary,
    getAvailableFilterOptions,
    getRevenueAnalytics,
    getReconciliation,
  };
};

const defaultController = createPlatformAdminFinanceController();

export const listPlatformPayments = defaultController.listPlatformPayments;
export const getPlatformPayment = defaultController.getPlatformPayment;
export const listBusinessCollections = defaultController.listBusinessCollections;
export const getBusinessCollection = defaultController.getBusinessCollection;
export const getPaymentSummary = defaultController.getPaymentSummary;
export const getAvailableFilterOptions = defaultController.getAvailableFilterOptions;
export const getRevenueAnalytics = defaultController.getRevenueAnalytics;
export const getReconciliation = defaultController.getReconciliation;
