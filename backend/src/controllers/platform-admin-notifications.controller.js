import prisma from "../config/prisma.js";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
const MAX_PAGE = 10_000;
const MAX_TEXT_LENGTH = 120;
const MAX_ID_LENGTH = 128;
const EMAIL_STATUSES = new Set([
  "PENDING",
  "SENDING",
  "SMTP_ACCEPTED",
  "FAILED",
  "SKIPPED",
  "DISABLED",
  "RETRY_SCHEDULED",
  "DELIVERY_UNKNOWN",
  "WAITING_FOR_VERIFIED_EMAIL",
  "PROCESSING",
  "CANCELLED",
  "SENT",
]);
const RECIPIENT_CATEGORIES = new Set([
  "CUSTOMER",
  "BUSINESS_ORGANISATION",
  "SYSTEM",
]);
const SAFE_TEMPLATE_PLACEHOLDERS = Object.freeze([
  "{{customerName}}",
  "{{invoiceNumber}}",
  "{{amount}}",
  "{{dueDate}}",
]);

export class PlatformNotificationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "PlatformNotificationError";
    this.status = status;
  }
}

const hasControlCharacters = (value) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

const parseText = (value, field, maximum = MAX_TEXT_LENGTH) => {
  if (value === undefined || value === "") return "";
  if (
    typeof value !== "string" ||
    value.length > maximum ||
    hasControlCharacters(value)
  ) {
    throw new PlatformNotificationError(`${field} is invalid.`);
  }
  return value.trim();
};

const parsePositiveInteger = (value, field, fallback, maximum) => {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new PlatformNotificationError(`${field} must be a positive integer.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new PlatformNotificationError(`${field} is outside the supported range.`);
  }
  return parsed;
};

const parseDate = (value, field, endExclusive = false) => {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new PlatformNotificationError(`${field} must use YYYY-MM-DD format.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new PlatformNotificationError(`${field} is not a valid date.`);
  }
  if (endExclusive) date.setUTCDate(date.getUTCDate() + 1);
  return date;
};

const parseListFilters = (query = {}) => {
  const page = parsePositiveInteger(query.page, "page", 1, MAX_PAGE);
  const pageSize = parsePositiveInteger(
    query.pageSize,
    "pageSize",
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
  );
  const dateFrom = parseDate(query.dateFrom, "dateFrom");
  const dateTo = parseDate(query.dateTo, "dateTo", true);
  if (dateFrom && dateTo && dateFrom >= dateTo) {
    throw new PlatformNotificationError("dateFrom must be earlier than or equal to dateTo.");
  }
  const status = parseText(query.status, "status", 48).toUpperCase();
  const recipientCategory = parseText(
    query.recipientCategory,
    "recipientCategory",
    40,
  ).toUpperCase();
  if (status && !EMAIL_STATUSES.has(status)) {
    throw new PlatformNotificationError("status is not supported.");
  }
  if (recipientCategory && !RECIPIENT_CATEGORIES.has(recipientCategory)) {
    throw new PlatformNotificationError("recipientCategory is not supported.");
  }
  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    search: parseText(query.search, "search"),
    type: parseText(query.type, "type", 80).toUpperCase(),
    status,
    recipientCategory,
    organisationId: parseText(query.organisationId, "organisationId", MAX_ID_LENGTH),
    dateFrom,
    dateTo,
  };
};

const parseTemplateFilters = (query = {}) => ({
  page: parsePositiveInteger(query.page, "page", 1, MAX_PAGE),
  pageSize: parsePositiveInteger(
    query.pageSize,
    "pageSize",
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
  ),
  search: parseText(query.search, "search"),
  organisationId: parseText(query.organisationId, "organisationId", MAX_ID_LENGTH),
});

const safeCode = (value, maximum = 80) => {
  if (typeof value !== "string") return null;
  const code = value.trim().slice(0, maximum);
  return /^[A-Za-z0-9_.:-]+$/.test(code) ? code : null;
};

const safeTemplatePreview = (value, maximum = 640) => {
  if (typeof value !== "string") return "";
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "[removed]")
    .replace(/<[^>]*>/g, " ")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted email]")
    .replace(/\+?[\d][\d\s().-]{7,}\d/g, "[redacted phone]")
    .replace(/\b(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[redacted token]")
    .trim()
    .slice(0, maximum);
};

const relationOrganisationScope = (organisationId) => ({
  OR: [
    { customer: { is: { organisationId } } },
    { customerAccount: { is: { customer: { is: { organisationId } } } } },
    { invoice: { is: { organisationId } } },
    { receipt: { is: { organisationId } } },
    { reminder: { is: { organisationId } } },
    { customerSubscriptionReceipt: { is: { organisationId } } },
    { billingPayment: { is: { organisationId } } },
  ],
});

const referenceSearch = (search) => {
  const contains = { contains: search, mode: "insensitive" };
  return {
    OR: [
      { purpose: contains },
      { id: contains },
      { errorCode: contains },
      { customer: { is: { customerCode: contains } } },
      { customerAccount: { is: { customer: { is: { customerCode: contains } } } } },
      { invoice: { is: { invoiceNumber: contains } } },
      { receipt: { is: { receiptNumber: contains } } },
      { customerSubscriptionReceipt: { is: { receiptNumber: contains } } },
      { billingPayment: { is: { id: contains } } },
      {
        reminder: {
          is: {
            OR: [
              { subject: contains },
              { id: contains },
              { invoice: { is: { invoiceNumber: contains } } },
              { customer: { is: { customerCode: contains } } },
            ],
          },
        },
      },
    ],
  };
};

const attemptRecipientWhere = (category) => {
  if (category === "CUSTOMER") {
    return {
      AND: [
        { billingPaymentId: null },
        {
          OR: [
            { customerId: { not: null } },
            { customerAccountId: { not: null } },
            { invoiceId: { not: null } },
            { receiptId: { not: null } },
            { reminderId: { not: null } },
            { customerSubscriptionReceiptId: { not: null } },
          ],
        },
      ],
    };
  }
  if (category === "BUSINESS_ORGANISATION") {
    return { billingPaymentId: { not: null } };
  }
  return {
    AND: [
      { customerId: null },
      { customerAccountId: null },
      { invoiceId: null },
      { receiptId: null },
      { reminderId: null },
      { customerSubscriptionReceiptId: null },
      { billingPaymentId: null },
    ],
  };
};

const makeAttemptWhere = (filters) => {
  const conditions = [];
  if (filters.type) conditions.push({ purpose: { equals: filters.type, mode: "insensitive" } });
  if (filters.status) conditions.push({ status: { equals: filters.status, mode: "insensitive" } });
  if (filters.dateFrom || filters.dateTo) {
    conditions.push({
      createdAt: {
        ...(filters.dateFrom ? { gte: filters.dateFrom } : {}),
        ...(filters.dateTo ? { lt: filters.dateTo } : {}),
      },
    });
  }
  if (filters.organisationId) {
    conditions.push(relationOrganisationScope(filters.organisationId));
  }
  if (filters.recipientCategory) {
    conditions.push(attemptRecipientWhere(filters.recipientCategory));
  }
  if (filters.search) conditions.push(referenceSearch(filters.search));
  return conditions.length ? { AND: conditions } : {};
};

const makeReminderWhere = (filters) => {
  const conditions = [
    { channel: "EMAIL" },
    { emailDeliveryAttempt: { is: null } },
  ];
  if (filters.type) {
    const reminderEventTerms = {
      UPCOMING_DUE: "BEFORE_DUE",
      PAYMENT_DUE: "DUE_DATE",
      OVERDUE: "OVERDUE",
    };
    if (reminderEventTerms[filters.type]) {
      conditions.push({
        dedupeKey: {
          contains: reminderEventTerms[filters.type],
          mode: "insensitive",
        },
      });
    } else if (filters.type === "PAYMENT_REMINDER") {
      conditions.push({
        AND: ["BEFORE_DUE", "DUE_DATE", "OVERDUE"].map((term) => ({
          NOT: { dedupeKey: { contains: term, mode: "insensitive" } },
        })),
      });
    } else {
      conditions.push({ id: { in: [] } });
    }
  }
  if (filters.status) {
    if (filters.status === "WAITING_FOR_VERIFIED_EMAIL") {
      conditions.push({ deliveryStatus: filters.status });
    } else {
      conditions.push({
        OR: [
          { status: { equals: filters.status, mode: "insensitive" } },
          { deliveryStatus: { equals: filters.status, mode: "insensitive" } },
        ],
      });
    }
  }
  if (filters.dateFrom || filters.dateTo) {
    conditions.push({
      createdAt: {
        ...(filters.dateFrom ? { gte: filters.dateFrom } : {}),
        ...(filters.dateTo ? { lt: filters.dateTo } : {}),
      },
    });
  }
  if (filters.organisationId) conditions.push({ organisationId: filters.organisationId });
  if (filters.recipientCategory && filters.recipientCategory !== "CUSTOMER") {
    conditions.push({ id: { in: [] } });
  }
  if (filters.search) {
    const contains = { contains: filters.search, mode: "insensitive" };
    conditions.push({
      OR: [
        { subject: contains },
        { id: contains },
        { invoice: { is: { invoiceNumber: contains } } },
        { customer: { is: { customerCode: contains } } },
      ],
    });
  }
  return { AND: conditions };
};

const ATTEMPT_SELECT = {
  id: true,
  customerId: true,
  customerAccountId: true,
  invoiceId: true,
  receiptId: true,
  reminderId: true,
  customerSubscriptionReceiptId: true,
  billingPaymentId: true,
  purpose: true,
  status: true,
  attemptCount: true,
  errorCode: true,
  attemptedAt: true,
  acceptedAt: true,
  createdAt: true,
  customer: { select: { id: true, customerCode: true, organisationId: true } },
  customerAccount: {
    select: {
      id: true,
      customer: { select: { id: true, customerCode: true, organisationId: true } },
    },
  },
  invoice: {
    select: { id: true, invoiceNumber: true, organisationId: true, customerId: true },
  },
  receipt: {
    select: { id: true, receiptNumber: true, organisationId: true, customerId: true },
  },
  reminder: {
    select: {
      id: true,
      subject: true,
      status: true,
      deliveryStatus: true,
      scheduledFor: true,
      nextAttemptAt: true,
      customerId: true,
      invoiceId: true,
      organisationId: true,
      customer: { select: { id: true, customerCode: true } },
      invoice: { select: { invoiceNumber: true } },
    },
  },
  customerSubscriptionReceipt: {
    select: {
      id: true,
      receiptNumber: true,
      organisationId: true,
      customerId: true,
      customer: { select: { id: true, customerCode: true } },
    },
  },
  billingPayment: {
    select: { id: true, organisationId: true },
  },
};

const REMINDER_SELECT = {
  id: true,
  dedupeKey: true,
  scheduledFor: true,
  status: true,
  deliveryStatus: true,
  attemptCount: true,
  nextAttemptAt: true,
  subject: true,
  createdAt: true,
  organisationId: true,
  customer: { select: { id: true, customerCode: true } },
  invoice: { select: { invoiceNumber: true } },
  organisation: { select: { id: true, name: true } },
};

const relationCustomer = (record) =>
  record.customer ||
  record.customerAccount?.customer ||
  record.reminder?.customer ||
  record.customerSubscriptionReceipt?.customer ||
  null;

const relationOrganisationId = (record) =>
  record.customer?.organisationId ||
  record.customerAccount?.customer?.organisationId ||
  record.invoice?.organisationId ||
  record.receipt?.organisationId ||
  record.reminder?.organisationId ||
  record.customerSubscriptionReceipt?.organisationId ||
  record.billingPayment?.organisationId ||
  null;

const recipientCategoryForAttempt = (record) => {
  if (record.billingPaymentId) return "BUSINESS_ORGANISATION";
  if (
    record.customerId ||
    record.customerAccountId ||
    record.invoiceId ||
    record.receiptId ||
    record.reminderId ||
    record.customerSubscriptionReceiptId
  ) return "CUSTOMER";
  return "SYSTEM";
};

const recipientReferenceForAttempt = (record) => {
  if (record.billingPayment?.id) return `Billing payment · ${record.billingPayment.id.slice(0, 8)}`;
  const customer = relationCustomer(record);
  if (customer?.customerCode) return safeTemplatePreview(customer.customerCode, 80);
  if (customer?.id) return `Customer record · ${customer.id.slice(0, 8)}`;
  return null;
};

const genericFailureReason = (status, errorCode) => {
  if (errorCode === "NO_VERIFIED_EMAIL") return "No verified customer email was available.";
  if (status === "FAILED") return safeCode(errorCode) || "Email submission failed.";
  if (status === "DELIVERY_UNKNOWN") return "The SMTP submission outcome is unknown.";
  if (status === "DISABLED") return "Email delivery was disabled by runtime settings.";
  if (status === "SKIPPED") return "Email was skipped by the existing delivery workflow.";
  return null;
};

const shapeAttempt = (record, organisations) => {
  const status = safeCode(record.status, 48)?.toUpperCase() || "UNKNOWN";
  const errorCode = safeCode(record.errorCode, 80);
  const reminder = record.reminder;
  const purpose = safeCode(record.purpose, 80) || "UNKNOWN";
  const relationId = relationOrganisationId(record);
  const organisation = organisations.get(relationId) || null;
  const recipientCategory = recipientCategoryForAttempt(record);
  return {
    id: `ATTEMPT:${record.id}`,
    source: "EMAIL_DELIVERY_ATTEMPT",
    type: purpose,
    recipientCategory,
    recipientReference: recipientReferenceForAttempt(record),
    organisation,
    subject: reminder?.subject ? safeTemplatePreview(reminder.subject, 180) : null,
    channel: "EMAIL",
    status,
    createdAt: record.createdAt,
    attemptedAt: record.attemptedAt,
    acceptedAt: record.acceptedAt,
    sentAt: null,
    deliveredAt: null,
    deliveryConfirmed: false,
    failureCode: errorCode,
    failureReason: genericFailureReason(status, errorCode),
    attemptCount: Number(record.attemptCount || 0),
    retryStatus: status === "RETRY_SCHEDULED" ? "RETRY_SCHEDULED" : null,
  };
};

const reminderType = (dedupeKey) => {
  const key = String(dedupeKey || "").toUpperCase();
  if (key.includes("BEFORE_DUE")) return "UPCOMING_DUE";
  if (key.includes("DUE_DATE")) return "PAYMENT_DUE";
  if (key.includes("OVERDUE")) return "OVERDUE";
  return "PAYMENT_REMINDER";
};

const shapeReminder = (record) => {
  const status = safeCode(record.deliveryStatus || record.status, 48)?.toUpperCase() || "UNKNOWN";
  const type = reminderType(record.dedupeKey);
  return {
    id: `REMINDER:${record.id}`,
    source: "QUEUED_EMAIL_REMINDER",
    type,
    recipientCategory: "CUSTOMER",
    recipientReference: record.customer?.customerCode
      ? safeTemplatePreview(record.customer.customerCode, 80)
      : record.customer?.id
        ? `Customer record · ${record.customer.id.slice(0, 8)}`
        : null,
    organisation: record.organisation
      ? { id: record.organisation.id, name: record.organisation.name }
      : null,
    subject: record.subject ? safeTemplatePreview(record.subject, 180) : null,
    channel: "EMAIL",
    status,
    createdAt: record.createdAt,
    scheduledFor: record.scheduledFor,
    nextAttemptAt: record.nextAttemptAt,
    attemptedAt: null,
    acceptedAt: null,
    sentAt: null,
    deliveredAt: null,
    deliveryConfirmed: false,
    failureCode: null,
    failureReason: genericFailureReason(status, null),
    attemptCount: Number(record.attemptCount || 0),
    retryStatus: status === "RETRY_SCHEDULED" ? "RETRY_SCHEDULED" : null,
    reference: record.invoice?.invoiceNumber || null,
  };
};

const compareNotifications = (left, right) =>
  new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime() ||
  right.id.localeCompare(left.id);

const resolveOrganisations = async (db, records) => {
  const ids = [...new Set(records.map(relationOrganisationId).filter(Boolean))];
  if (!ids.length) return new Map();
  const organisations = await db.organisation.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  return new Map(organisations.map((organisation) => [organisation.id, organisation]));
};

const countFromGroups = (groups) =>
  new Map(groups.map((group) => [
    group.status,
    Number(group._count?._all || 0),
  ]));

const reminderStatusCounts = (groups) => {
  const counts = {
    accepted: 0,
    failed: 0,
    pending: 0,
    skipped: 0,
    unknown: 0,
    cancelled: 0,
    total: 0,
  };
  for (const group of groups) {
    const count = Number(group._count?._all || 0);
    const status = String(group.deliveryStatus || group.status || "").toUpperCase();
    counts.total += count;
    if (status === "SMTP_ACCEPTED" || group.status === "SENT") counts.accepted += count;
    else if (status === "FAILED" || group.status === "FAILED") counts.failed += count;
    else if (status === "DELIVERY_UNKNOWN") counts.unknown += count;
    else if (status === "WAITING_FOR_VERIFIED_EMAIL" || status === "DISABLED") counts.skipped += count;
    else if (status === "CANCELLED" || group.status === "CANCELLED") counts.cancelled += count;
    else if (["PENDING", "PROCESSING", "RETRY_SCHEDULED"].includes(status)) counts.pending += count;
    else counts.pending += count;
  }
  return counts;
};

const groupCount = (counts, status) => counts.get(status) || 0;

const makeTemplateWhere = (filters) => {
  const conditions = [{ channel: "EMAIL" }];
  if (filters.organisationId) conditions.push({ organisationId: filters.organisationId });
  if (filters.search) {
    const contains = { contains: filters.search, mode: "insensitive" };
    conditions.push({
      OR: [
        { name: contains },
        { triggerStage: contains },
        { subject: contains },
        { organisation: { is: { name: contains } } },
      ],
    });
  }
  return { AND: conditions };
};

const shapeTemplate = (template) => ({
  id: template.id,
  name: safeTemplatePreview(template.name, 120),
  identifier: `REMINDER_TEMPLATE:${template.id}`,
  subject: template.subject ? safeTemplatePreview(template.subject, 180) : null,
  bodyPreview: safeTemplatePreview(template.body),
  category: safeCode(template.triggerStage, 80) || "UNCLASSIFIED",
  channel: "EMAIL",
  isActive: Boolean(template.isActive),
  organisation: template.organisation
    ? { id: template.organisation.id, name: template.organisation.name }
    : null,
  updatedAt: template.updatedAt,
  editable: false,
  supportedPlaceholders: SAFE_TEMPLATE_PLACEHOLDERS,
});

const sendFailure = (res, error, context) => {
  if (error instanceof PlatformNotificationError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  console.error(`${context} failed:`, error?.code || error?.name || "Error");
  return res.status(500).json({
    success: false,
    message: "Unable to load platform notification data.",
  });
};

export const createPlatformAdminNotificationsController = ({ db = prisma } = {}) => {
  const getNotificationsPage = async (filters) => {
    const attemptWhere = makeAttemptWhere(filters);
    const reminderWhere = makeReminderWhere(filters);
    const take = filters.skip + filters.pageSize;
    const [
      attempts,
      reminders,
      attemptCount,
      reminderCount,
    ] = await Promise.all([
      db.emailDeliveryAttempt.findMany({
        where: attemptWhere,
        select: ATTEMPT_SELECT,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take,
      }),
      db.reminder.findMany({
        where: reminderWhere,
        select: REMINDER_SELECT,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take,
      }),
      db.emailDeliveryAttempt.count({ where: attemptWhere }),
      db.reminder.count({ where: reminderWhere }),
    ]);
    const organisations = await resolveOrganisations(db, attempts);
    const events = [
      ...attempts.map((attempt) => shapeAttempt(attempt, organisations)),
      ...reminders.map(shapeReminder),
    ].sort(compareNotifications);
    const total = attemptCount + reminderCount;
    return {
      notifications: events.slice(filters.skip, filters.skip + filters.pageSize),
      pagination: {
        page: filters.page,
        pageSize: filters.pageSize,
        total,
        totalPages: Math.ceil(total / filters.pageSize),
      },
    };
  };

  const listNotifications = async (req, res) => {
    try {
      const filters = parseListFilters(req.query || {});
      const result = await getNotificationsPage(filters);
      return res.status(200).json({ success: true, ...result });
    } catch (error) {
      return sendFailure(res, error, "Platform notification list");
    }
  };

  const getNotification = async (req, res) => {
    try {
      const identifier = parseText(req.params?.notificationId, "notificationId", MAX_ID_LENGTH + 16);
      const match = /^(ATTEMPT|REMINDER):([A-Za-z0-9_-]{1,128})$/.exec(identifier);
      if (!match) throw new PlatformNotificationError("notificationId is invalid.");
      const [, source, id] = match;
      if (source === "ATTEMPT") {
        const record = await db.emailDeliveryAttempt.findUnique({
          where: { id },
          select: ATTEMPT_SELECT,
        });
        if (!record) {
          return res.status(404).json({ success: false, message: "Notification was not found." });
        }
        const organisations = await resolveOrganisations(db, [record]);
        const notification = shapeAttempt(record, organisations);
        return res.status(200).json({ success: true, notification });
      }

      const record = await db.reminder.findFirst({
        where: {
          id,
          channel: "EMAIL",
          emailDeliveryAttempt: { is: null },
        },
        select: REMINDER_SELECT,
      });
      if (!record) {
        return res.status(404).json({ success: false, message: "Notification was not found." });
      }
      return res.status(200).json({ success: true, notification: shapeReminder(record) });
    } catch (error) {
      return sendFailure(res, error, "Platform notification details");
    }
  };

  const getNotificationFilterOptions = async (_req, res) => {
    try {
      const [
        attemptTypes,
        attemptStatuses,
        reminderTypes,
        reminderStatuses,
        organisations,
        customerCount,
        businessCount,
        systemCount,
      ] = await Promise.all([
        db.emailDeliveryAttempt.groupBy({ by: ["purpose"] }),
        db.emailDeliveryAttempt.groupBy({ by: ["status"] }),
        db.reminder.groupBy({
          by: ["dedupeKey"],
          where: { channel: "EMAIL", emailDeliveryAttempt: { is: null } },
        }),
        db.reminder.groupBy({
          by: ["status", "deliveryStatus"],
          where: { channel: "EMAIL", emailDeliveryAttempt: { is: null } },
        }),
        db.organisation.findMany({
          select: { id: true, name: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        }),
        db.emailDeliveryAttempt.count({ where: attemptRecipientWhere("CUSTOMER") }),
        db.emailDeliveryAttempt.count({ where: attemptRecipientWhere("BUSINESS_ORGANISATION") }),
        db.emailDeliveryAttempt.count({ where: attemptRecipientWhere("SYSTEM") }),
      ]);
      const types = new Set(
        attemptTypes.map(({ purpose }) => safeCode(purpose)).filter(Boolean),
      );
      for (const { dedupeKey } of reminderTypes) types.add(reminderType(dedupeKey));
      const statuses = new Set([
        ...attemptStatuses.map(({ status }) => safeCode(status, 48)).filter(Boolean),
        ...reminderStatuses.map(({ status, deliveryStatus }) =>
          safeCode(deliveryStatus || status, 48),
        ).filter(Boolean),
      ]);
      const recipientCategories = [];
      if (customerCount || reminderTypes.length) recipientCategories.push("CUSTOMER");
      if (businessCount) recipientCategories.push("BUSINESS_ORGANISATION");
      if (systemCount) recipientCategories.push("SYSTEM");
      return res.status(200).json({
        success: true,
        filterOptions: {
          types: [...types].sort(),
          statuses: [...statuses].sort(),
          recipientCategories,
          organisations,
        },
      });
    } catch (error) {
      return sendFailure(res, error, "Platform notification filter options");
    }
  };

  const listEmailTemplates = async (req, res) => {
    try {
      const filters = parseTemplateFilters(req.query || {});
      const where = makeTemplateWhere(filters);
      const [templates, total] = await Promise.all([
        db.reminderTemplate.findMany({
          where,
          select: {
            id: true,
            name: true,
            triggerStage: true,
            channel: true,
            subject: true,
            body: true,
            isActive: true,
            updatedAt: true,
            organisation: { select: { id: true, name: true } },
          },
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip: (filters.page - 1) * filters.pageSize,
          take: filters.pageSize,
        }),
        db.reminderTemplate.count({ where }),
      ]);
      return res.status(200).json({
        success: true,
        templates: templates.map(shapeTemplate),
        pagination: {
          page: filters.page,
          pageSize: filters.pageSize,
          total,
          totalPages: Math.ceil(total / filters.pageSize),
        },
        editingSupported: false,
      });
    } catch (error) {
      return sendFailure(res, error, "Platform email template list");
    }
  };

  const getEmailTemplate = async (req, res) => {
    try {
      const id = parseText(req.params?.templateId, "templateId", MAX_ID_LENGTH);
      if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) {
        throw new PlatformNotificationError("templateId is invalid.");
      }
      const template = await db.reminderTemplate.findFirst({
        where: { id, channel: "EMAIL" },
        select: {
          id: true,
          name: true,
          triggerStage: true,
          channel: true,
          subject: true,
          body: true,
          isActive: true,
          updatedAt: true,
          organisation: { select: { id: true, name: true } },
        },
      });
      if (!template) {
        return res.status(404).json({ success: false, message: "Email template was not found." });
      }
      return res.status(200).json({ success: true, template: shapeTemplate(template) });
    } catch (error) {
      return sendFailure(res, error, "Platform email template details");
    }
  };

  const getEmailDeliveryStatus = async (req, res) => {
    try {
      const id = parseText(req.params?.attemptId, "attemptId", MAX_ID_LENGTH);
      if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) {
        throw new PlatformNotificationError("attemptId is invalid.");
      }
      const record = await db.emailDeliveryAttempt.findUnique({
        where: { id },
        select: ATTEMPT_SELECT,
      });
      if (!record) {
        return res.status(404).json({ success: false, message: "Email delivery attempt was not found." });
      }
      const organisations = await resolveOrganisations(db, [record]);
      return res.status(200).json({
        success: true,
        delivery: shapeAttempt(record, organisations),
      });
    } catch (error) {
      return sendFailure(res, error, "Platform email delivery status");
    }
  };

  const getNotificationPreferences = async (req, res) => {
    try {
      const page = parsePositiveInteger(req.query?.page, "page", 1, MAX_PAGE);
      const pageSize = parsePositiveInteger(
        req.query?.pageSize,
        "pageSize",
        DEFAULT_PAGE_SIZE,
        MAX_PAGE_SIZE,
      );
      const search = parseText(req.query?.search, "search");
      const where = search
        ? { organisation: { is: { name: { contains: search, mode: "insensitive" } } } }
        : {};
      const [settings, total] = await Promise.all([
        db.organisationSettings.findMany({
          where,
          select: {
            organisationId: true,
            escalationEnabled: true,
            escalationDays: true,
            updatedAt: true,
            organisation: { select: { id: true, name: true } },
          },
          orderBy: [{ organisation: { name: "asc" } }, { organisationId: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        db.organisationSettings.count({ where }),
      ]);
      return res.status(200).json({
        success: true,
        preferences: settings.map((setting) => ({
          organisation: setting.organisation,
          automaticReminders: {
            enabled: Boolean(setting.escalationEnabled),
            escalationDays: Number(setting.escalationDays),
          },
          updatedAt: setting.updatedAt,
        })),
        unsupportedCategories: [
          "Payment notifications",
          "Receipt notifications",
          "Subscription notifications",
          "System notifications",
        ],
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
        },
        editable: false,
      });
    } catch (error) {
      return sendFailure(res, error, "Platform notification preferences");
    }
  };

  const getNotificationSummary = async (_req, res) => {
    try {
      const [attemptGroups, reminderGroups] = await Promise.all([
        db.emailDeliveryAttempt.groupBy({
          by: ["status"],
          _count: { _all: true },
        }),
        db.reminder.groupBy({
          by: ["status", "deliveryStatus"],
          where: {
            channel: "EMAIL",
            emailDeliveryAttempt: { is: null },
          },
          _count: { _all: true },
        }),
      ]);
      const attemptCounts = countFromGroups(attemptGroups);
      const reminderCounts = reminderStatusCounts(reminderGroups);
      const accepted = groupCount(attemptCounts, "SMTP_ACCEPTED") + reminderCounts.accepted;
      const failed = groupCount(attemptCounts, "FAILED") + reminderCounts.failed;
      const pending = [
        "PENDING",
        "SENDING",
        "RETRY_SCHEDULED",
        "PROCESSING",
      ].reduce((total, status) => total + groupCount(attemptCounts, status), 0) +
        reminderCounts.pending;
      const skipped = [
        "SKIPPED",
        "DISABLED",
        "WAITING_FOR_VERIFIED_EMAIL",
      ].reduce((total, status) => total + groupCount(attemptCounts, status), 0) +
        reminderCounts.skipped;
      const unknown = groupCount(attemptCounts, "DELIVERY_UNKNOWN") + reminderCounts.unknown;
      const cancelled = groupCount(attemptCounts, "CANCELLED") + reminderCounts.cancelled;
      const total = attemptGroups.reduce(
        (sum, group) => sum + Number(group._count?._all || 0),
        0,
      ) + reminderCounts.total;
      const denominator = accepted + failed;
      const recent = await getNotificationsPage({
        page: 1,
        pageSize: 5,
        skip: 0,
      });
      return res.status(200).json({
        success: true,
        summary: {
          totalNotifications: total,
          smtpAccepted: accepted,
          delivered: null,
          deliveryConfirmationAvailable: false,
          pending,
          failed,
          skipped,
          outcomeUnknown: unknown,
          cancelled,
          smtpAcceptanceRate: denominator
            ? Number(((accepted / denominator) * 100).toFixed(1))
            : null,
          smtpAcceptanceRateDenominator: denominator,
          recentNotifications: recent.notifications,
          asOf: new Date(),
        },
      });
    } catch (error) {
      return sendFailure(res, error, "Platform notification summary");
    }
  };

  return {
    getNotificationSummary,
    listNotifications,
    getNotification,
    getNotificationFilterOptions,
    listEmailTemplates,
    getEmailTemplate,
    getEmailDeliveryStatus,
    getNotificationPreferences,
  };
};

export const {
  getNotificationSummary,
  listNotifications,
  getNotification,
  getNotificationFilterOptions,
  listEmailTemplates,
  getEmailTemplate,
  getEmailDeliveryStatus,
  getNotificationPreferences,
} = createPlatformAdminNotificationsController();
