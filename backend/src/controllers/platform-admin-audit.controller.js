import prisma from "../config/prisma.js";

const PAGE_SIZE_DEFAULT = 25;
const PAGE_SIZE_MAX = 100;
const PAGE_MAX = 10_000;
const TEXT_MAX = 120;
const ID_MAX = 128;
const CATEGORY_LABELS = Object.freeze({
  authentication: "Platform Admin authentication",
  organisations: "Organisation management",
  business_users: "Business Users",
  subscription_plans: "Subscription plans",
  subscriptions: "Subscriptions",
  platform_billing: "Platform billing and payments",
  business_collections: "Business collections",
  invoices: "Invoice activities",
  platform_settings: "Platform settings",
  admin_security: "Admin profile and security",
  other: "Other recorded activity",
});
const CATEGORY_TERMS = Object.freeze({
  authentication: ["AUTH", "LOGIN", "MFA", "RECOVERY"],
  subscription_plans: ["SUBSCRIPTION_PLAN", "CUSTOMER_SUBSCRIPTION_PLAN"],
  business_users: ["BUSINESS_USER", "USER"],
  business_collections: ["RECEIPT", "COLLECTION", "CUSTOMER_SUBSCRIPTION_PAYMENT"],
  invoices: ["INVOICE"],
  platform_billing: ["BILLING", "PAYMENT"],
  subscriptions: ["SUBSCRIPTION"],
  organisations: ["ORGANISATION", "ORGANIZATION"],
  platform_settings: ["SETTING"],
  admin_security: ["PROFILE", "SECURITY"],
});
const ENTITY_DELEGATES = Object.freeze({
  ORGANISATION: "organisation",
  ORGANIZATION: "organisation",
  BUSINESS_USER: "user",
  USER: "user",
  SUBSCRIPTION: "subscription",
  BILLING_INVOICE: "billingInvoice",
  BILLING_PAYMENT: "billingPayment",
  INVOICE: "invoice",
  RECEIPT: "receipt",
  RECEIPT_ALLOCATION: "receiptAllocation",
  CREDIT_ADJUSTMENT: "creditAdjustment",
  CUSTOMER: "customer",
  CUSTOMER_SUBSCRIPTION: "customerSubscription",
  CUSTOMER_SUBSCRIPTION_INVOICE: "customerSubscriptionInvoice",
  CUSTOMER_SUBSCRIPTION_PAYMENT: "customerSubscriptionPayment",
  CUSTOMER_SUBSCRIPTION_RECEIPT: "customerSubscriptionReceipt",
  CUSTOMER_SUBSCRIPTION_PLAN: "customerSubscriptionPlan",
});
const SAFE_METADATA_FIELDS = new Set([
  "active",
  "changedFields",
  "currency",
  "errorCode",
  "eventType",
  "limitsProposalStatus",
  "limitsStatus",
  "planCode",
  "pricingProposalStatus",
  "pricingStatus",
  "previousStatus",
  "status",
]);

export class PlatformAuditError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "PlatformAuditError";
    this.status = status;
  }
}

const hasControlCharacters = (value) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

const parseText = (value, field, maximum = TEXT_MAX) => {
  if (value === undefined || value === "") return "";
  if (
    typeof value !== "string" ||
    value.length > maximum ||
    hasControlCharacters(value)
  ) {
    throw new PlatformAuditError(`${field} is invalid.`);
  }
  return value.trim();
};

const parsePositiveInteger = (value, field, fallback, maximum) => {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new PlatformAuditError(`${field} must be a positive integer.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new PlatformAuditError(`${field} is outside the supported range.`);
  }
  return parsed;
};

const parseDate = (value, field, endExclusive = false) => {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new PlatformAuditError(`${field} must use YYYY-MM-DD format.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new PlatformAuditError(`${field} is not a valid date.`);
  }
  if (endExclusive) date.setUTCDate(date.getUTCDate() + 1);
  return date;
};

const parseFilters = (query = {}) => {
  const page = parsePositiveInteger(query.page, "page", 1, PAGE_MAX);
  const pageSize = parsePositiveInteger(
    query.pageSize,
    "pageSize",
    PAGE_SIZE_DEFAULT,
    PAGE_SIZE_MAX,
  );
  const dateFrom = parseDate(query.dateFrom, "dateFrom");
  const dateTo = parseDate(query.dateTo, "dateTo", true);
  if (dateFrom && dateTo && dateFrom >= dateTo) {
    throw new PlatformAuditError("dateFrom must be earlier than or equal to dateTo.");
  }

  const category = parseText(query.category, "category", 40);
  const outcome = parseText(query.outcome, "outcome", 30).toUpperCase();
  const actorRole = parseText(query.actorRole, "actorRole", 48).toUpperCase();
  if (category && !Object.hasOwn(CATEGORY_LABELS, category)) {
    throw new PlatformAuditError("category is not supported.");
  }
  if (outcome && !["SUCCESS", "FAILURE", "NOT_RECORDED"].includes(outcome)) {
    throw new PlatformAuditError("outcome is not supported.");
  }

  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    search: parseText(query.search, "search"),
    actor: parseText(query.actor, "actor"),
    action: parseText(query.action, "action"),
    entityReference: parseText(query.entityReference, "entityReference", ID_MAX),
    entityType: parseText(query.entityType, "entityType", 80),
    organisationId: parseText(query.organisationId, "organisationId", ID_MAX),
    actorRole,
    category,
    outcome,
    dateFrom,
    dateTo,
  };
};

const normalizeEntityType = (value) =>
  String(value || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");

const getEntityDelegate = (value) => {
  const normalized = normalizeEntityType(value);
  return Object.entries(ENTITY_DELEGATES)
    .find(([entityType]) => normalizeEntityType(entityType) === normalized)?.[1] || null;
};

export const classifyAuditEvent = ({ action, entityType }) => {
  const normalizedAction = String(action || "").toUpperCase();
  const normalizedType = normalizeEntityType(entityType);
  const combined = `${normalizedAction} ${normalizedType}`;

  if (/(AUTH|LOGIN|MFA|RECOVERY)/.test(combined)) return "authentication";
  if (/SUBSCRIPTIONPLAN/.test(normalizedType) || /SUBSCRIPTION_PLAN/.test(normalizedAction)) {
    return "subscription_plans";
  }
  if (/(BUSINESSUSER|^USER$)/.test(normalizedType)) return "business_users";
  if (/(RECEIPT|COLLECTION|CUSTOMERSUBSCRIPTIONPAYMENT)/.test(combined)) {
    return "business_collections";
  }
  if (/INVOICE/.test(combined)) return "invoices";
  if (/(BILLING|BILLINGPAYMENT|PAYMENT)/.test(combined)) return "platform_billing";
  if (/SUBSCRIPTION/.test(normalizedType) || /SUBSCRIPTION/.test(normalizedAction)) {
    return "subscriptions";
  }
  if (/(ORGANISATION|ORGANIZATION)/.test(combined)) return "organisations";
  if (/SETTING/.test(combined)) return "platform_settings";
  if (/(PROFILE|SECURITY)/.test(combined)) return "admin_security";
  return "other";
};

const outcomeFor = (action) => {
  const code = String(action || "").toUpperCase();
  if (/(?:_FAILED|_REJECTED)$/.test(code)) return "FAILURE";
  if (/(?:_SUCCEEDED|_SUCCESS)$/.test(code)) return "SUCCESS";
  return "NOT_RECORDED";
};

const containsInsensitive = (value) => ({ contains: value, mode: "insensitive" });

const categoryCondition = (category) => {
  if (!category) return null;
  const categoryIds = Object.keys(CATEGORY_TERMS);
  const conditions = categoryIds.map((id) => ({
    OR: CATEGORY_TERMS[id].map((term) => ({
      OR: [
        { action: containsInsensitive(term) },
        { entityType: containsInsensitive(term) },
      ],
    })),
  }));
  const terms = CATEGORY_TERMS[category];
  if (!terms) return { NOT: { OR: conditions } };
  const index = categoryIds.indexOf(category);
  const ownCondition = {
    OR: terms.map((term) => ({
      OR: [
        { action: containsInsensitive(term) },
        { entityType: containsInsensitive(term) },
      ],
    })),
  };
  return index > 0
    ? { AND: [ownCondition, { NOT: { OR: conditions.slice(0, index) } }] }
    : ownCondition;
};

const outcomeCondition = (outcome) => {
  if (!outcome) return null;
  const success = {
    OR: [
      { action: { endsWith: "_SUCCEEDED", mode: "insensitive" } },
      { action: { endsWith: "_SUCCESS", mode: "insensitive" } },
    ],
  };
  const failure = {
    OR: [
      { action: { endsWith: "_FAILED", mode: "insensitive" } },
      { action: { endsWith: "_REJECTED", mode: "insensitive" } },
    ],
  };
  if (outcome === "SUCCESS") return success;
  if (outcome === "FAILURE") return failure;
  return { NOT: { OR: [success, failure] } };
};

const entityTypeCondition = (type) => ({ equals: type, mode: "insensitive" });

const modelIdsForOrganisation = async (db, organisationId) => {
  const mappings = new Map();
  const models = new Set(Object.values(ENTITY_DELEGATES).filter((name) => name !== "organisation"));
  const results = await Promise.all([...models].map(async (modelName) => {
    const model = db[modelName];
    if (!model || typeof model.findMany !== "function") return [modelName, []];
    const rows = await model.findMany({
      where: { organisationId },
      select: { id: true },
    });
    return [modelName, rows.map((row) => row.id)];
  }));
  for (const [modelName, ids] of results) mappings.set(modelName, ids);
  return mappings;
};

const platformOrganisationConditions = async (db, organisationId) => {
  const idsByModel = await modelIdsForOrganisation(db, organisationId);
  const conditions = [{
    entityType: entityTypeCondition("ORGANISATION"),
    entityId: organisationId,
  }];
  for (const [entityType, modelName] of Object.entries(ENTITY_DELEGATES)) {
    if (modelName === "organisation") continue;
    const ids = idsByModel.get(modelName) || [];
    if (!ids.length) continue;
    conditions.push({
      entityType: entityTypeCondition(entityType),
      entityId: { in: ids },
    });
  }
  return conditions;
};

const actorLookup = async (db, filters) => {
  const text = filters.actor || filters.search;
  if (!text && !filters.actorRole) return null;
  if (filters.actorRole === "SYSTEM") return { platformAdminIds: [], userIds: [], systemOnly: true };

  const search = text
    ? { OR: [{ name: containsInsensitive(text) }, { email: containsInsensitive(text) }] }
    : null;
  const platformWhere = [];
  const userWhere = [];
  if (filters.actorRole) {
    platformWhere.push({ role: { equals: filters.actorRole, mode: "insensitive" } });
    userWhere.push({ role: { equals: filters.actorRole, mode: "insensitive" } });
  }
  if (filters.organisationId) {
    userWhere.push({ organisationId: filters.organisationId });
  }
  if (search) {
    platformWhere.push({ email: containsInsensitive(text) });
    userWhere.push(search);
  }

  const [platformAdmins, users] = await Promise.all([
    db.platformAdmin.findMany({
      where: platformWhere.length ? { AND: platformWhere } : {},
      select: { id: true },
    }),
    db.user.findMany({
      where: userWhere.length ? { AND: userWhere } : {},
      select: { id: true },
    }),
  ]);
  return {
    platformAdminIds: platformAdmins.map(({ id }) => id),
    userIds: users.map(({ id }) => id),
    systemOnly: false,
  };
};

const makeWhere = (filters, source, actorMatches, orgConditions) => {
  const conditions = [];
  if (filters.dateFrom || filters.dateTo) {
    conditions.push({
      createdAt: {
        ...(filters.dateFrom ? { gte: filters.dateFrom } : {}),
        ...(filters.dateTo ? { lt: filters.dateTo } : {}),
      },
    });
  }
  if (filters.action) conditions.push({ action: containsInsensitive(filters.action) });
  if (filters.entityReference) {
    conditions.push({ entityId: containsInsensitive(filters.entityReference) });
  }
  if (filters.entityType) conditions.push({ entityType: containsInsensitive(filters.entityType) });
  const category = categoryCondition(filters.category);
  if (category) conditions.push(category);
  const outcome = outcomeCondition(filters.outcome);
  if (outcome) conditions.push(outcome);

  if (filters.organisationId) {
    if (source === "business") {
      conditions.push({ organisationId: filters.organisationId });
    } else {
      conditions.push({ OR: orgConditions || [] });
    }
  }
  if (actorMatches?.systemOnly) {
    conditions.push(source === "business"
      ? (filters.actor ? { actorUserId: { in: [] } } : { actorUserId: null })
      : { platformAdminId: { in: [] } });
    if (filters.search && source === "business") {
      conditions.push({
        OR: [
          { action: containsInsensitive(filters.search) },
          { entityId: containsInsensitive(filters.search) },
        ],
      });
    }
  } else if (actorMatches) {
    const ids = source === "business"
      ? actorMatches.userIds
      : actorMatches.platformAdminIds;
    if (filters.actor) conditions.push(source === "business"
      ? { actorUserId: { in: ids } }
      : { platformAdminId: { in: ids } });
    else if (filters.actorRole) conditions.push(source === "business"
      ? { actorUserId: { in: ids } }
      : { platformAdminId: { in: ids } });
    if (filters.search) {
      const actorCondition = source === "business"
        ? { actorUserId: { in: actorMatches.userIds } }
        : { platformAdminId: { in: actorMatches.platformAdminIds } };
      conditions.push({
        OR: [
          { action: containsInsensitive(filters.search) },
          { entityId: containsInsensitive(filters.search) },
          ...(ids.length || !actorMatches.systemOnly ? [actorCondition] : []),
        ],
      });
    }
  } else if (filters.search) {
    conditions.push({
      OR: [
        { action: containsInsensitive(filters.search) },
        { entityId: containsInsensitive(filters.search) },
      ],
    });
  }

  return conditions.length ? { AND: conditions } : {};
};

const safeCode = (value) => {
  if (typeof value !== "string") return null;
  const code = value.trim().slice(0, 80);
  return /^[A-Za-z0-9_.:-]+$/.test(code) ? code : null;
};

const safeReference = (value) => {
  if (typeof value !== "string" || !value) return null;
  if (value.length > ID_MAX || hasControlCharacters(value)) return null;
  if (
    value.includes("@") ||
    /^\+?[\d\s().-]{8,}$/.test(value) ||
    /^(?:Bearer\s+)?[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/i.test(value) ||
    /^(?:sk|rzp)_live_[A-Za-z0-9]+$/i.test(value)
  ) return "[redacted]";
  return value;
};

const safeMetadataValue = (key, value) => {
  if (key === "active") return typeof value === "boolean" ? value : undefined;
  if (key === "changedFields" && Array.isArray(value)) {
    return value
      .filter((entry) =>
        typeof entry === "string" &&
        /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(entry) &&
        !/(password|token|secret|credential|otp|mfa|recovery|card|cvv|email|phone|address)/i.test(entry),
      )
      .slice(0, 20);
  }
  if (typeof value !== "string") return undefined;
  const code = safeCode(value);
  if (!code) return undefined;
  if (key === "currency" && !/^[A-Za-z]{3}$/.test(code)) return undefined;
  return code;
};

export const sanitizeAuditMetadata = (metadata) => {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return {};
  const safe = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (!SAFE_METADATA_FIELDS.has(key)) continue;
    const sanitized = safeMetadataValue(key, value);
    if (sanitized !== undefined) safe[key] = sanitized;
  }
  return safe;
};

const shapeAuditEvent = (event, source, actor, organisation) => {
  const category = classifyAuditEvent(event);
  return {
    id: `${source}:${event.id}`,
    source,
    sourceLabel: source === "PLATFORM_ADMIN" ? "Platform Admin" : "Organisation activity",
    createdAt: event.createdAt,
    actorName: actor?.name || (source === "PLATFORM_ADMIN"
      ? "Platform Admin"
      : event.actorUserId ? "Unavailable" : "System / unavailable"),
    actorEmail: actor?.email || null,
    actorRole: actor?.role || (source === "PLATFORM_ADMIN" ? "PLATFORM_ADMIN" : event.actorUserId ? "Not recorded" : "SYSTEM"),
    actorRoleIsCurrent: Boolean(actor?.role),
    organisation: organisation?.id
      ? { id: organisation.id, name: organisation.name }
      : null,
    action: safeCode(event.action) || "UNKNOWN_ACTION",
    entityType: safeCode(event.entityType) || "UNKNOWN_ENTITY",
    entityReference: safeReference(event.entityId),
    outcome: outcomeFor(event.action),
    category,
    categoryLabel: CATEGORY_LABELS[category],
    ...(event.metadata !== undefined
      ? { metadata: sanitizeAuditMetadata(event.metadata) }
      : {}),
  };
};

const compareEvents = (left, right) =>
  new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime() ||
  right.id.localeCompare(left.id);

const resolveBusinessActors = async (db, events) => {
  const ids = [...new Set(events.map((event) => event.actorUserId).filter(Boolean))];
  if (!ids.length) return new Map();
  const users = await db.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, email: true, role: true, organisationId: true },
  });
  return new Map(users.map((user) => [user.id, user]));
};

const resolvePlatformOrganisations = async (db, events) => {
  const groups = new Map();
  for (const event of events) {
    const delegate = getEntityDelegate(event.entityType);
    if (!delegate) continue;
    const ids = groups.get(delegate) || new Set();
    if (event.entityId) ids.add(event.entityId);
    groups.set(delegate, ids);
  }

  const records = [];
  await Promise.all([...groups.entries()].map(async ([delegate, ids]) => {
    if (!ids.size) return;
    const model = db[delegate];
    if (!model || typeof model.findMany !== "function") return;
    const select = delegate === "organisation"
      ? { id: true, name: true }
      : { id: true, organisationId: true };
    const rows = await model.findMany({
      where: { id: { in: [...ids] } },
      select,
    });
    rows.forEach((row) => records.push({ delegate, ...row }));
  }));

  const organisationIds = [...new Set(records
    .map((record) => record.delegate === "organisation" ? record.id : record.organisationId)
    .filter(Boolean))];
  const organisations = organisationIds.length
    ? await db.organisation.findMany({
        where: { id: { in: organisationIds } },
        select: { id: true, name: true },
      })
    : [];
  const organisationById = new Map(organisations.map((organisation) => [organisation.id, organisation]));
  const result = new Map();
  for (const record of records) {
    const organisationId = record.delegate === "organisation" ? record.id : record.organisationId;
    const organisation = organisationById.get(organisationId);
    if (organisation) result.set(`${record.delegate}:${record.id}`, organisation);
  }
  return result;
};

const organisationForPlatformEvent = (event, organisations) => {
  const delegate = getEntityDelegate(event.entityType);
  return delegate ? organisations.get(`${delegate}:${event.entityId}`) || null : null;
};

const createDetailsActor = async (db, event, source) => {
  if (source === "PLATFORM_ADMIN") {
    return event.platformAdmin
      ? { name: "Platform Admin", email: event.platformAdmin.email, role: event.platformAdmin.role }
      : null;
  }
  if (!event.actorUserId) return null;
  const actor = await db.user.findUnique({
    where: { id: event.actorUserId },
    select: { id: true, name: true, email: true, role: true, organisationId: true },
  });
  return actor?.organisationId === event.organisationId ? actor : null;
};

const sendFailure = (res, error, context) => {
  if (error instanceof PlatformAuditError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  console.error(`${context} failed:`, error?.name || "Error");
  return res.status(500).json({
    success: false,
    message: "Unable to load platform audit records.",
  });
};

export const createPlatformAdminAuditController = ({ db = prisma, clock = () => new Date() } = {}) => {
  const listAuditLogs = async (req, res) => {
    try {
      const filters = parseFilters(req.query || {});
      const [actorMatches, orgConditions] = await Promise.all([
        actorLookup(db, filters),
        filters.organisationId
          ? platformOrganisationConditions(db, filters.organisationId)
          : Promise.resolve(null),
      ]);
      const platformWhere = makeWhere(filters, "platform", actorMatches, orgConditions);
      const businessWhere = makeWhere(filters, "business", actorMatches, orgConditions);
      const take = filters.skip + filters.pageSize;
      const [platformEvents, businessEvents, platformTotal, businessTotal] =
        await Promise.all([
          db.platformAuditLog.findMany({
            where: platformWhere,
            select: {
              id: true,
              platformAdminId: true,
              action: true,
              entityType: true,
              entityId: true,
              metadata: true,
              createdAt: true,
              platformAdmin: { select: { email: true, role: true } },
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take,
          }),
          db.auditLog.findMany({
            where: businessWhere,
            select: {
              id: true,
              organisationId: true,
              actorUserId: true,
              action: true,
              entityType: true,
              entityId: true,
              metadata: true,
              createdAt: true,
              organisation: { select: { id: true, name: true } },
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take,
          }),
          db.platformAuditLog.count({ where: platformWhere }),
          db.auditLog.count({ where: businessWhere }),
        ]);
      const [actors, organisations] = await Promise.all([
        resolveBusinessActors(db, businessEvents),
        resolvePlatformOrganisations(db, platformEvents),
      ]);
      const events = [
        ...platformEvents.map((event) => shapeAuditEvent(
          event,
          "PLATFORM_ADMIN",
          event.platformAdmin
            ? { name: "Platform Admin", email: event.platformAdmin.email, role: event.platformAdmin.role }
            : null,
          organisationForPlatformEvent(event, organisations),
        )),
        ...businessEvents.map((event) => {
          const actor = actors.get(event.actorUserId);
          const scopedActor = actor?.organisationId === event.organisationId ? actor : null;
          return shapeAuditEvent(
            event,
            "ORGANISATION",
            scopedActor,
            event.organisation,
          );
        }),
      ].sort(compareEvents);
      const total = platformTotal + businessTotal;
      return res.status(200).json({
        success: true,
        events: events.slice(filters.skip, filters.skip + filters.pageSize),
        pagination: {
          page: filters.page,
          pageSize: filters.pageSize,
          total,
          totalPages: Math.ceil(total / filters.pageSize),
        },
      });
    } catch (error) {
      return sendFailure(res, error, "Platform audit list");
    }
  };

  const getAuditEvent = async (req, res) => {
    try {
      const id = parseText(req.params?.eventId, "eventId", ID_MAX + 16);
      const match = /^(PLATFORM_ADMIN|ORGANISATION):([A-Za-z0-9_-]{1,128})$/.exec(id);
      if (!match) throw new PlatformAuditError("eventId is invalid.");
      const [, source, eventId] = match;
      if (source === "PLATFORM_ADMIN") {
        const event = await db.platformAuditLog.findUnique({
          where: { id: eventId },
          select: {
            id: true,
            platformAdminId: true,
            action: true,
            entityType: true,
            entityId: true,
            metadata: true,
            createdAt: true,
            platformAdmin: { select: { email: true, role: true } },
          },
        });
        if (!event) return res.status(404).json({ success: false, message: "Audit event was not found." });
        const organisations = await resolvePlatformOrganisations(db, [event]);
        const shaped = shapeAuditEvent(
          event,
          source,
          event.platformAdmin
            ? { name: "Platform Admin", email: event.platformAdmin.email, role: event.platformAdmin.role }
            : null,
          organisationForPlatformEvent(event, organisations),
        );
        return res.status(200).json({ success: true, event: shaped });
      }

      const event = await db.auditLog.findUnique({
        where: { id: eventId },
        select: {
          id: true,
          organisationId: true,
          actorUserId: true,
          action: true,
          entityType: true,
          entityId: true,
          metadata: true,
          createdAt: true,
          organisation: { select: { id: true, name: true } },
        },
      });
      if (!event) return res.status(404).json({ success: false, message: "Audit event was not found." });
      const actor = await createDetailsActor(db, event, source);
      return res.status(200).json({
        success: true,
        event: shapeAuditEvent(event, source, actor, event.organisation),
      });
    } catch (error) {
      return sendFailure(res, error, "Platform audit details");
    }
  };

  const getAuditFilterOptions = async (_req, res) => {
    try {
      const [platformGroups, businessGroups, organisations, platformRoles, userRoles] =
        await Promise.all([
          db.platformAuditLog.groupBy({ by: ["action", "entityType"] }),
          db.auditLog.groupBy({ by: ["action", "entityType"] }),
          db.organisation.findMany({
            select: { id: true, name: true },
            orderBy: [{ name: "asc" }, { id: "asc" }],
          }),
          db.platformAdmin.groupBy({ by: ["role"] }),
          db.user.groupBy({ by: ["role"] }),
        ]);
      const groups = [...platformGroups, ...businessGroups];
      const categories = [...new Set(groups.map(classifyAuditEvent))]
        .sort()
        .map((id) => ({ id, label: CATEGORY_LABELS[id] }));
      const outcomes = [...new Set(groups.map((event) => outcomeFor(event.action)))].sort();
      const actions = [...new Set(groups.map((event) => safeCode(event.action)).filter(Boolean))].sort();
      const entityTypes = [...new Set(groups.map((event) => safeCode(event.entityType)).filter(Boolean))].sort();
      const actorRoles = [...new Set([
        ...platformRoles.map(({ role }) => safeCode(role)),
        ...userRoles.map(({ role }) => safeCode(role)),
      ].filter(Boolean))].sort();
      return res.status(200).json({
        success: true,
        filterOptions: {
          categories,
          outcomes,
          actions,
          entityTypes,
          actorRoles,
          organisations,
        },
      });
    } catch (error) {
      return sendFailure(res, error, "Platform audit filter options");
    }
  };

  const getAuditSummary = async (_req, res) => {
    try {
      const now = clock();
      const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const [platformTotal, businessTotal, platformRecent, businessRecent] =
        await Promise.all([
          db.platformAuditLog.count(),
          db.auditLog.count(),
          db.platformAuditLog.count({ where: { createdAt: { gte: since } } }),
          db.auditLog.count({ where: { createdAt: { gte: since } } }),
        ]);
      return res.status(200).json({
        success: true,
        summary: {
          totalEvents: platformTotal + businessTotal,
          platformAdminEvents: platformTotal,
          organisationEvents: businessTotal,
          last24Hours: platformRecent + businessRecent,
          asOf: now,
        },
      });
    } catch (error) {
      return sendFailure(res, error, "Platform audit summary");
    }
  };

  return { listAuditLogs, getAuditEvent, getAuditFilterOptions, getAuditSummary };
};

export const {
  listAuditLogs,
  getAuditEvent,
  getAuditFilterOptions,
  getAuditSummary,
} = createPlatformAdminAuditController();
