import prisma from "../config/prisma.js";
import { writePlatformAuditLog } from "../services/platform-admin-audit.service.js";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;
const MAX_SEARCH_LENGTH = 120;
const MAX_ORGANISATION_ID_LENGTH = 128;
const MAX_ROLE_LENGTH = 64;
const ADMIN_ROLES = ["OWNER", "ADMIN"];
const USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  createdAt: true,
  organisationId: true,
  organisation: {
    select: {
      id: true,
      name: true,
      status: true,
      createdAt: true,
    },
  },
};

const hasControlCharacters = (value) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

export class PlatformBusinessUserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "PlatformBusinessUserError";
    this.status = status;
  }
}

const parsePositiveInteger = (value, field, fallback, maximum) => {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw new PlatformBusinessUserError(`${field} must be a positive integer.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new PlatformBusinessUserError(
      `${field} is outside the supported range.`,
    );
  }
  return parsed;
};

const parseDateFilter = (value, field, inclusiveEnd = false) => {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new PlatformBusinessUserError(`${field} must use YYYY-MM-DD format.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new PlatformBusinessUserError(`${field} is not a valid date.`);
  }
  if (inclusiveEnd) date.setUTCDate(date.getUTCDate() + 1);
  return date;
};

const parseListQuery = (query = {}) => {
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
    throw new PlatformBusinessUserError(
      `search must be ${MAX_SEARCH_LENGTH} characters or fewer.`,
    );
  }

  const organisationId =
    query.organisationId === undefined || query.organisationId === ""
      ? undefined
      : query.organisationId;
  if (
    organisationId !== undefined &&
    (typeof organisationId !== "string" ||
      organisationId.length > MAX_ORGANISATION_ID_LENGTH ||
      hasControlCharacters(organisationId))
  ) {
    throw new PlatformBusinessUserError("organisationId is invalid.");
  }

  const role =
    query.role === undefined || query.role === "" ? undefined : query.role;
  if (
    role !== undefined &&
    (typeof role !== "string" ||
      role.length > MAX_ROLE_LENGTH ||
      !/^[A-Z][A-Z0-9_]*$/.test(role))
  ) {
    throw new PlatformBusinessUserError("role is invalid.");
  }

  const status =
    query.status === undefined || query.status === "" ? undefined : query.status;
  if (status !== undefined && !["ACTIVE", "INACTIVE"].includes(status)) {
    throw new PlatformBusinessUserError(
      "status must be ACTIVE or INACTIVE.",
    );
  }

  const registeredFrom = parseDateFilter(query.registeredFrom, "registeredFrom");
  const registeredTo = parseDateFilter(
    query.registeredTo,
    "registeredTo",
    true,
  );
  if (registeredFrom && registeredTo && registeredFrom >= registeredTo) {
    throw new PlatformBusinessUserError(
      "registeredFrom must be on or before registeredTo.",
    );
  }

  const createdAt = {};
  if (registeredFrom) createdAt.gte = registeredFrom;
  if (registeredTo) createdAt.lt = registeredTo;

  const trimmedSearch = search.trim();
  const where = {
    ...(organisationId ? { organisationId } : {}),
    ...(role ? { role } : {}),
    ...(status ? { isActive: status === "ACTIVE" } : {}),
    ...(Object.keys(createdAt).length ? { createdAt } : {}),
    ...(trimmedSearch
      ? {
          OR: [
            { name: { contains: trimmedSearch, mode: "insensitive" } },
            { email: { contains: trimmedSearch, mode: "insensitive" } },
            {
              organisation: {
                is: {
                  name: { contains: trimmedSearch, mode: "insensitive" },
                },
              },
            },
          ],
        }
      : {}),
  };

  return { page, pageSize, where };
};

const parseStatusRequest = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 0) {
    throw new PlatformBusinessUserError("An empty JSON object is required.");
  }
};

const sendFailure = (res, error) => {
  if (error instanceof PlatformBusinessUserError) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
    });
  }
  if (error?.code === "P2034") {
    return res.status(409).json({
      success: false,
      message: "The account changed concurrently. Refresh and try again.",
    });
  }
  console.error("Platform business user request failed:", error?.code || error?.name);
  return res.status(500).json({
    success: false,
    message: "Unable to process the business user request.",
  });
};

export const createPlatformAdminUsersController = ({ db = prisma } = {}) => ({
  listBusinessUsers: async (req, res) => {
    try {
      const { page, pageSize, where } = parseListQuery(req.query);
      const [users, total, organisations, roles] = await Promise.all([
        db.user.findMany({
          where,
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            createdAt: true,
            organisation: {
              select: { id: true, name: true },
            },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        db.user.count({ where }),
        db.organisation.findMany({
          select: { id: true, name: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        }),
        db.user.findMany({
          distinct: ["role"],
          select: { role: true },
          orderBy: { role: "asc" },
        }),
      ]);

      return res.status(200).json({
        success: true,
        users,
        organisations,
        roles: roles.map(({ role }) => role),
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

  getBusinessUser: async (req, res) => {
    try {
      const user = await db.user.findUnique({
        where: { id: req.params.userId },
        select: USER_SELECT,
      });
      if (!user) {
        throw new PlatformBusinessUserError("Business user not found.", 404);
      }

      const [platformEvents, organisationEvents] = await Promise.all([
        db.platformAuditLog.findMany({
          where: { entityType: "BUSINESS_USER", entityId: user.id },
          select: {
            action: true,
            createdAt: true,
            platformAdmin: { select: { email: true } },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 20,
        }),
        db.auditLog.findMany({
          where: {
            organisationId: user.organisationId,
            entityType: "USER",
            entityId: user.id,
          },
          select: { action: true, createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 20,
        }),
      ]);

      const activity = [
        ...platformEvents.map((event) => ({
          action: event.action,
          source: "PLATFORM_ADMIN",
          actor: event.platformAdmin.email,
          createdAt: event.createdAt,
        })),
        ...organisationEvents.map((event) => ({
          action: event.action,
          source: "ORGANISATION",
          actor: null,
          createdAt: event.createdAt,
        })),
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
        user,
        activity,
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  setBusinessUserStatus: (isActive) => async (req, res) => {
    try {
      parseStatusRequest(req.body);
      const userId = req.params.userId;
      const user = await db.$transaction(
        async (tx) => {
          const current = await tx.user.findUnique({
            where: { id: userId },
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              isActive: true,
              createdAt: true,
              organisationId: true,
              organisation: {
                select: { id: true, name: true, status: true },
              },
            },
          });
          if (!current) {
            throw new PlatformBusinessUserError("Business user not found.", 404);
          }
          if (current.isActive === isActive) {
            throw new PlatformBusinessUserError(
              `Business user is already ${isActive ? "active" : "inactive"}.`,
              409,
            );
          }

          if (!isActive && ADMIN_ROLES.includes(current.role)) {
            const activeAdministrators = await tx.user.count({
              where: {
                organisationId: current.organisationId,
                isActive: true,
                role: { in: ADMIN_ROLES },
              },
            });
            if (activeAdministrators <= 1) {
              throw new PlatformBusinessUserError(
                "The last active OWNER or ADMIN in an organisation cannot be deactivated.",
                409,
              );
            }
          }

          const updated = await tx.user.updateMany({
            where: {
              id: current.id,
              organisationId: current.organisationId,
              isActive: current.isActive,
            },
            data: {
              isActive,
              sessionVersion: { increment: 1 },
            },
          });
          if (updated.count !== 1) {
            throw new PlatformBusinessUserError(
              "The account status changed. Refresh and try again.",
              409,
            );
          }

          const result = await tx.user.findUnique({
            where: { id: current.id },
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              isActive: true,
              createdAt: true,
              organisation: { select: { id: true, name: true } },
            },
          });
          await writePlatformAuditLog(tx, {
            platformAdminId: req.platformAdmin.id,
            action: isActive
              ? "BUSINESS_USER_ACTIVATED"
              : "BUSINESS_USER_DEACTIVATED",
            entityType: "BUSINESS_USER",
            entityId: current.id,
            metadata: {
              previousStatus: current.isActive ? "ACTIVE" : "INACTIVE",
              status: isActive ? "ACTIVE" : "INACTIVE",
              role: current.role,
              organisationId: current.organisationId,
            },
          });
          return result;
        },
        { isolationLevel: "Serializable" },
      );

      return res.status(200).json({
        success: true,
        message: `Business user ${isActive ? "activated" : "deactivated"}.`,
        user,
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },
});

const controller = createPlatformAdminUsersController();
export const listBusinessUsers = controller.listBusinessUsers;
export const getBusinessUser = controller.getBusinessUser;
export const activateBusinessUser = controller.setBusinessUserStatus(true);
export const deactivateBusinessUser = controller.setBusinessUserStatus(false);
