import assert from "node:assert/strict";
import test from "node:test";
import { createSupportTicketController } from "./support-ticket.controller.js";

const response = () => ({
  statusCode: 200,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const businessRequest = (overrides = {}) => ({
  user: {
    userId: "business-user-1",
    organisationId: "organisation-1",
    email: "business@example.test",
  },
  params: {},
  query: {},
  body: {},
  ...overrides,
});

const platformAdmin = {
  id: "platform-admin-1",
  role: "SUPPORT_AGENT",
  permissions: ["support.read", "support.manage"],
  mfaVerifiedAt: new Date("2026-04-01T00:00:00.000Z"),
};

const platformRequest = (overrides = {}) => ({
  platformAdmin,
  params: { ticketId: "ticket-1" },
  query: {},
  body: {},
  ...overrides,
});

test("business ticket listing is paginated, stably sorted, and restricted to the session organisation", async () => {
  let listQuery;
  let countQuery;
  const db = {
    supportTicket: {
      findMany: async (query) => {
        listQuery = query;
        return [];
      },
      count: async (query) => {
        countQuery = query;
        return 0;
      },
    },
  };
  const handler = createSupportTicketController({ db }).listBusinessTickets;
  const res = response();
  await handler(businessRequest({
    query: { status: "OPEN", page: "2", pageSize: "10" },
  }), res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(listQuery.where, {
    organisationId: "organisation-1",
    status: "OPEN",
  });
  assert.deepEqual(countQuery.where, listQuery.where);
  assert.deepEqual(listQuery.orderBy, [{ createdAt: "desc" }, { id: "asc" }]);
  assert.equal(listQuery.skip, 10);
  assert.equal(listQuery.take, 10);
});

test("business ticket details enforce organisation ownership and hide internal notes", async () => {
  let query;
  const db = {
    supportTicket: {
      findFirst: async (value) => {
        query = value;
        return null;
      },
    },
  };
  const handler = createSupportTicketController({ db }).getBusinessTicket;
  const res = response();
  await handler(businessRequest({ params: { ticketId: "ticket-outside-org" } }), res);

  assert.equal(res.statusCode, 404);
  assert.deepEqual(query.where, {
    id: "ticket-outside-org",
    organisationId: "organisation-1",
  });
  assert.deepEqual(query.include.messages.where, { isInternal: false });
  assert.deepEqual(query.include.activities.where, {
    action: {
      notIn: ["INTERNAL_NOTE_ADDED", "ASSIGNMENT_CHANGED", "PRIORITY_CHANGED"],
    },
  });
  assert.equal(Object.hasOwn(query.include, "emailAttempts"), false);
});

test("ticket creation persists an initial audit trail and records unverified notifications as skipped", async () => {
  const writes = [];
  const ticket = {
    id: "ticket-1",
    ticketNumber: "AC-2026-ABCDEF0123",
    subject: "Invoice access",
    category: "INVOICE_ISSUES",
    priority: "MEDIUM",
    status: "OPEN",
    requesterId: "business-user-1",
  };
  const tx = {
    supportTicket: { create: async ({ data }) => ({ ...ticket, ...data }) },
    supportTicketActivity: { create: async ({ data }) => writes.push(["activity", data]) },
    auditLog: { create: async ({ data }) => writes.push(["audit", data]) },
    platformAdmin: {
      findMany: async () => [{
        id: "admin-1",
        email: "admin@example.test",
        role: "PLATFORM_ADMIN",
        isActive: true,
        mfaEnabled: true,
        permissions: [],
      }],
    },
    supportTicketEmailAttempt: {
      create: async ({ data }) => {
        writes.push(["email", data]);
        return { id: `attempt-${writes.length}` };
      },
    },
  };
  let sentEmail = false;
  const controller = createSupportTicketController({
    db: { $transaction: (callback) => callback(tx) },
    sendEmailFn: async () => { sentEmail = true; },
    now: () => new Date("2026-04-15T00:00:00.000Z"),
  });
  const res = response();
  await controller.createTicket(businessRequest({
    body: {
      subject: "Invoice access",
      description: "We cannot open the invoice.",
      category: "INVOICE_ISSUES",
    },
  }), res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.ticket.status, "OPEN");
  assert.equal(res.body.ticket.priority, "MEDIUM");
  assert.equal(writes.some(([type]) => type === "audit"), true);
  assert.deepEqual(writes.filter(([type]) => type === "email").map(([, item]) => item.status), [
    "SKIPPED",
    "SKIPPED",
  ]);
  assert.equal(writes.filter(([type]) => type === "email").every(([, item]) =>
    item.errorCode === "EMAIL_NOT_VERIFIED"), true);
  assert.equal(sentEmail, false);
});

test("a business reply reopens a resolved ticket and records a status history entry", async () => {
  const activities = [];
  const ticket = {
    id: "ticket-1",
    ticketNumber: "AC-2026-ABCDEF0123",
    requesterId: "business-user-1",
    assignedAdminId: null,
    status: "RESOLVED",
  };
  const tx = {
    supportTicket: {
      findFirst: async () => ticket,
      updateMany: async () => ({ count: 1 }),
    },
    supportTicketMessage: {
      create: async ({ data }) => ({ id: "message-1", ...data }),
    },
    supportTicketActivity: {
      create: async ({ data }) => activities.push(data),
    },
    auditLog: { create: async () => ({}) },
    platformAdmin: { findMany: async () => [] },
    supportTicketEmailAttempt: { create: async () => ({ id: "attempt-1" }) },
  };
  const handler = createSupportTicketController({
    db: { $transaction: (callback) => callback(tx) },
    sendEmailFn: async () => assert.fail("Unverified support recipients must not receive mail."),
  }).replyToBusinessTicket;
  const res = response();
  await handler(businessRequest({
    params: { ticketId: "ticket-1" },
    body: { message: "We still need assistance." },
  }), res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.status, "OPEN");
  assert.equal(activities.some((activity) =>
    activity.action === "STATUS_CHANGED" &&
    activity.metadata.from === "RESOLVED" &&
    activity.metadata.to === "OPEN"), true);
});

test("a business reply moves a waiting ticket back into progress", async () => {
  const activities = [];
  const ticket = {
    id: "ticket-2",
    ticketNumber: "AC-2026-ABCDEF0124",
    requesterId: "business-user-1",
    assignedAdminId: null,
    status: "WAITING_FOR_BUSINESS",
  };
  const tx = {
    supportTicket: {
      findFirst: async () => ticket,
      updateMany: async () => ({ count: 1 }),
    },
    supportTicketMessage: {
      create: async ({ data }) => ({ id: "message-2", ...data }),
    },
    supportTicketActivity: { create: async ({ data }) => activities.push(data) },
    auditLog: { create: async () => ({}) },
    platformAdmin: { findMany: async () => [] },
  };
  const handler = createSupportTicketController({
    db: { $transaction: (callback) => callback(tx) },
  }).replyToBusinessTicket;
  const res = response();
  await handler(businessRequest({
    params: { ticketId: "ticket-2" },
    body: { message: "Here is the requested information." },
  }), res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.status, "IN_PROGRESS");
  assert.equal(activities.some((activity) =>
    activity.action === "STATUS_CHANGED" &&
    activity.metadata.from === "WAITING_FOR_BUSINESS" &&
    activity.metadata.to === "IN_PROGRESS"), true);
});

test("closed business tickets reject replies without writes", async () => {
  let writeCount = 0;
  const tx = {
    supportTicket: { findFirst: async () => ({ id: "ticket-1", status: "CLOSED" }) },
    supportTicketMessage: { create: async () => { writeCount += 1; } },
    supportTicketActivity: { create: async () => { writeCount += 1; } },
  };
  const handler = createSupportTicketController({
    db: { $transaction: (callback) => callback(tx) },
  }).replyToBusinessTicket;
  const res = response();
  await handler(businessRequest({
    params: { ticketId: "ticket-1" },
    body: { message: "Reply" },
  }), res);

  assert.equal(res.statusCode, 409);
  assert.equal(writeCount, 0);
});

test("Platform Admin internal notes are audited and are not sent as email", async () => {
  const writes = [];
  const tx = {
    supportTicket: {
      findUnique: async () => ({
        id: "ticket-1",
        ticketNumber: "AC-2026-ABCDEF0123",
        status: "OPEN",
      }),
    },
    supportTicketMessage: {
      create: async ({ data }) => {
        writes.push(["message", data]);
        return { id: "internal-message-1", ...data };
      },
    },
    supportTicketActivity: { create: async ({ data }) => writes.push(["activity", data]) },
    platformAuditLog: { create: async ({ data }) => writes.push(["audit", data]) },
  };
  let sentEmail = false;
  const handler = createSupportTicketController({
    db: { $transaction: (callback) => callback(tx) },
    sendEmailFn: async () => { sentEmail = true; },
  }).addPlatformInternalNote;
  const res = response();
  await handler(platformRequest({ body: { message: "Internal investigation detail." } }), res);

  assert.equal(res.statusCode, 201);
  assert.equal(writes.find(([type]) => type === "message")[1].isInternal, true);
  assert.equal(writes.find(([type]) => type === "audit")[1].action, "SUPPORT_TICKET_INTERNAL_NOTE_ADDED");
  assert.equal(sentEmail, false);
});

test("Platform Admin details include internal conversations without credential fields", async () => {
  let query;
  const internalMessage = {
    id: "internal-message-1",
    body: "Restricted case note.",
    isInternal: true,
  };
  const handler = createSupportTicketController({
    db: {
      supportTicket: {
        findUnique: async (value) => {
          query = value;
          return {
            id: "ticket-1",
            messages: [internalMessage],
            emailAttempts: [],
          };
        },
      },
    },
  }).getPlatformTicket;
  const res = response();
  await handler(platformRequest(), res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ticket.messages[0].isInternal, true);
  assert.equal(query.include.messages.where, undefined);
  assert.equal(query.include.emailAttempts.select.recipientId, undefined);
  assert.equal(query.include.emailAttempts.select.providerMessageId, undefined);
});

test("assignment changes are transactional, audited, and recorded in activity history", async () => {
  const writes = [];
  const ticket = {
    id: "ticket-1",
    ticketNumber: "AC-2026-ABCDEF0123",
    requesterId: "business-user-1",
    assignedAdminId: null,
    status: "OPEN",
  };
  const assignee = {
    id: "support-admin-2",
    displayName: "Support Lead",
    email: "lead@example.test",
    role: "SUPPORT_AGENT",
    permissions: ["support.manage"],
    isActive: true,
    mfaEnabled: true,
  };
  const tx = {
    supportTicket: {
      findUnique: async () => ticket,
      updateMany: async () => ({ count: 1 }),
    },
    platformAdmin: { findUnique: async () => assignee },
    user: {
      findUnique: async () => ({
        id: "business-user-1",
        name: "Business User",
        email: "business@example.test",
        isActive: true,
      }),
    },
    supportTicketActivity: {
      create: async ({ data }) => writes.push(["activity", data]),
    },
    platformAuditLog: {
      create: async ({ data }) => writes.push(["audit", data]),
    },
    supportTicketEmailAttempt: {
      create: async ({ data }) => {
        writes.push(["email", data]);
        return { id: `attempt-${writes.length}` };
      },
    },
  };
  const handler = createSupportTicketController({
    db: { $transaction: (callback) => callback(tx) },
  }).assignPlatformTicket;
  const res = response();
  await handler(platformRequest({ body: { platformAdminId: assignee.id } }), res);

  assert.equal(res.statusCode, 200);
  assert.equal(writes.some(([type, data]) =>
    type === "activity" &&
    data.action === "ASSIGNMENT_CHANGED" &&
    data.metadata.to === assignee.id), true);
  assert.equal(writes.some(([type, data]) =>
    type === "audit" &&
    data.action === "SUPPORT_TICKET_ASSIGNMENT_CHANGED" &&
    data.metadata.toAdminId === assignee.id), true);
  assert.equal(writes.filter(([type]) => type === "email").every(([, data]) =>
    data.status === "SKIPPED"), true);
});

test("Platform Admin mutations require MFA and support.manage", async () => {
  let transactionCount = 0;
  const handler = createSupportTicketController({
    db: { $transaction: async () => { transactionCount += 1; } },
  }).assignPlatformTicket;
  const noMfa = response();
  await handler(platformRequest({
    platformAdmin: { ...platformAdmin, mfaVerifiedAt: null },
    body: { platformAdminId: null },
  }), noMfa);
  assert.equal(noMfa.statusCode, 401);

  const noPermission = response();
  await handler(platformRequest({
    platformAdmin: {
      ...platformAdmin,
      role: "AUDITOR",
      permissions: ["support.read"],
    },
    body: { platformAdminId: null },
  }), noPermission);
  assert.equal(noPermission.statusCode, 403);
  assert.equal(transactionCount, 0);
});

test("ticket assignment rejects non-Platform-Admin accounts", async () => {
  let writeCount = 0;
  const tx = {
    platformAdmin: { findUnique: async () => null },
    supportTicket: {
      findUnique: async () => ({
        id: "ticket-1",
        ticketNumber: "AC-2026-ABCDEF0123",
        status: "OPEN",
        assignedAdminId: null,
      }),
      updateMany: async () => { writeCount += 1; return { count: 1 }; },
    },
    supportTicketActivity: { create: async () => { writeCount += 1; } },
    platformAuditLog: { create: async () => { writeCount += 1; } },
  };
  const handler = createSupportTicketController({
    db: { $transaction: (callback) => callback(tx) },
  }).assignPlatformTicket;
  const res = response();
  await handler(platformRequest({ body: { platformAdminId: "business-user-1" } }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(writeCount, 0);
});
