import prisma from "../config/prisma.js";
import { writePlatformAuditLog } from "../services/platform-admin-audit.service.js";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
const MAX_SEARCH_LENGTH = 120;
const MAX_SUSPENSION_REASON_LENGTH = 500;
const ORGANISATION_STATUS = new Set(["ACTIVE", "SUSPENDED"]);
const hasControlCharacters = (value) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });
const replaceControlCharacters = (value) =>
  Array.from(value, (character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f ? " " : character;
  }).join("");

export class PlatformOrganisationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "PlatformOrganisationError";
    this.status = status;
  }
}

const parsePositiveInteger = (value, field, fallback, maximum) => {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new PlatformOrganisationError(`${field} must be a positive integer.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new PlatformOrganisationError(`${field} is outside the supported range.`);
  }
  return parsed;
};

const parseDateFilter = (value, field, inclusiveEnd = false) => {
  if (value === undefined || value === "") return undefined;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    throw new PlatformOrganisationError(`${field} must use YYYY-MM-DD format.`);
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new PlatformOrganisationError(`${field} is not a valid date.`);
  }
  if (inclusiveEnd) date.setUTCDate(date.getUTCDate() + 1);
  return date;
};

const parseOrganisationFilters = (query) => {
  const page = parsePositiveInteger(query.page, "page", 1, 1_000_000);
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
    throw new PlatformOrganisationError(
      `search must be ${MAX_SEARCH_LENGTH} characters or fewer.`,
    );
  }

  const status = query.status === undefined || query.status === ""
    ? undefined
    : query.status;
  if (status !== undefined && !ORGANISATION_STATUS.has(status)) {
    throw new PlatformOrganisationError("status must be ACTIVE or SUSPENDED.");
  }

  const registeredFrom = parseDateFilter(query.registeredFrom, "registeredFrom");
  const registeredTo = parseDateFilter(query.registeredTo, "registeredTo", true);
  if (registeredFrom && registeredTo && registeredFrom >= registeredTo) {
    throw new PlatformOrganisationError(
      "registeredFrom must be on or before registeredTo.",
    );
  }

  const createdAt = {};
  if (registeredFrom) createdAt.gte = registeredFrom;
  if (registeredTo) createdAt.lt = registeredTo;

  const where = {
    ...(status ? { status } : {}),
    ...(Object.keys(createdAt).length ? { createdAt } : {}),
    ...(search.trim()
      ? {
          OR: [
            { name: { contains: search.trim(), mode: "insensitive" } },
            { id: { contains: search.trim(), mode: "insensitive" } },
            {
              settings: {
                is: {
                  businessEmail: {
                    contains: search.trim(),
                    mode: "insensitive",
                  },
                },
              },
            },
            {
              users: {
                some: {
                  email: { contains: search.trim(), mode: "insensitive" },
                },
              },
            },
          ],
        }
      : {}),
  };

  return { page, pageSize, where };
};

const parseReason = (body, { required }) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new PlatformOrganisationError("A JSON object is required.");
  }
  const keys = Object.keys(body);
  if (keys.some((key) => key !== "reason")) {
    throw new PlatformOrganisationError("Only the reason field is supported.");
  }
  if (body.reason === undefined && !required) return null;
  if (typeof body.reason !== "string") {
    throw new PlatformOrganisationError("reason must be a string.");
  }
  const reason = replaceControlCharacters(body.reason).trim();
  if (reason.length > MAX_SUSPENSION_REASON_LENGTH) {
    throw new PlatformOrganisationError(
      `reason must be ${MAX_SUSPENSION_REASON_LENGTH} characters or fewer.`,
    );
  }
  if (required && !reason) {
    throw new PlatformOrganisationError("A suspension reason is required.");
  }
  return reason || null;
};

const sendFailure = (res, error) => {
  if (error instanceof PlatformOrganisationError) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
    });
  }
  console.error("Platform organisation request failed:", error.code || error.name);
  return res.status(500).json({
    success: false,
    message: "Unable to process the organisation request.",
  });
};

const hasOrganisation = (db, id) =>
  db.organisation.findUnique({
    where: { id },
    select: { id: true },
  });

const organisationSummarySelect = {
  id: true,
  name: true,
  status: true,
  suspendedAt: true,
  suspensionReason: true,
  createdAt: true,
  updatedAt: true,
  settings: {
    select: {
      legalName: true,
      businessEmail: true,
    },
  },
  _count: {
    select: {
      users: true,
      customers: true,
      subscriptions: true,
    },
  },
};

const subscriptionSelect = {
  id: true,
  status: true,
  billingCycle: true,
  startsAt: true,
  endsAt: true,
  cancelledAt: true,
  billingAmount: true,
  currency: true,
  createdAt: true,
  autoRenew: true,
  plan: {
    select: {
      id: true,
      code: true,
      name: true,
      currency: true,
      monthlyPrice: true,
      yearlyPrice: true,
      isActive: true,
    },
  },
};

export const createPlatformAdminOrganisationsController = ({
  db = prisma,
  now = () => new Date(),
} = {}) => ({
  listOrganisations: async (req, res) => {
    try {
      const { page, pageSize, where } = parseOrganisationFilters(req.query || {});
      const skip = (page - 1) * pageSize;
      if (!Number.isSafeInteger(skip)) {
        throw new PlatformOrganisationError("page is outside the supported range.");
      }

      const [organisations, total, statusGroups] = await Promise.all([
        db.organisation.findMany({
          where,
          select: organisationSummarySelect,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip,
          take: pageSize,
        }),
        db.organisation.count({ where }),
        db.organisation.groupBy({
          by: ["status"],
          _count: { _all: true },
        }),
      ]);
      const overview = {
        total: statusGroups.reduce((sum, group) => sum + group._count._all, 0),
        active: statusGroups.find((group) => group.status === "ACTIVE")?._count._all || 0,
        suspended: statusGroups.find((group) => group.status === "SUSPENDED")?._count._all || 0,
      };

      return res.status(200).json({
        success: true,
        organisations,
        overview,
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

  getOrganisation: async (req, res) => {
    try {
      const organisation = await db.organisation.findUnique({
        where: { id: req.params.organisationId },
        select: {
          id: true,
          name: true,
          status: true,
          suspendedAt: true,
          suspensionReason: true,
          createdAt: true,
          updatedAt: true,
          settings: {
            select: {
              legalName: true,
              gstin: true,
              taxDetails: true,
              businessEmail: true,
              businessPhone: true,
              website: true,
              registeredAddress: true,
              businessAddress: true,
              currency: true,
              fiscalYear: true,
              paymentTerms: true,
              escalationEnabled: true,
              escalationDays: true,
              primaryColor: true,
              secondaryColor: true,
              sidebarColor: true,
              themeMode: true,
              setupComplete: true,
              createdAt: true,
              updatedAt: true,
            },
          },
          _count: {
            select: {
              users: true,
              customers: true,
              subscriptions: true,
            },
          },
        },
      });
      if (!organisation) {
        throw new PlatformOrganisationError("Organisation not found.", 404);
      }
      return res.status(200).json({ success: true, organisation });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  getOrganisationUsers: async (req, res) => {
    try {
      const { page, pageSize } = parseOrganisationFilters({
        page: req.query?.page,
        pageSize: req.query?.pageSize,
      });
      const organisationId = req.params.organisationId;
      if (!(await hasOrganisation(db, organisationId))) {
        throw new PlatformOrganisationError("Organisation not found.", 404);
      }

      const where = { organisationId };
      const [users, total, primaryAdministrator] = await Promise.all([
        db.user.findMany({
          where,
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            createdAt: true,
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        db.user.count({ where }),
        db.user.findFirst({
          where: {
            organisationId,
            isActive: true,
            role: { in: ["OWNER", "ADMIN"] },
          },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            createdAt: true,
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        }),
      ]);

      return res.status(200).json({
        success: true,
        primaryAdministrator,
        users: users.map((user) => ({
          ...user,
          isPrimaryAdministrator: user.id === primaryAdministrator?.id,
        })),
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

  getOrganisationSubscription: async (req, res) => {
    try {
      const organisationId = req.params.organisationId;
      if (!(await hasOrganisation(db, organisationId))) {
        throw new PlatformOrganisationError("Organisation not found.", 404);
      }
      const currentTime = now();
      const [currentSubscription, scheduledSubscription, recentSubscriptions] =
        await Promise.all([
          db.subscription.findFirst({
            where: {
              organisationId,
              status: "ACTIVE",
              startsAt: { lte: currentTime },
              OR: [
                { endsAt: null },
                { endsAt: { gt: currentTime } },
                { autoRenew: true },
              ],
            },
            select: subscriptionSelect,
            orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }],
          }),
          db.subscription.findFirst({
            where: {
              organisationId,
              status: "SCHEDULED",
              startsAt: { gt: currentTime },
            },
            select: subscriptionSelect,
            orderBy: [{ startsAt: "asc" }, { createdAt: "asc" }],
          }),
          db.subscription.findMany({
            where: { organisationId },
            select: subscriptionSelect,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 10,
          }),
        ]);
      return res.status(200).json({
        success: true,
        currentSubscription,
        scheduledSubscription,
        recentSubscriptions,
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  getOrganisationActivity: async (req, res) => {
    try {
      const limit = parsePositiveInteger(
        req.query?.limit,
        "limit",
        50,
        MAX_PAGE_SIZE,
      );
      const organisationId = req.params.organisationId;
      const organisation = await db.organisation.findUnique({
        where: { id: organisationId },
        select: { id: true, createdAt: true },
      });
      if (!organisation) {
        throw new PlatformOrganisationError("Organisation not found.", 404);
      }

      const [platformEvents, businessEvents, platformTotal, businessTotal] =
        await Promise.all([
          db.platformAuditLog.findMany({
            where: { entityType: "ORGANISATION", entityId: organisationId },
            select: {
              id: true,
              action: true,
              entityType: true,
              createdAt: true,
              platformAdmin: { select: { email: true } },
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: limit,
          }),
          db.auditLog.findMany({
            where: { organisationId },
            select: {
              id: true,
              action: true,
              entityType: true,
              createdAt: true,
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: limit,
          }),
          db.platformAuditLog.count({
            where: { entityType: "ORGANISATION", entityId: organisationId },
          }),
          db.auditLog.count({ where: { organisationId } }),
        ]);

      const activity = [
        {
          id: `registration-${organisationId}`,
          source: "SYSTEM",
          action: "ORGANISATION_REGISTERED",
          entityType: "ORGANISATION",
          actor: "Registration",
          createdAt: organisation.createdAt,
        },
        ...platformEvents.map((event) => ({
          id: event.id,
          source: "PLATFORM_ADMIN",
          action: event.action,
          entityType: event.entityType,
          actor: event.platformAdmin.email,
          createdAt: event.createdAt,
        })),
        ...businessEvents.map((event) => ({
          id: event.id,
          source: "BUSINESS",
          action: event.action,
          entityType: event.entityType,
          actor: "Organisation user",
          createdAt: event.createdAt,
        })),
      ]
        .sort((left, right) =>
          new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime() ||
          left.source.localeCompare(right.source) ||
          right.id.localeCompare(left.id),
        )
        .slice(0, limit);

      const total = platformTotal + businessTotal + 1;
      return res.status(200).json({
        success: true,
        activity,
        hasMore: total > limit,
        total,
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  suspendOrganisation: async (req, res) => {
    try {
      const reason = parseReason(req.body, { required: true });
      const organisationId = req.params.organisationId;
      const suspendedAt = now();
      const organisation = await db.$transaction(async (tx) => {
        const current = await tx.organisation.findUnique({
          where: { id: organisationId },
          select: { id: true, status: true },
        });
        if (!current) {
          throw new PlatformOrganisationError("Organisation not found.", 404);
        }
        if (current.status !== "ACTIVE") {
          throw new PlatformOrganisationError(
            "Only an active organisation can be suspended.",
            409,
          );
        }

        const updated = await tx.organisation.updateMany({
          where: { id: organisationId, status: "ACTIVE" },
          data: {
            status: "SUSPENDED",
            suspendedAt,
            suspensionReason: reason,
          },
        });
        if (updated.count !== 1) {
          throw new PlatformOrganisationError(
            "Organisation status changed; refresh and try again.",
            409,
          );
        }

        const result = await tx.organisation.findUnique({
          where: { id: organisationId },
          select: {
            id: true,
            name: true,
            status: true,
            suspendedAt: true,
            suspensionReason: true,
          },
        });
        await writePlatformAuditLog(tx, {
          platformAdminId: req.platformAdmin.id,
          action: "ORGANISATION_SUSPENDED",
          entityType: "ORGANISATION",
          entityId: organisationId,
          metadata: {
            previousStatus: current.status,
            status: "SUSPENDED",
            reason,
          },
        });
        return result;
      });

      return res.status(200).json({
        success: true,
        message: "Organisation suspended.",
        organisation,
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  reactivateOrganisation: async (req, res) => {
    try {
      const reason = parseReason(req.body, { required: false });
      const organisationId = req.params.organisationId;
      const organisation = await db.$transaction(async (tx) => {
        const current = await tx.organisation.findUnique({
          where: { id: organisationId },
          select: { id: true, status: true },
        });
        if (!current) {
          throw new PlatformOrganisationError("Organisation not found.", 404);
        }
        if (current.status !== "SUSPENDED") {
          throw new PlatformOrganisationError(
            "Only a suspended organisation can be reactivated.",
            409,
          );
        }

        const updated = await tx.organisation.updateMany({
          where: { id: organisationId, status: "SUSPENDED" },
          data: {
            status: "ACTIVE",
            suspendedAt: null,
            suspensionReason: null,
          },
        });
        if (updated.count !== 1) {
          throw new PlatformOrganisationError(
            "Organisation status changed; refresh and try again.",
            409,
          );
        }

        const result = await tx.organisation.findUnique({
          where: { id: organisationId },
          select: {
            id: true,
            name: true,
            status: true,
            suspendedAt: true,
            suspensionReason: true,
          },
        });
        await writePlatformAuditLog(tx, {
          platformAdminId: req.platformAdmin.id,
          action: "ORGANISATION_REACTIVATED",
          entityType: "ORGANISATION",
          entityId: organisationId,
          metadata: {
            previousStatus: current.status,
            status: "ACTIVE",
            ...(reason ? { reason } : {}),
          },
        });
        return result;
      });

      return res.status(200).json({
        success: true,
        message: "Organisation reactivated.",
        organisation,
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },
});

const controller = createPlatformAdminOrganisationsController();

export const {
  listOrganisations,
  getOrganisation,
  getOrganisationUsers,
  getOrganisationSubscription,
  getOrganisationActivity,
  suspendOrganisation,
  reactivateOrganisation,
} = controller;
