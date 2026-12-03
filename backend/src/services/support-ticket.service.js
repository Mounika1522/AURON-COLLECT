import { randomBytes } from "node:crypto";
import { getPlatformAdminPermissions } from "./platform-admin-permissions.js";

export const SUPPORT_TICKET_CATEGORIES = Object.freeze([
  "TECHNICAL_SUPPORT",
  "BILLING_SUBSCRIPTION",
  "PAYMENT_ISSUES",
  "INVOICE_ISSUES",
  "ACCOUNT_ACCESS",
  "FEATURE_REQUEST",
  "OTHER",
]);

export const SUPPORT_TICKET_PRIORITIES = Object.freeze([
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT",
]);

export const SUPPORT_TICKET_STATUSES = Object.freeze([
  "OPEN",
  "IN_PROGRESS",
  "WAITING_FOR_BUSINESS",
  "RESOLVED",
  "CLOSED",
]);

const STATUS_TRANSITIONS = Object.freeze({
  OPEN: ["IN_PROGRESS", "WAITING_FOR_BUSINESS", "RESOLVED", "CLOSED"],
  IN_PROGRESS: ["OPEN", "WAITING_FOR_BUSINESS", "RESOLVED", "CLOSED"],
  WAITING_FOR_BUSINESS: ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"],
  RESOLVED: ["OPEN", "IN_PROGRESS", "CLOSED"],
  CLOSED: [],
});

export class SupportTicketError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "SupportTicketError";
    this.status = status;
  }
}

const hasInvalidControlCharacters = (value, allowNewlines = false) =>
  Array.from(value).some((character) => {
    const code = character.codePointAt(0);
    return (
      code === 127 ||
      (code < 32 &&
        !(allowNewlines && [9, 10, 13].includes(code)))
    );
  });

const parseString = (value, field, { maxLength, allowNewlines = false } = {}) => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    (maxLength && value.trim().length > maxLength) ||
    hasInvalidControlCharacters(value, allowNewlines)
  ) {
    throw new SupportTicketError(`${field} is invalid.`);
  }
  return value.trim() || undefined;
};

const assertAllowedKeys = (value, allowed, field) => {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  ) {
    throw new SupportTicketError(`${field} contains unsupported fields.`);
  }
};

export const parseCreateTicketInput = (body) => {
  assertAllowedKeys(body, ["subject", "description", "category"], "Ticket");
  const subject = parseString(body.subject, "subject", { maxLength: 180 });
  const description = parseString(body.description, "description", {
    maxLength: 5000,
    allowNewlines: true,
  });
  const category = parseString(body.category, "category", { maxLength: 48 });
  if (!SUPPORT_TICKET_CATEGORIES.includes(category)) {
    throw new SupportTicketError("category is not supported.");
  }
  return { subject, description, category };
};

export const parseReplyInput = (body, { internal = false } = {}) => {
  assertAllowedKeys(body, ["message"], "Reply");
  return {
    body: parseString(body.message, "message", {
      maxLength: 5000,
      allowNewlines: true,
    }),
    isInternal: internal,
  };
};

export const parsePriorityInput = (body) => {
  assertAllowedKeys(body, ["priority"], "Priority");
  const priority = parseString(body.priority, "priority", { maxLength: 16 });
  if (!SUPPORT_TICKET_PRIORITIES.includes(priority)) {
    throw new SupportTicketError("priority is not supported.");
  }
  return priority;
};

export const parseStatusInput = (body) => {
  assertAllowedKeys(body, ["status"], "Status");
  const status = parseString(body.status, "status", { maxLength: 32 });
  if (!SUPPORT_TICKET_STATUSES.includes(status)) {
    throw new SupportTicketError("status is not supported.");
  }
  return status;
};

const parsePositiveInteger = (value, field, fallback, maximum) => {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new SupportTicketError(`${field} must be a positive integer.`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number > maximum) {
    throw new SupportTicketError(`${field} is outside the supported range.`);
  }
  return number;
};

const parseQueryText = (value, field, maxLength = 100) => {
  if (value === undefined || value === "") return undefined;
  if (
    typeof value !== "string" ||
    value.trim().length > maxLength ||
    hasInvalidControlCharacters(value)
  ) {
    throw new SupportTicketError(`${field} is invalid.`);
  }
  return value.trim();
};

const parseDate = (value, field, exclusiveEnd = false) => {
  const text = parseQueryText(value, field, 10);
  if (!text) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new SupportTicketError(`${field} must use YYYY-MM-DD format.`);
  }
  const date = new Date(`${text}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    throw new SupportTicketError(`${field} is not a valid date.`);
  }
  if (exclusiveEnd) date.setUTCDate(date.getUTCDate() + 1);
  return date;
};

const parsePageFilters = (query) => {
  const page = parsePositiveInteger(query.page, "page", 1, 1_000_000);
  const pageSize = parsePositiveInteger(query.pageSize, "pageSize", 20, 100);
  const sortDirection = parseQueryText(query.sortDirection, "sortDirection", 4) || "desc";
  if (!["asc", "desc"].includes(sortDirection)) {
    throw new SupportTicketError("sortDirection must be asc or desc.");
  }
  return { page, pageSize, sortDirection };
};

export const parseBusinessTicketFilters = (query = {}) => {
  const allowed = ["status", "page", "pageSize", "sortBy", "sortDirection"];
  if (Object.keys(query).some((key) => !allowed.includes(key))) {
    throw new SupportTicketError("One or more ticket filters are not supported.");
  }
  const { page, pageSize, sortDirection } = parsePageFilters(query);
  const status = parseQueryText(query.status, "status", 32);
  if (status && !SUPPORT_TICKET_STATUSES.includes(status)) {
    throw new SupportTicketError("status is not supported.");
  }
  const sortBy = parseQueryText(query.sortBy, "sortBy", 16) || "createdAt";
  if (!["createdAt", "updatedAt", "status", "priority", "ticketNumber"].includes(sortBy)) {
    throw new SupportTicketError("sortBy is not supported.");
  }
  return { page, pageSize, sortDirection, status, sortBy };
};

export const parsePlatformTicketFilters = (query = {}, adminId) => {
  const allowed = [
    "search",
    "organisationId",
    "requesterId",
    "category",
    "priority",
    "status",
    "assignedAdminId",
    "createdFrom",
    "createdTo",
    "updatedFrom",
    "updatedTo",
    "view",
    "page",
    "pageSize",
    "sortBy",
    "sortDirection",
  ];
  if (Object.keys(query).some((key) => !allowed.includes(key))) {
    throw new SupportTicketError("One or more ticket filters are not supported.");
  }

  const { page, pageSize, sortDirection } = parsePageFilters(query);
  const category = parseQueryText(query.category, "category", 48);
  const priority = parseQueryText(query.priority, "priority", 16);
  const status = parseQueryText(query.status, "status", 32);
  if (category && !SUPPORT_TICKET_CATEGORIES.includes(category)) {
    throw new SupportTicketError("category is not supported.");
  }
  if (priority && !SUPPORT_TICKET_PRIORITIES.includes(priority)) {
    throw new SupportTicketError("priority is not supported.");
  }
  if (status && !SUPPORT_TICKET_STATUSES.includes(status)) {
    throw new SupportTicketError("status is not supported.");
  }
  const view = parseQueryText(query.view, "view", 32);
  if (
    view &&
    !["unassigned", "high-priority", "assigned-to-me", "resolved"].includes(view)
  ) {
    throw new SupportTicketError("view is not supported.");
  }
  const sortBy = parseQueryText(query.sortBy, "sortBy", 24) || "updatedAt";
  const assignedAdminFilter =
    query.assignedAdminId === "unassigned"
      ? null
      : query.assignedAdminId === "me"
        ? adminId
        : parseQueryText(query.assignedAdminId, "assignedAdminId", 64);
  if (
    (view === "unassigned" &&
      assignedAdminFilter !== undefined &&
      assignedAdminFilter !== null) ||
    (view === "assigned-to-me" &&
      assignedAdminFilter !== undefined &&
      assignedAdminFilter !== adminId) ||
    (view === "high-priority" &&
      priority &&
      !["HIGH", "URGENT"].includes(priority)) ||
    (view === "resolved" && status && status !== "RESOLVED")
  ) {
    throw new SupportTicketError("The selected view conflicts with one or more filters.");
  }
  const sortFields = {
    ticketNumber: { ticketNumber: sortDirection },
    subject: { subject: sortDirection },
    organisation: { organisation: { name: sortDirection } },
    requester: { requester: { name: sortDirection } },
    priority: { priority: sortDirection },
    status: { status: sortDirection },
    createdAt: { createdAt: sortDirection },
    updatedAt: { updatedAt: sortDirection },
  };
  if (!Object.hasOwn(sortFields, sortBy)) {
    throw new SupportTicketError("sortBy is not supported.");
  }

  const createdFrom = parseDate(query.createdFrom, "createdFrom");
  const createdTo = parseDate(query.createdTo, "createdTo", true);
  const updatedFrom = parseDate(query.updatedFrom, "updatedFrom");
  const updatedTo = parseDate(query.updatedTo, "updatedTo", true);
  if (
    (createdFrom && createdTo && createdFrom >= createdTo) ||
    (updatedFrom && updatedTo && updatedFrom >= updatedTo)
  ) {
    throw new SupportTicketError("A date range start must be before its end.");
  }

  return {
    page,
    pageSize,
    sortBy,
    sortDirection,
    orderBy: [sortFields[sortBy], { id: "asc" }],
    where: {
      ...(parseQueryText(query.search, "search")
        ? {
            OR: [
              { ticketNumber: { contains: query.search.trim(), mode: "insensitive" } },
              { subject: { contains: query.search.trim(), mode: "insensitive" } },
              {
                organisation: {
                  name: { contains: query.search.trim(), mode: "insensitive" },
                },
              },
              {
                requester: {
                  OR: [
                    { name: { contains: query.search.trim(), mode: "insensitive" } },
                    { email: { contains: query.search.trim(), mode: "insensitive" } },
                  ],
                },
              },
            ],
          }
        : {}),
      ...(parseQueryText(query.organisationId, "organisationId", 64)
        ? { organisationId: query.organisationId.trim() }
        : {}),
      ...(parseQueryText(query.requesterId, "requesterId", 64)
        ? { requesterId: query.requesterId.trim() }
        : {}),
      ...(category ? { category } : {}),
      ...(view === "unassigned" ? { assignedAdminId: null } : {}),
      ...(view === "high-priority" ? { priority: { in: ["HIGH", "URGENT"] } } : {}),
      ...(view === "assigned-to-me" ? { assignedAdminId: adminId } : {}),
      ...(view === "resolved" ? { status: "RESOLVED" } : {}),
      ...(priority ? { priority } : {}),
      ...(status ? { status } : {}),
      ...(assignedAdminFilter !== undefined
        ? { assignedAdminId: assignedAdminFilter }
        : {}),
      ...(createdFrom || createdTo
        ? { createdAt: { ...(createdFrom ? { gte: createdFrom } : {}), ...(createdTo ? { lt: createdTo } : {}) } }
        : {}),
      ...(updatedFrom || updatedTo
        ? { updatedAt: { ...(updatedFrom ? { gte: updatedFrom } : {}), ...(updatedTo ? { lt: updatedTo } : {}) } }
        : {}),
    },
  };
};

export const isPlatformAdminEligibleForSupport = (admin) =>
  Boolean(
    admin?.isActive &&
      admin?.mfaEnabled &&
      (String(admin.role || "").toUpperCase() === "PLATFORM_ADMIN" ||
        getPlatformAdminPermissions(admin).includes("support.manage")),
  );

export const canPlatformAdminReadSupport = (admin) =>
  Boolean(
    admin &&
      (String(admin.role || "").toUpperCase() === "PLATFORM_ADMIN" ||
        getPlatformAdminPermissions(admin).includes("support.read") ||
        getPlatformAdminPermissions(admin).includes("support.manage")),
  );

export const canTransitionSupportTicket = (currentStatus, nextStatus) =>
  Boolean(STATUS_TRANSITIONS[currentStatus]?.includes(nextStatus));

export const createSupportTicketNumber = (now = new Date()) =>
  `AC-${now.getUTCFullYear()}-${randomBytes(8).toString("hex").toUpperCase()}`;

export const getSafePlatformAdmin = (admin) =>
  admin
    ? {
        id: admin.id,
        name: admin.displayName || admin.email,
        displayName: admin.displayName || null,
        email: admin.email,
      }
    : null;
