import prisma from "../config/prisma.js";
import { sendEmail } from "../services/email.service.js";
import { writePlatformAuditLog } from "../services/platform-admin-audit.service.js";
import {
  canPlatformAdminReadSupport,
  canTransitionSupportTicket,
  createSupportTicketNumber,
  getSafePlatformAdmin,
  isPlatformAdminEligibleForSupport,
  parseBusinessTicketFilters,
  parseCreateTicketInput,
  parsePlatformTicketFilters,
  parsePriorityInput,
  parseReplyInput,
  parseStatusInput,
  SupportTicketError,
  SUPPORT_TICKET_STATUSES,
} from "../services/support-ticket.service.js";

const businessUserSelect = { id: true, name: true, email: true };
const platformAdminSelect = {
  id: true,
  displayName: true,
  email: true,
  isActive: true,
  mfaEnabled: true,
  role: true,
  permissions: true,
};

const supportAdminInclude = {
  organisation: { select: { id: true, name: true, status: true } },
  requester: { select: businessUserSelect },
  assignedAdmin: { select: { id: true, displayName: true, email: true } },
};

const adminTicketInclude = {
  ...supportAdminInclude,
  messages: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: {
      businessAuthor: { select: businessUserSelect },
      adminAuthor: { select: { id: true, displayName: true, email: true } },
    },
  },
  activities: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: {
      businessActor: { select: businessUserSelect },
      adminActor: { select: { id: true, displayName: true, email: true } },
    },
  },
  emailAttempts: {
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: {
      id: true,
      eventType: true,
      recipientType: true,
      status: true,
      errorCode: true,
      attemptCount: true,
      attemptedAt: true,
      acceptedAt: true,
      createdAt: true,
    },
  },
};

const businessTicketInclude = {
  organisation: { select: { id: true, name: true } },
  requester: { select: businessUserSelect },
  assignedAdmin: { select: { id: true, displayName: true } },
  messages: {
    where: { isInternal: false },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: {
      businessAuthor: { select: { id: true, name: true } },
      adminAuthor: { select: { id: true, displayName: true } },
    },
  },
  activities: {
    where: {
      action: {
        notIn: ["INTERNAL_NOTE_ADDED", "ASSIGNMENT_CHANGED", "PRIORITY_CHANGED"],
      },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      actorType: true,
      action: true,
      metadata: true,
      createdAt: true,
      businessActor: { select: { id: true, name: true } },
      adminActor: { select: { id: true, displayName: true } },
    },
  },
};

const sendError = (res, error, operation) => {
  if (error instanceof SupportTicketError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  console.error(`Support ticket ${operation} failed:`, error?.code || error?.name || "unknown");
  return res.status(500).json({
    success: false,
    message: "Unable to complete the support ticket request.",
  });
};

const requireBusinessActor = (req) => {
  const userId = req.user?.userId;
  const organisationId = req.user?.organisationId;
  if (!userId || !organisationId) {
    throw new SupportTicketError("A business user session is required.", 401);
  }
  return { userId, organisationId };
};

const requirePlatformActor = (req, permission) => {
  const admin = req.platformAdmin;
  if (!admin?.mfaVerifiedAt) {
    throw new SupportTicketError("A completed Platform Admin session is required.", 401);
  }
  const permissions = Array.isArray(admin.permissions) ? admin.permissions : [];
  if (
    String(admin.role || "").toUpperCase() !== "PLATFORM_ADMIN" &&
    !permissions.includes(permission)
  ) {
    throw new SupportTicketError("You do not have permission to manage support tickets.", 403);
  }
  return admin.id;
};

const businessAudit = (tx, { organisationId, actorUserId, action, ticket, metadata }) =>
  tx.auditLog.create({
    data: {
      organisationId,
      actorUserId,
      action,
      entityType: "SupportTicket",
      entityId: ticket.id,
      metadata: { ticketNumber: ticket.ticketNumber, ...metadata },
    },
  });

const addTicketActivity = (tx, { ticketId, actorType, actorId, action, metadata }) =>
  tx.supportTicketActivity.create({
    data: {
      ticketId,
      actorType,
      ...(actorType === "BUSINESS_USER"
        ? { businessActorId: actorId }
        : { adminActorId: actorId }),
      action,
      ...(metadata === undefined ? {} : { metadata }),
    },
  });

const findSupportAdmins = async (tx) => {
  const candidates = await tx.platformAdmin.findMany({
    where: { isActive: true, mfaEnabled: true },
    select: platformAdminSelect,
  });
  return candidates.filter(canPlatformAdminReadSupport);
};

const queueNotifications = async (tx, { ticket, eventType, recipients, summary }) => {
  const jobs = [];
  for (const recipient of recipients) {
    if (!recipient?.id || !["BUSINESS_USER", "PLATFORM_ADMIN"].includes(recipient.type)) {
      continue;
    }
    const email = typeof recipient.email === "string" ? recipient.email.trim() : "";
    const verified = Boolean(
      recipient.eligible !== false && email && recipient.emailVerifiedAt,
    );
    const attempt = await tx.supportTicketEmailAttempt.create({
      data: {
        ticketId: ticket.id,
        eventType,
        recipientType: recipient.type,
        recipientId: recipient.id,
        status: verified ? "PENDING" : "SKIPPED",
        errorCode: verified
          ? null
          : recipient.eligible === false
            ? "RECIPIENT_INACTIVE"
            : email
              ? "EMAIL_NOT_VERIFIED"
              : "EMAIL_ADDRESS_UNAVAILABLE",
      },
      select: { id: true },
    });
    if (verified) {
      jobs.push({
        attemptId: attempt.id,
        to: email,
        eventType,
        ticketNumber: ticket.ticketNumber,
        subject: ticket.subject,
        status: ticket.status,
        summary,
      });
    }
  }
  return jobs;
};

const deliverNotifications = async (db, jobs, sendEmailFn, now) => {
  for (const job of jobs) {
    try {
      const result = await sendEmailFn({
        purpose: "SUPPORT_TICKET",
        to: job.to,
        subject: `[AURON COLLECT Support] ${job.ticketNumber} ${job.eventType.replaceAll("_", " ").toLowerCase()}`,
        text: [
          `Ticket: ${job.ticketNumber}`,
          `Subject: ${job.subject}`,
          `Status: ${job.status}`,
          job.summary,
        ].filter(Boolean).join("\n"),
      });
      await db.supportTicketEmailAttempt.update({
        where: { id: job.attemptId },
        data: {
          status: "SENT",
          attemptCount: 1,
          attemptedAt: now(),
          acceptedAt: now(),
          providerMessageId: result?.messageId || null,
        },
      });
    } catch (error) {
      try {
        await db.supportTicketEmailAttempt.update({
          where: { id: job.attemptId },
          data: {
            status: "FAILED",
            errorCode: "EMAIL_DELIVERY_FAILED",
            attemptCount: 1,
            attemptedAt: now(),
          },
        });
      } catch (recordError) {
        console.error(
          "Support email outcome could not be recorded:",
          recordError?.code || recordError?.name || "unknown",
        );
      }
      console.error("Support notification email failed:", error?.code || error?.name || "unknown");
    }
  }
};

const getBusinessRecipients = async (tx, ticket) => {
  const user = await tx.user.findUnique({
    where: { id: ticket.requesterId },
    select: { ...businessUserSelect, isActive: true },
  });
  return user
    ? [{
        type: "BUSINESS_USER",
        id: user.id,
        email: user.email,
        emailVerifiedAt: null,
        eligible: user.isActive,
      }]
    : [];
};

const getAdminRecipients = async (tx, ticket, assignedOnly = false) => {
  if (ticket.assignedAdminId) {
    const assigned = await tx.platformAdmin.findUnique({
      where: { id: ticket.assignedAdminId },
      select: platformAdminSelect,
    });
    if (
      assigned?.isActive &&
      assigned?.mfaEnabled &&
      canPlatformAdminReadSupport(assigned)
    ) {
      return [{
        type: "PLATFORM_ADMIN",
        id: assigned.id,
        email: assigned.email,
        emailVerifiedAt: null,
      }];
    }
    if (assignedOnly) return [];
  }
  const admins = await findSupportAdmins(tx);
  return admins.map((admin) => ({
    type: "PLATFORM_ADMIN",
    id: admin.id,
    email: admin.email,
    emailVerifiedAt: null,
  }));
};

const getTicketForBusiness = (db, ticketId, organisationId) =>
  db.supportTicket.findFirst({
    where: { id: ticketId, organisationId },
    include: businessTicketInclude,
  });

const validateTicketId = (value) => {
  if (
    typeof value !== "string" ||
    !value.length ||
    value.length > 64 ||
    Array.from(value).some((character) => {
      const code = character.codePointAt(0);
      return code < 32 || code === 127;
    })
  ) {
    throw new SupportTicketError("ticketId is invalid.");
  }
  return value;
};

const validateAssignmentInput = (body) => {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => key !== "platformAdminId") ||
    !Object.hasOwn(body, "platformAdminId") ||
    (body.platformAdminId !== null &&
      (typeof body.platformAdminId !== "string" ||
        !body.platformAdminId.trim() ||
        body.platformAdminId.length > 64))
  ) {
    throw new SupportTicketError("platformAdminId must be an administrator ID or null.");
  }
  return body.platformAdminId;
};

export const createSupportTicketController = ({
  db = prisma,
  sendEmailFn = sendEmail,
  now = () => new Date(),
} = {}) => {
  const run = (operation, handler) => async (req, res) => {
    try {
      return await handler(req, res);
    } catch (error) {
      return sendError(res, error, operation);
    }
  };

  const createTicket = run("creation", async (req, res) => {
    const { userId, organisationId } = requireBusinessActor(req);
    const input = parseCreateTicketInput(req.body);
    const created = await db.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.create({
        data: {
          ticketNumber: createSupportTicketNumber(now()),
          organisationId,
          requesterId: userId,
          ...input,
          priority: "MEDIUM",
          status: "OPEN",
        },
        include: businessTicketInclude,
      });
      await addTicketActivity(tx, {
        ticketId: ticket.id,
        actorType: "BUSINESS_USER",
        actorId: userId,
        action: "TICKET_CREATED",
        metadata: { category: ticket.category, priority: ticket.priority },
      });
      await businessAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: "SUPPORT_TICKET_CREATED",
        ticket,
        metadata: { category: ticket.category },
      });
      const admins = await findSupportAdmins(tx);
      const jobs = await queueNotifications(tx, {
        ticket,
        eventType: "TICKET_CREATED",
        summary: "A new business support ticket has been created.",
        recipients: [
          { type: "BUSINESS_USER", id: userId, email: req.user.email, emailVerifiedAt: null },
          ...admins.map((admin) => ({
            type: "PLATFORM_ADMIN",
            id: admin.id,
            email: admin.email,
            emailVerifiedAt: null,
          })),
        ],
      });
      return { ticket, jobs };
    });
    await deliverNotifications(db, created.jobs, sendEmailFn, now);
    return res.status(201).json({ success: true, ticket: created.ticket });
  });

  const listBusinessTickets = run("business listing", async (req, res) => {
    const { organisationId } = requireBusinessActor(req);
    const filters = parseBusinessTicketFilters(req.query);
    const where = {
      organisationId,
      ...(filters.status ? { status: filters.status } : {}),
    };
    const orderBy = [
      { [filters.sortBy]: filters.sortDirection },
      { id: "asc" },
    ];
    const [tickets, total] = await Promise.all([
      db.supportTicket.findMany({
        where,
        orderBy,
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
        select: {
          id: true,
          ticketNumber: true,
          subject: true,
          category: true,
          priority: true,
          status: true,
          assignedAdmin: { select: { id: true, displayName: true } },
          createdAt: true,
          updatedAt: true,
          resolvedAt: true,
          closedAt: true,
        },
      }),
      db.supportTicket.count({ where }),
    ]);
    return res.json({
      success: true,
      tickets,
      pagination: {
        page: filters.page,
        pageSize: filters.pageSize,
        total,
        totalPages: Math.ceil(total / filters.pageSize),
      },
    });
  });

  const getBusinessTicket = run("business details", async (req, res) => {
    const { organisationId } = requireBusinessActor(req);
    const ticketId = validateTicketId(req.params.ticketId);
    const ticket = await getTicketForBusiness(db, ticketId, organisationId);
    if (!ticket) {
      throw new SupportTicketError("Support ticket was not found.", 404);
    }
    return res.json({ success: true, ticket });
  });

  const replyToBusinessTicket = run("business reply", async (req, res) => {
    const { userId, organisationId } = requireBusinessActor(req);
    const ticketId = validateTicketId(req.params.ticketId);
    const input = parseReplyInput(req.body);
    const result = await db.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findFirst({
        where: { id: ticketId, organisationId },
      });
      if (!ticket) throw new SupportTicketError("Support ticket was not found.", 404);
      if (ticket.status === "CLOSED") {
        throw new SupportTicketError("Closed tickets cannot receive replies.", 409);
      }
      const nextStatus =
        ticket.status === "RESOLVED"
          ? "OPEN"
          : ticket.status === "WAITING_FOR_BUSINESS"
            ? "IN_PROGRESS"
            : ticket.status;
      const statusChanged = nextStatus !== ticket.status;
      const message = await tx.supportTicketMessage.create({
        data: { ticketId, businessAuthorId: userId, body: input.body },
      });
      const ticketUpdate = await tx.supportTicket.updateMany({
        where: { id: ticketId, organisationId, status: ticket.status },
        data: {
          ...(statusChanged ? { status: nextStatus, resolvedAt: null } : {}),
          updatedAt: now(),
        },
      });
      if (ticketUpdate.count !== 1) {
        throw new SupportTicketError("The ticket changed while the reply was being saved.", 409);
      }
      const updatedTicket = {
        ...ticket,
        ...(statusChanged ? { status: nextStatus, resolvedAt: null } : {}),
      };
      await addTicketActivity(tx, {
        ticketId,
        actorType: "BUSINESS_USER",
        actorId: userId,
        action: "BUSINESS_REPLIED",
        metadata: { messageId: message.id },
      });
      if (statusChanged) {
        await addTicketActivity(tx, {
          ticketId,
          actorType: "BUSINESS_USER",
          actorId: userId,
          action: "STATUS_CHANGED",
          metadata: { from: ticket.status, to: nextStatus },
        });
      }
      await businessAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: ticket.status === "RESOLVED"
          ? "SUPPORT_TICKET_REOPENED_BY_REPLY"
          : "SUPPORT_TICKET_REPLIED",
        ticket,
        metadata: {
          messageId: message.id,
          ...(statusChanged ? { from: ticket.status, to: nextStatus } : {}),
        },
      });
      const recipients = await getAdminRecipients(tx, ticket, true);
      const jobs = await queueNotifications(tx, {
        ticket: updatedTicket,
        eventType: "BUSINESS_REPLY",
        summary: statusChanged
          ? `A business user replied; the ticket moved to ${nextStatus}.`
          : "A business user replied to the support ticket.",
        recipients,
      });
      return { message, ticket: updatedTicket, jobs };
    });
    await deliverNotifications(db, result.jobs, sendEmailFn, now);
    return res.status(201).json({ success: true, ticketId, message: result.message, status: result.ticket.status });
  });

  const reopenBusinessTicket = run("business reopen", async (req, res) => {
    const { userId, organisationId } = requireBusinessActor(req);
    const ticketId = validateTicketId(req.params.ticketId);
    if (
      req.body !== undefined &&
      (!req.body ||
        typeof req.body !== "object" ||
        Array.isArray(req.body) ||
        Object.keys(req.body).length > 0)
    ) {
      throw new SupportTicketError("Reopening a ticket does not accept a request body.");
    }
    const result = await db.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findFirst({
        where: { id: ticketId, organisationId },
      });
      if (!ticket) throw new SupportTicketError("Support ticket was not found.", 404);
      if (ticket.status !== "RESOLVED") {
        throw new SupportTicketError("Only resolved tickets can be reopened.", 409);
      }
      const changed = await tx.supportTicket.updateMany({
        where: { id: ticketId, organisationId, status: "RESOLVED" },
        data: { status: "OPEN", resolvedAt: null, updatedAt: now() },
      });
      if (changed.count !== 1) {
        throw new SupportTicketError("The ticket changed while reopening was being saved.", 409);
      }
      const updated = { ...ticket, status: "OPEN", resolvedAt: null };
      await addTicketActivity(tx, {
        ticketId,
        actorType: "BUSINESS_USER",
        actorId: userId,
        action: "STATUS_CHANGED",
        metadata: { from: "RESOLVED", to: "OPEN" },
      });
      await businessAudit(tx, {
        organisationId,
        actorUserId: userId,
        action: "SUPPORT_TICKET_REOPENED",
        ticket,
        metadata: { from: "RESOLVED", to: "OPEN" },
      });
      const recipients = await getAdminRecipients(tx, ticket, true);
      const jobs = await queueNotifications(tx, {
        ticket: updated,
        eventType: "STATUS_CHANGED",
        summary: "The business reopened this support ticket.",
        recipients,
      });
      return { ticket: updated, jobs };
    });
    await deliverNotifications(db, result.jobs, sendEmailFn, now);
    return res.json({ success: true, ticket: result.ticket });
  });

  const listPlatformTickets = run("Platform Admin listing", async (req, res) => {
    const adminId = requirePlatformActor(req, "support.read");
    const filters = parsePlatformTicketFilters(req.query, adminId);
    const [tickets, total] = await Promise.all([
      db.supportTicket.findMany({
        where: filters.where,
        include: supportAdminInclude,
        orderBy: filters.orderBy,
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
      }),
      db.supportTicket.count({ where: filters.where }),
    ]);
    return res.json({
      success: true,
      tickets,
      pagination: {
        page: filters.page,
        pageSize: filters.pageSize,
        total,
        totalPages: Math.ceil(total / filters.pageSize),
      },
    });
  });

  const getPlatformTicket = run("Platform Admin details", async (req, res) => {
    requirePlatformActor(req, "support.read");
    const ticketId = validateTicketId(req.params.ticketId);
    const ticket = await db.supportTicket.findUnique({
      where: { id: ticketId },
      include: adminTicketInclude,
    });
    if (!ticket) throw new SupportTicketError("Support ticket was not found.", 404);
    return res.json({ success: true, ticket });
  });

  const getSupportAnalytics = run("analytics", async (req, res) => {
    requirePlatformActor(req, "support.read");
    if (Object.keys(req.query).length) {
      throw new SupportTicketError("Support analytics does not accept filters.");
    }
    const [byStatus, byPriority, total, unassigned, recentActivity] = await Promise.all([
      db.supportTicket.groupBy({ by: ["status"], _count: { _all: true } }),
      db.supportTicket.groupBy({ by: ["priority"], _count: { _all: true } }),
      db.supportTicket.count(),
      db.supportTicket.count({ where: { assignedAdminId: null } }),
      db.supportTicketActivity.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: 10,
        include: {
          ticket: {
            select: {
              id: true,
              ticketNumber: true,
              subject: true,
              status: true,
              organisation: { select: { id: true, name: true } },
            },
          },
          businessActor: { select: businessUserSelect },
          adminActor: { select: { id: true, displayName: true, email: true } },
        },
      }),
    ]);
    const statusCounts = Object.fromEntries(SUPPORT_TICKET_STATUSES.map((status) => [status, 0]));
    const priorityCounts = { LOW: 0, MEDIUM: 0, HIGH: 0, URGENT: 0 };
    for (const item of byStatus) statusCounts[item.status] = item._count._all;
    for (const item of byPriority) priorityCounts[item.priority] = item._count._all;
    return res.json({
      success: true,
      metrics: {
        total,
        open: statusCounts.OPEN,
        inProgress: statusCounts.IN_PROGRESS,
        waitingForBusiness: statusCounts.WAITING_FOR_BUSINESS,
        resolved: statusCounts.RESOLVED,
        closed: statusCounts.CLOSED,
        unassigned,
        highPriority: priorityCounts.HIGH + priorityCounts.URGENT,
      },
      recentActivity,
    });
  });

  const getPlatformTicketActivity = run("activity history", async (req, res) => {
    requirePlatformActor(req, "support.read");
    const ticketId = validateTicketId(req.params.ticketId);
    const ticket = await db.supportTicket.findUnique({
      where: { id: ticketId },
      select: { id: true },
    });
    if (!ticket) throw new SupportTicketError("Support ticket was not found.", 404);
    const activity = await db.supportTicketActivity.findMany({
      where: { ticketId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: {
        businessActor: { select: businessUserSelect },
        adminActor: { select: { id: true, displayName: true, email: true } },
      },
    });
    return res.json({ success: true, activity });
  });

  const listSupportAssignees = run("assignee listing", async (req, res) => {
    requirePlatformActor(req, "support.manage");
    if (Object.keys(req.query).length) {
      throw new SupportTicketError("Assignee listing does not accept filters.");
    }
    const candidates = await db.platformAdmin.findMany({
      where: { isActive: true, mfaEnabled: true },
      select: platformAdminSelect,
      orderBy: [{ displayName: "asc" }, { email: "asc" }],
    });
    const assignees = candidates
      .filter(isPlatformAdminEligibleForSupport)
      .map(getSafePlatformAdmin);
    return res.json({ success: true, assignees });
  });

  const assignPlatformTicket = run("assignment", async (req, res) => {
    const adminId = requirePlatformActor(req, "support.manage");
    const ticketId = validateTicketId(req.params.ticketId);
    const assigneeId = validateAssignmentInput(req.body);
    const result = await db.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) throw new SupportTicketError("Support ticket was not found.", 404);
      if (ticket.assignedAdminId === assigneeId) {
        throw new SupportTicketError("The ticket already has this assignment.", 409);
      }
      const previousAssignee = ticket.assignedAdminId
        ? await tx.platformAdmin.findUnique({
            where: { id: ticket.assignedAdminId },
            select: { id: true, displayName: true, email: true },
          })
        : null;
      let assignee = null;
      if (assigneeId) {
        assignee = await tx.platformAdmin.findUnique({
          where: { id: assigneeId },
          select: platformAdminSelect,
        });
        if (!isPlatformAdminEligibleForSupport(assignee)) {
          throw new SupportTicketError(
            "The selected assignee is not an eligible active support administrator.",
            400,
          );
        }
      }
      const changed = await tx.supportTicket.updateMany({
        where: {
          id: ticketId,
          assignedAdminId: ticket.assignedAdminId,
        },
        data: { assignedAdminId: assigneeId, updatedAt: now() },
      });
      if (changed.count !== 1) {
        throw new SupportTicketError("The ticket changed while its assignment was being saved.", 409);
      }
      const updated = await tx.supportTicket.findUnique({
        where: { id: ticketId },
        include: supportAdminInclude,
      });
      await addTicketActivity(tx, {
        ticketId,
        actorType: "PLATFORM_ADMIN",
        actorId: adminId,
        action: "ASSIGNMENT_CHANGED",
        metadata: {
          from: ticket.assignedAdminId,
          to: assigneeId,
          fromName: previousAssignee?.displayName || previousAssignee?.email || "Unassigned",
          toName: assignee?.displayName || assignee?.email || "Unassigned",
        },
      });
      await writePlatformAuditLog(tx, {
        platformAdminId: adminId,
        action: "SUPPORT_TICKET_ASSIGNMENT_CHANGED",
        entityType: "SupportTicket",
        entityId: ticketId,
        metadata: {
          ticketNumber: ticket.ticketNumber,
          fromAdminId: ticket.assignedAdminId,
          toAdminId: assigneeId,
        },
      });
      const requesterRecipients = await getBusinessRecipients(tx, ticket);
      const adminRecipients = assignee
        ? [{
            type: "PLATFORM_ADMIN",
            id: assignee.id,
            email: assignee.email,
            emailVerifiedAt: null,
          }]
        : [];
      const jobs = await queueNotifications(tx, {
        ticket: updated,
        eventType: "TICKET_ASSIGNED",
        summary: assignee
          ? "A support administrator has been assigned."
          : "The support ticket has been unassigned.",
        recipients: [...requesterRecipients, ...adminRecipients],
      });
      return { ticket: updated, jobs };
    });
    await deliverNotifications(db, result.jobs, sendEmailFn, now);
    return res.json({ success: true, ticket: result.ticket });
  });

  const addPlatformReply = (internal) =>
    run(internal ? "internal note" : "Platform Admin reply", async (req, res) => {
      const adminId = requirePlatformActor(req, "support.manage");
      const ticketId = validateTicketId(req.params.ticketId);
      const input = parseReplyInput(req.body, { internal });
      const result = await db.$transaction(async (tx) => {
        const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
        if (!ticket) throw new SupportTicketError("Support ticket was not found.", 404);
        if (!internal && ticket.status === "CLOSED") {
          throw new SupportTicketError("Closed tickets cannot receive replies.", 409);
        }
        const message = await tx.supportTicketMessage.create({
          data: {
            ticketId,
            adminAuthorId: adminId,
            body: input.body,
            isInternal: internal,
          },
        });
        if (!internal) {
          const changed = await tx.supportTicket.updateMany({
            where: { id: ticketId, status: ticket.status },
            data: { updatedAt: now() },
          });
          if (changed.count !== 1) {
            throw new SupportTicketError("The ticket changed while the reply was being saved.", 409);
          }
        }
        await addTicketActivity(tx, {
          ticketId,
          actorType: "PLATFORM_ADMIN",
          actorId: adminId,
          action: internal ? "INTERNAL_NOTE_ADDED" : "ADMIN_REPLIED",
          metadata: { messageId: message.id },
        });
        await writePlatformAuditLog(tx, {
          platformAdminId: adminId,
          action: internal ? "SUPPORT_TICKET_INTERNAL_NOTE_ADDED" : "SUPPORT_TICKET_ADMIN_REPLIED",
          entityType: "SupportTicket",
          entityId: ticketId,
          metadata: { ticketNumber: ticket.ticketNumber, messageId: message.id },
        });
        const recipients = internal ? [] : await getBusinessRecipients(tx, ticket);
        const jobs = await queueNotifications(tx, {
          ticket,
          eventType: internal ? null : "ADMIN_REPLY",
          summary: internal ? "" : "A platform administrator replied to your support ticket.",
          recipients: eventSafeRecipients(recipients, internal),
        });
        return { message, jobs };
      });
      await deliverNotifications(db, result.jobs, sendEmailFn, now);
      return res.status(201).json({ success: true, message: result.message });
    });

  const changePlatformPriority = run("priority change", async (req, res) => {
    const adminId = requirePlatformActor(req, "support.manage");
    const ticketId = validateTicketId(req.params.ticketId);
    const priority = parsePriorityInput(req.body);
    const result = await db.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) throw new SupportTicketError("Support ticket was not found.", 404);
      if (ticket.status === "CLOSED") {
        throw new SupportTicketError("Closed tickets cannot be reprioritized.", 409);
      }
      if (ticket.priority === priority) {
        throw new SupportTicketError("The ticket already has this priority.", 409);
      }
      const changed = await tx.supportTicket.updateMany({
        where: { id: ticketId, status: ticket.status, priority: ticket.priority },
        data: { priority, updatedAt: now() },
      });
      if (changed.count !== 1) {
        throw new SupportTicketError("The ticket changed while its priority was being saved.", 409);
      }
      const updated = await tx.supportTicket.findUnique({
        where: { id: ticketId },
        include: supportAdminInclude,
      });
      await addTicketActivity(tx, {
        ticketId,
        actorType: "PLATFORM_ADMIN",
        actorId: adminId,
        action: "PRIORITY_CHANGED",
        metadata: { from: ticket.priority, to: priority },
      });
      await writePlatformAuditLog(tx, {
        platformAdminId: adminId,
        action: "SUPPORT_TICKET_PRIORITY_CHANGED",
        entityType: "SupportTicket",
        entityId: ticketId,
        metadata: { ticketNumber: ticket.ticketNumber, from: ticket.priority, to: priority },
      });
      return updated;
    });
    return res.json({ success: true, ticket: result });
  });

  const changePlatformStatus = run("status change", async (req, res) => {
    const adminId = requirePlatformActor(req, "support.manage");
    const ticketId = validateTicketId(req.params.ticketId);
    const status = parseStatusInput(req.body);
    const result = await db.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) throw new SupportTicketError("Support ticket was not found.", 404);
      if (!canTransitionSupportTicket(ticket.status, status)) {
        throw new SupportTicketError(
          `The status transition from ${ticket.status} to ${status} is not allowed.`,
          409,
        );
      }
      const timestamp = now();
      const changed = await tx.supportTicket.updateMany({
        where: { id: ticketId, status: ticket.status },
        data: {
          status,
          resolvedAt:
            status === "RESOLVED"
              ? timestamp
              : status === "CLOSED"
                ? ticket.resolvedAt
                : null,
          closedAt: status === "CLOSED" ? timestamp : ticket.closedAt,
        },
      });
      if (changed.count !== 1) {
        throw new SupportTicketError("The ticket changed while its status was being saved.", 409);
      }
      const updated = await tx.supportTicket.findUnique({
        where: { id: ticketId },
        include: supportAdminInclude,
      });
      await addTicketActivity(tx, {
        ticketId,
        actorType: "PLATFORM_ADMIN",
        actorId: adminId,
        action: "STATUS_CHANGED",
        metadata: { from: ticket.status, to: status },
      });
      await writePlatformAuditLog(tx, {
        platformAdminId: adminId,
        action: status === "RESOLVED"
          ? "SUPPORT_TICKET_RESOLVED"
          : "SUPPORT_TICKET_STATUS_CHANGED",
        entityType: "SupportTicket",
        entityId: ticketId,
        metadata: { ticketNumber: ticket.ticketNumber, from: ticket.status, to: status },
      });
      const requesterRecipients = await getBusinessRecipients(tx, ticket);
      const adminRecipients = ticket.assignedAdminId
        ? await getAdminRecipients(tx, ticket, true)
        : [];
      const jobs = await queueNotifications(tx, {
        ticket: updated,
        eventType: status === "RESOLVED" ? "TICKET_RESOLVED" : "STATUS_CHANGED",
        summary: `The support ticket status changed to ${status}.`,
        recipients: [...requesterRecipients, ...adminRecipients],
      });
      return { ticket: updated, jobs };
    });
    await deliverNotifications(db, result.jobs, sendEmailFn, now);
    return res.json({ success: true, ticket: result.ticket });
  });

  return {
    createTicket,
    listBusinessTickets,
    getBusinessTicket,
    replyToBusinessTicket,
    reopenBusinessTicket,
    listPlatformTickets,
    getPlatformTicket,
    getSupportAnalytics,
    getPlatformTicketActivity,
    listSupportAssignees,
    assignPlatformTicket,
    addPlatformReply: addPlatformReply(false),
    addPlatformInternalNote: addPlatformReply(true),
    changePlatformPriority,
    changePlatformStatus,
  };
};

const eventSafeRecipients = (recipients, internal) => internal ? [] : recipients;

const controller = createSupportTicketController();
export const createSupportTicket = controller.createTicket;
export const listBusinessSupportTickets = controller.listBusinessTickets;
export const getBusinessSupportTicket = controller.getBusinessTicket;
export const replyToBusinessSupportTicket = controller.replyToBusinessTicket;
export const reopenBusinessSupportTicket = controller.reopenBusinessTicket;
export const listPlatformSupportTickets = controller.listPlatformTickets;
export const getPlatformSupportTicket = controller.getPlatformTicket;
export const getPlatformSupportAnalytics = controller.getSupportAnalytics;
export const getPlatformSupportTicketActivity = controller.getPlatformTicketActivity;
export const listSupportTicketAssignees = controller.listSupportAssignees;
export const assignPlatformSupportTicket = controller.assignPlatformTicket;
export const addPlatformSupportReply = controller.addPlatformReply;
export const addPlatformSupportInternalNote = controller.addPlatformInternalNote;
export const changePlatformSupportTicketPriority = controller.changePlatformPriority;
export const changePlatformSupportTicketStatus = controller.changePlatformStatus;
