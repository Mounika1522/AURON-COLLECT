import prisma from "../config/prisma.js";
import { disableOrganizationAutoRenew } from "../services/organization-subscription-auto-renewal.service.js";
import {
  activeSubscriptionWhere,
  paidMrrSubscriptionWhere,
  summarizeMrrGroups,
} from "../services/platform-admin-dashboard-metrics.service.js";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
const MAX_PAGE = 1_000_000;
const MAX_SEARCH_LENGTH = 120;
const MAX_ORGANISATION_ID_LENGTH = 128;
const MAX_ID_LENGTH = 128;
const MAX_RENEWAL_WINDOW_DAYS = 30;
const LIFECYCLE_STATUSES = new Set([
  "ACTIVE",
  "TRIAL",
  "PENDING",
  "PAST_DUE",
  "EXPIRED",
  "CANCELLED",
]);
const BILLING_CYCLES = new Set(["MONTHLY", "YEARLY"]);
const SORT_FIELDS = new Set([
  "createdAt",
  "startsAt",
  "nextRenewalDate",
  "billingAmount",
  "status",
  "organisationName",
]);
const SUBSCRIPTION_SELECT = {
  id: true,
  organisationId: true,
  planId: true,
  status: true,
  billingCycle: true,
  startsAt: true,
  endsAt: true,
  trialEndsAt: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true,
  billingAmount: true,
  currency: true,
  autoRenew: true,
  autoRenewRequested: true,
  nextRenewalDate: true,
  lastRenewalStatus: true,
  renewalAttempts: true,
  organisation: {
    select: {
      id: true,
      name: true,
      status: true,
      createdAt: true,
    },
  },
  plan: {
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      currency: true,
      monthlyPrice: true,
      yearlyPrice: true,
      features: true,
      isActive: true,
    },
  },
};

const SUBSCRIPTION_HISTORY_SELECT = {
  id: true,
  status: true,
  billingCycle: true,
  startsAt: true,
  endsAt: true,
  cancelledAt: true,
  billingAmount: true,
  currency: true,
  autoRenew: true,
  nextRenewalDate: true,
  createdAt: true,
  plan: {
    select: {
      id: true,
      code: true,
      name: true,
    },
  },
};

const PAYMENT_SELECT = {
  id: true,
  status: true,
  billingCycle: true,
  amount: true,
  currency: true,
  effectiveAt: true,
  periodEndsAt: true,
  paidAt: true,
  createdAt: true,
  errorCode: true,
  plan: {
    select: {
      id: true,
      code: true,
      name: true,
    },
  },
  invoice: {
    select: {
      invoiceNumber: true,
      periodStart: true,
      periodEnd: true,
    },
  },
};

const hasControlCharacters = (value) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

export class PlatformSubscriptionError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "PlatformSubscriptionError";
    this.status = status;
  }
}

const parsePositiveInteger = (value, field, fallback, maximum) => {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new PlatformSubscriptionError(`${field} must be a positive integer.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new PlatformSubscriptionError(
      `${field} is outside the supported range.`,
    );
  }
  return parsed;
};

const parseDateFilter = (value, field, inclusiveEnd = false) => {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new PlatformSubscriptionError(`${field} must use YYYY-MM-DD format.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new PlatformSubscriptionError(`${field} is not a valid date.`);
  }
  if (inclusiveEnd) date.setUTCDate(date.getUTCDate() + 1);
  return date;
};

const parseOptionalId = (value, field, maxLength = MAX_ID_LENGTH) => {
  if (value === undefined || value === "") return undefined;
  if (
    typeof value !== "string" ||
    value.length > maxLength ||
    hasControlCharacters(value)
  ) {
    throw new PlatformSubscriptionError(`${field} is invalid.`);
  }
  return value;
};

const statusWhere = (status, now) => {
  if (!status) return undefined;
  if (status === "ACTIVE") {
    return {
      AND: [
        activeSubscriptionWhere(now),
        { OR: [{ trialEndsAt: null }, { trialEndsAt: { lte: now } }] },
      ],
    };
  }
  if (status === "TRIAL") {
    return {
      AND: [activeSubscriptionWhere(now), { trialEndsAt: { gt: now } }],
    };
  }
  if (status === "PENDING") {
    return { status: { in: ["PENDING", "SCHEDULED"] } };
  }
  if (status === "PAST_DUE") return { status: "PAST_DUE" };
  if (status === "CANCELLED") {
    return {
      OR: [
        { status: { in: ["CANCELLED", "CANCELED"] } },
        { cancelledAt: { not: null } },
      ],
    };
  }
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
};

const parseListQuery = (query = {}, now) => {
  const page = parsePositiveInteger(query.page, "page", 1, MAX_PAGE);
  const pageSize = parsePositiveInteger(
    query.pageSize,
    "pageSize",
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
  );
  const search = query.search === undefined ? "" : query.search;
  if (
    typeof search !== "string" ||
    search.length > MAX_SEARCH_LENGTH ||
    hasControlCharacters(search)
  ) {
    throw new PlatformSubscriptionError(
      `search must be ${MAX_SEARCH_LENGTH} characters or fewer.`,
    );
  }

  const organisationId = parseOptionalId(
    query.organisationId,
    "organisationId",
    MAX_ORGANISATION_ID_LENGTH,
  );
  const planId = parseOptionalId(query.planId, "planId");
  const status =
    query.status === undefined || query.status === ""
      ? undefined
      : String(query.status).trim().toUpperCase();
  if (status && !LIFECYCLE_STATUSES.has(status)) {
    throw new PlatformSubscriptionError("status is not supported.");
  }
  const billingCycle =
    query.billingCycle === undefined || query.billingCycle === ""
      ? undefined
      : String(query.billingCycle).trim().toUpperCase();
  if (billingCycle && !BILLING_CYCLES.has(billingCycle)) {
    throw new PlatformSubscriptionError(
      "billingCycle must be MONTHLY or YEARLY.",
    );
  }
  const currency =
    query.currency === undefined || query.currency === ""
      ? undefined
      : String(query.currency).trim().toUpperCase();
  if (currency && !/^[A-Z]{3}$/.test(currency)) {
    throw new PlatformSubscriptionError("currency must be a three-letter code.");
  }
  const sortBy =
    query.sortBy === undefined || query.sortBy === ""
      ? "startsAt"
      : query.sortBy;
  if (typeof sortBy !== "string" || !SORT_FIELDS.has(sortBy)) {
    throw new PlatformSubscriptionError("sortBy is not supported.");
  }
  const sortDirection =
    query.sortDirection === undefined || query.sortDirection === ""
      ? "desc"
      : String(query.sortDirection).toLowerCase();
  if (!["asc", "desc"].includes(sortDirection)) {
    throw new PlatformSubscriptionError(
      "sortDirection must be asc or desc.",
    );
  }

  const startDateFrom = parseDateFilter(query.startDateFrom, "startDateFrom");
  const startDateTo = parseDateFilter(
    query.startDateTo,
    "startDateTo",
    true,
  );
  const renewalDateFrom = parseDateFilter(
    query.renewalDateFrom,
    "renewalDateFrom",
  );
  const renewalDateTo = parseDateFilter(
    query.renewalDateTo,
    "renewalDateTo",
    true,
  );
  if (startDateFrom && startDateTo && startDateFrom >= startDateTo) {
    throw new PlatformSubscriptionError(
      "startDateFrom must be on or before startDateTo.",
    );
  }
  if (
    renewalDateFrom &&
    renewalDateTo &&
    renewalDateFrom >= renewalDateTo
  ) {
    throw new PlatformSubscriptionError(
      "renewalDateFrom must be on or before renewalDateTo.",
    );
  }

  const conditions = [];
  if (organisationId) conditions.push({ organisationId });
  if (planId) conditions.push({ planId });
  if (billingCycle) conditions.push({ billingCycle });
  if (currency) conditions.push({ currency });
  const lifecycleWhere = statusWhere(status, now);
  if (lifecycleWhere) conditions.push(lifecycleWhere);
  if (startDateFrom || startDateTo) {
    conditions.push({
      startsAt: {
        ...(startDateFrom ? { gte: startDateFrom } : {}),
        ...(startDateTo ? { lt: startDateTo } : {}),
      },
    });
  }
  if (renewalDateFrom || renewalDateTo) {
    conditions.push({
      nextRenewalDate: {
        ...(renewalDateFrom ? { gte: renewalDateFrom } : {}),
        ...(renewalDateTo ? { lt: renewalDateTo } : {}),
      },
    });
  }
  const trimmedSearch = search.trim();
  if (trimmedSearch) {
    conditions.push({
      OR: [
        { id: { contains: trimmedSearch, mode: "insensitive" } },
        {
          organisation: {
            is: {
              name: { contains: trimmedSearch, mode: "insensitive" },
            },
          },
        },
      ],
    });
  }

  const sortField =
    sortBy === "organisationName"
      ? { organisation: { name: sortDirection } }
      : { [sortBy]: sortDirection };

  return {
    page,
    pageSize,
    where: conditions.length ? { AND: conditions } : {},
    orderBy: [sortField, { id: "asc" }],
  };
};

const formatLifecycleStatus = (subscription, now) => {
  const status = String(subscription.status || "").trim().toUpperCase();
  if (subscription.cancelledAt || ["CANCELLED", "CANCELED"].includes(status)) {
    return "CANCELLED";
  }
  if (status === "PAST_DUE") return "PAST_DUE";
  if (
    status === "EXPIRED" ||
    (["ACTIVE", "SCHEDULED"].includes(status) &&
      subscription.endsAt &&
      subscription.endsAt <= now &&
      !subscription.autoRenew)
  ) {
    return "EXPIRED";
  }
  if (status === "PENDING" || status === "SCHEDULED") return "PENDING";
  if (
    status === "ACTIVE" &&
    subscription.startsAt <= now &&
    (subscription.endsAt === null ||
      subscription.endsAt > now ||
      subscription.autoRenew)
  ) {
    return subscription.trialEndsAt && subscription.trialEndsAt > now
      ? "TRIAL"
      : "ACTIVE";
  }
  return status || "UNKNOWN";
};

const formatSubscription = (subscription, now) => ({
  id: subscription.id,
  organisationId: subscription.organisationId,
  planId: subscription.planId,
  status: subscription.status,
  lifecycleStatus: formatLifecycleStatus(subscription, now),
  billingCycle: subscription.billingCycle,
  startsAt: subscription.startsAt,
  endsAt: subscription.endsAt,
  trialEndsAt: subscription.trialEndsAt || null,
  cancelledAt: subscription.cancelledAt || null,
  createdAt: subscription.createdAt,
  updatedAt: subscription.updatedAt,
  billingAmount: subscription.billingAmount?.toString() ?? null,
  currency: subscription.currency,
  autoRenew: subscription.autoRenew,
  autoRenewRequested: subscription.autoRenewRequested,
  nextRenewalDate: subscription.nextRenewalDate || null,
  lastRenewalStatus: subscription.lastRenewalStatus,
  renewalAttempts: subscription.renewalAttempts,
  ...(subscription.organisation
    ? { organisation: subscription.organisation }
    : {}),
  ...(subscription.plan ? { plan: subscription.plan } : {}),
});

const formatPayment = (payment) => ({
  id: payment.id,
  status: payment.status,
  billingCycle: payment.billingCycle,
  amount: payment.amount.toString(),
  currency: payment.currency,
  effectiveAt: payment.effectiveAt,
  periodEndsAt: payment.periodEndsAt,
  paidAt: payment.paidAt,
  createdAt: payment.createdAt,
  errorCode: payment.errorCode,
  plan: payment.plan,
  invoice: payment.invoice,
});

const parseEmptyBody = (body) => {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).length !== 0
  ) {
    throw new PlatformSubscriptionError("An empty JSON object is required.");
  }
};

const sendFailure = (res, error) => {
  if (error instanceof PlatformSubscriptionError) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
    });
  }
  if (error?.code === "P2034") {
    return res.status(409).json({
      success: false,
      message: "The subscription changed concurrently. Refresh and try again.",
    });
  }
  console.error(
    "Platform subscription request failed:",
    error?.code || error?.name,
  );
  return res.status(500).json({
    success: false,
    message: "Unable to process the subscription request.",
  });
};

const loadPayments = async (db, subscription, page, pageSize) => {
  const where = {
    organisationId: subscription.organisationId,
    OR: [
      { subscriptionId: subscription.id },
      { renewalSourceSubscriptionId: subscription.id },
    ],
  };
  const [payments, total] = await Promise.all([
    db.billingPayment.findMany({
      where,
      select: PAYMENT_SELECT,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.billingPayment.count({ where }),
  ]);
  return {
    payments: payments.map(formatPayment),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

const loadFilterOptions = async (db) => {
  const [organisations, plans, currencies] = await Promise.all([
    db.organisation.findMany({
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    db.subscriptionPlan.findMany({
      select: { id: true, code: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    db.subscription.findMany({
      distinct: ["currency"],
      select: { currency: true },
      orderBy: { currency: "asc" },
    }),
  ]);
  return {
    organisations,
    plans,
    currencies: currencies.map(({ currency }) => currency),
  };
};

export const createPlatformAdminSubscriptionsController = ({
  db = prisma,
  clock = () => new Date(),
} = {}) => ({
  listSubscriptions: async (req, res) => {
    try {
      const now = clock();
      const { page, pageSize, where, orderBy } = parseListQuery(
        req.query,
        now,
      );
      const [subscriptions, total, filterOptions] = await Promise.all([
        db.subscription.findMany({
          where,
          select: SUBSCRIPTION_SELECT,
          orderBy,
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        db.subscription.count({ where }),
        loadFilterOptions(db),
      ]);
      return res.status(200).json({
        success: true,
        subscriptions: subscriptions.map((item) =>
          formatSubscription(item, now),
        ),
        filterOptions,
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
        },
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  getSubscriptionAnalytics: async (_req, res) => {
    try {
      const now = clock();
      const renewalWindowEnd = new Date(now);
      renewalWindowEnd.setUTCDate(
        renewalWindowEnd.getUTCDate() + MAX_RENEWAL_WINDOW_DAYS,
      );
      const activeWhere = activeSubscriptionWhere(now);
      const trialWhere = {
        AND: [activeWhere, { trialEndsAt: { gt: now } }],
      };
      const cancelledWhere = {
        OR: [
          { status: { in: ["CANCELLED", "CANCELED"] } },
          { cancelledAt: { not: null } },
        ],
      };
      const expiredWhere = {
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
      const pendingWhere = { status: { in: ["PENDING", "SCHEDULED"] } };
      const upcomingWhere = {
        ...activeWhere,
        autoRenew: true,
        nextRenewalDate: { gte: now, lte: renewalWindowEnd },
      };
      const [
        totalSubscriptions,
        activeSubscriptions,
        trialSubscriptions,
        cancelledSubscriptions,
        expiredSubscriptions,
        pendingSubscriptions,
        upcomingRenewals,
        mrrGroups,
      ] = await Promise.all([
        db.subscription.count(),
        db.subscription.count({ where: activeWhere }),
        db.subscription.count({ where: trialWhere }),
        db.subscription.count({ where: cancelledWhere }),
        db.subscription.count({ where: expiredWhere }),
        db.subscription.count({ where: pendingWhere }),
        db.subscription.count({ where: upcomingWhere }),
        db.subscription.groupBy({
          by: ["currency", "billingCycle"],
          where: paidMrrSubscriptionWhere(now),
          _sum: { billingAmount: true },
          _count: { _all: true },
        }),
      ]);
      const { mrrByCurrency } = summarizeMrrGroups(mrrGroups);
      return res.status(200).json({
        success: true,
        analytics: {
          totalSubscriptions,
          activeSubscriptions,
          trialSubscriptions,
          cancelledSubscriptions,
          expiredSubscriptions,
          pendingSubscriptions,
          mrrByCurrency,
          upcomingRenewals,
          upcomingRenewalWindowDays: MAX_RENEWAL_WINDOW_DAYS,
        },
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  getSubscription: async (req, res) => {
    try {
      const now = clock();
      const subscription = await db.subscription.findUnique({
        where: { id: req.params.subscriptionId },
        select: SUBSCRIPTION_SELECT,
      });
      if (!subscription) {
        throw new PlatformSubscriptionError("Subscription not found.", 404);
      }

      const [paymentPage, previousSubscriptions, scheduledChanges, platformEvents, organisationEvents] =
        await Promise.all([
          loadPayments(db, subscription, 1, 10),
          db.subscription.findMany({
            where: {
              organisationId: subscription.organisationId,
              id: { not: subscription.id },
              startsAt: { lte: now },
            },
            select: SUBSCRIPTION_HISTORY_SELECT,
            orderBy: [{ startsAt: "desc" }, { id: "desc" }],
            take: 10,
          }),
          db.subscription.findMany({
            where: {
              organisationId: subscription.organisationId,
              id: { not: subscription.id },
              status: "SCHEDULED",
              startsAt: { gt: now },
            },
            select: SUBSCRIPTION_HISTORY_SELECT,
            orderBy: [{ startsAt: "asc" }, { id: "asc" }],
            take: 10,
          }),
          db.platformAuditLog.findMany({
            where: { entityType: "SUBSCRIPTION", entityId: subscription.id },
            select: {
              action: true,
              entityType: true,
              entityId: true,
              createdAt: true,
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 20,
          }),
          db.auditLog.findMany({
            where: {
              organisationId: subscription.organisationId,
              entityType: { in: ["SUBSCRIPTION", "Subscription"] },
              entityId: subscription.id,
            },
            select: {
              action: true,
              entityType: true,
              entityId: true,
              createdAt: true,
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 20,
          }),
        ]);
      const auditHistory = [
        ...platformEvents.map((event) => ({ ...event, source: "PLATFORM_ADMIN" })),
        ...organisationEvents.map((event) => ({ ...event, source: "ORGANISATION" })),
      ]
        .sort(
          (left, right) =>
            new Date(right.createdAt).getTime() -
              new Date(left.createdAt).getTime() ||
            left.action.localeCompare(right.action),
        )
        .slice(0, 20);

      return res.status(200).json({
        success: true,
        subscription: formatSubscription(subscription, now),
        paymentHistory: paymentPage,
        previousSubscriptions: previousSubscriptions.map((item) =>
          formatSubscription(item, now),
        ),
        scheduledChanges: scheduledChanges.map((item) =>
          formatSubscription(item, now),
        ),
        auditHistory,
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  getSubscriptionPayments: async (req, res) => {
    try {
      const page = parsePositiveInteger(
        req.query.page,
        "page",
        1,
        MAX_PAGE,
      );
      const pageSize = parsePositiveInteger(
        req.query.pageSize,
        "pageSize",
        20,
        MAX_PAGE_SIZE,
      );
      const subscription = await db.subscription.findUnique({
        where: { id: req.params.subscriptionId },
        select: { id: true, organisationId: true },
      });
      if (!subscription) {
        throw new PlatformSubscriptionError("Subscription not found.", 404);
      }
      const result = await loadPayments(db, subscription, page, pageSize);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  disableAutoRenew: async (req, res) => {
    try {
      parseEmptyBody(req.body);
      const result = await disableOrganizationAutoRenew({
        db,
        subscriptionId: req.params.subscriptionId,
        platformAdminId: req.platformAdmin.id,
        requireEnabled: true,
      });
      if (result.status === "NOT_FOUND") {
        throw new PlatformSubscriptionError("Subscription not found.", 404);
      }
      if (result.status === "NOT_ENABLED") {
        throw new PlatformSubscriptionError(
          "Auto-renew is not enabled or requested for this subscription.",
          409,
        );
      }
      if (result.status === "CONFLICT") {
        throw new PlatformSubscriptionError(
          "The subscription changed concurrently. Refresh and try again.",
          409,
        );
      }
      return res.status(200).json({
        success: true,
        message:
          "Auto-renew disabled. The current subscription period and any payment already in progress are unchanged.",
        subscription: result.subscription,
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },
});

const controller = createPlatformAdminSubscriptionsController();

export const {
  listSubscriptions,
  getSubscriptionAnalytics,
  getSubscription,
  getSubscriptionPayments,
  disableAutoRenew,
} = controller;
