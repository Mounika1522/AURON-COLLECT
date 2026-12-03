import assert from "node:assert/strict";
import test from "node:test";
import {
  createPlatformAdminNotificationsController,
} from "./platform-admin-notifications.controller.js";

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const emptyModel = {
  findMany: async () => [],
  findFirst: async () => null,
  findUnique: async () => null,
  count: async () => 0,
  groupBy: async () => [],
};

const baseDb = (overrides = {}) => ({
  emailDeliveryAttempt: { ...emptyModel },
  reminder: { ...emptyModel },
  reminderTemplate: { ...emptyModel },
  organisation: { ...emptyModel },
  organisationSettings: { ...emptyModel },
  ...overrides,
});

const attempt = (overrides = {}) => ({
  id: "attempt-123",
  customerId: "customer-1",
  customerAccountId: "account-1",
  invoiceId: "invoice-1",
  receiptId: null,
  reminderId: null,
  customerSubscriptionReceiptId: null,
  billingPaymentId: null,
  purpose: "PAYMENT_RECEIVED",
  status: "SMTP_ACCEPTED",
  attemptCount: 1,
  errorCode: null,
  errorMessage: "private raw SMTP response",
  recipient: "private@example.test",
  providerMessageId: "private-provider-id",
  attemptedAt: new Date("2026-12-02T10:01:00.000Z"),
  acceptedAt: new Date("2026-12-02T10:01:02.000Z"),
  createdAt: new Date("2026-12-02T10:00:00.000Z"),
  customer: {
    id: "customer-1",
    customerCode: "CUS-120",
    organisationId: "org-1",
    name: "Sensitive Customer Name",
    email: "private@example.test",
  },
  invoice: {
    id: "invoice-1",
    invoiceNumber: "INV-120",
    organisationId: "org-1",
    customerId: "customer-1",
  },
  ...overrides,
});

const reminder = (overrides = {}) => ({
  id: "reminder-123",
  dedupeKey: "invoice:INV-200:BEFORE_DUE",
  scheduledFor: new Date("2026-12-05T00:00:00.000Z"),
  status: "PENDING",
  deliveryStatus: "WAITING_FOR_VERIFIED_EMAIL",
  attemptCount: 0,
  nextAttemptAt: new Date("2026-12-06T00:00:00.000Z"),
  subject: "Reminder for INV-200",
  createdAt: new Date("2026-12-03T08:00:00.000Z"),
  organisationId: "org-1",
  customer: {
    id: "customer-2",
    customerCode: "CUS-200",
    name: "Private Customer",
    email: "private2@example.test",
  },
  invoice: { invoiceNumber: "INV-200" },
  organisation: { id: "org-1", name: "Example Organisation" },
  ...overrides,
});

test("notification history merges persisted attempts and queued email reminders with stable paging", async () => {
  let attemptSelect;
  const controller = createPlatformAdminNotificationsController({
    db: baseDb({
      emailDeliveryAttempt: {
        ...emptyModel,
        findMany: async ({ select }) => {
          attemptSelect = select;
          return [attempt({ createdAt: new Date("2026-12-02T10:00:00.000Z") })];
        },
        count: async () => 1,
      },
      reminder: {
        ...emptyModel,
        findMany: async () => [reminder()],
        count: async () => 1,
      },
      organisation: {
        ...emptyModel,
        findMany: async () => [{ id: "org-1", name: "Example Organisation" }],
      },
    }),
  });
  const res = response();
  await controller.listNotifications({ query: { page: "1", pageSize: "1" } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.pagination.total, 2);
  assert.equal(res.body.pagination.totalPages, 2);
  assert.equal(res.body.notifications[0].id, "REMINDER:reminder-123");
  assert.equal(res.body.notifications[0].status, "WAITING_FOR_VERIFIED_EMAIL");
  assert.equal(res.body.notifications[0].type, "UPCOMING_DUE");

  const secondPage = response();
  await controller.listNotifications({ query: { page: "2", pageSize: "1" } }, secondPage);
  assert.equal(secondPage.body.notifications[0].id, "ATTEMPT:attempt-123");
  assert.equal(secondPage.body.notifications[0].status, "SMTP_ACCEPTED");
  assert.equal(secondPage.body.notifications[0].deliveryConfirmed, false);
  assert.equal(secondPage.body.notifications[0].sentAt, null);
  assert.equal(secondPage.body.notifications[0].recipientReference, "CUS-120");
  assert.equal(attemptSelect.recipient, undefined);
  assert.equal(attemptSelect.providerMessageId, undefined);
  assert.equal(attemptSelect.errorMessage, undefined);
  assert.equal(JSON.stringify(res.body).includes("private@example.test"), false);
  assert.equal(JSON.stringify(secondPage.body).includes("private-provider-id"), false);
  assert.equal(JSON.stringify(secondPage.body).includes("Sensitive Customer Name"), false);
});

test("history filters apply server-side without searching or returning recipient email", async () => {
  let attemptWhere;
  let reminderWhere;
  let orgActorScope;
  const controller = createPlatformAdminNotificationsController({
    db: baseDb({
      emailDeliveryAttempt: {
        ...emptyModel,
        findMany: async ({ where }) => { attemptWhere = where; return []; },
        count: async ({ where }) => { attemptWhere = where; return 0; },
      },
      reminder: {
        ...emptyModel,
        findMany: async ({ where }) => { reminderWhere = where; return []; },
        count: async ({ where }) => { reminderWhere = where; return 0; },
      },
    }),
  });
  const res = response();
  await controller.listNotifications({
    query: {
      search: "INV-120",
      type: "PAYMENT_RECEIPT",
      status: "FAILED",
      recipientCategory: "CUSTOMER",
      organisationId: "org-1",
      dateFrom: "2026-12-01",
      dateTo: "2026-12-03",
      page: "3",
      pageSize: "10",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.pagination.page, 3);
  assert.equal(res.body.pagination.pageSize, 10);
  assert.ok(attemptWhere.AND.some((condition) => condition.purpose?.equals === "PAYMENT_RECEIPT"));
  assert.ok(attemptWhere.AND.some((condition) => condition.status?.equals === "FAILED"));
  assert.ok(attemptWhere.AND.some((condition) => condition.createdAt?.gte instanceof Date));
  assert.ok(attemptWhere.AND.some((condition) =>
    condition.AND?.some((part) => part.billingPaymentId === null),
  ));
  orgActorScope = attemptWhere.AND.find((condition) => condition.OR);
  assert.ok(orgActorScope.OR.some((condition) => condition.invoice?.is?.organisationId === "org-1"));
  assert.ok(reminderWhere.AND.some((condition) => condition.organisationId === "org-1"));
  assert.ok(reminderWhere.AND.some((condition) => condition.emailDeliveryAttempt?.is === null));
  assert.ok(reminderWhere.AND.some((condition) => condition.id?.in?.length === 0));
});

test("notification details expose safe status and references only", async () => {
  const controller = createPlatformAdminNotificationsController({
    db: baseDb({
      emailDeliveryAttempt: {
        ...emptyModel,
        findUnique: async () => attempt({
          status: "SKIPPED",
          errorCode: "NO_VERIFIED_EMAIL",
          errorMessage: "Private raw SMTP response",
          recipient: "private@example.test",
          providerMessageId: "provider-token",
        }),
      },
      organisation: {
        ...emptyModel,
        findMany: async () => [{ id: "org-1", name: "Example Organisation" }],
      },
    }),
  });
  const res = response();
  await controller.getNotification({ params: { notificationId: "ATTEMPT:attempt-123" } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.notification.failureCode, "NO_VERIFIED_EMAIL");
  assert.equal(res.body.notification.failureReason, "No verified customer email was available.");
  assert.equal(res.body.notification.recipientReference, "CUS-120");
  assert.equal(JSON.stringify(res.body).includes("private@example.test"), false);
  assert.equal(JSON.stringify(res.body).includes("provider-token"), false);
  assert.equal(JSON.stringify(res.body).includes("Private raw SMTP response"), false);
});

test("summary separates SMTP acceptance from confirmed delivery and classifies skipped outcomes", async () => {
  const controller = createPlatformAdminNotificationsController({
    db: baseDb({
      emailDeliveryAttempt: {
        ...emptyModel,
        groupBy: async () => [
          { status: "SMTP_ACCEPTED", _count: { _all: 2 } },
          { status: "FAILED", _count: { _all: 1 } },
          { status: "PENDING", _count: { _all: 1 } },
          { status: "SKIPPED", _count: { _all: 1 } },
          { status: "DELIVERY_UNKNOWN", _count: { _all: 1 } },
          { status: "RETRY_SCHEDULED", _count: { _all: 1 } },
        ],
      },
      reminder: {
        ...emptyModel,
        groupBy: async () => [
          { status: "PENDING", deliveryStatus: "WAITING_FOR_VERIFIED_EMAIL", _count: { _all: 2 } },
          { status: "SENT", deliveryStatus: "SMTP_ACCEPTED", _count: { _all: 1 } },
          { status: "FAILED", deliveryStatus: "FAILED", _count: { _all: 1 } },
          { status: "CANCELLED", deliveryStatus: "CANCELLED", _count: { _all: 1 } },
        ],
      },
    }),
  });
  const res = response();
  await controller.getNotificationSummary({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.summary.totalNotifications, 12);
  assert.equal(res.body.summary.smtpAccepted, 3);
  assert.equal(res.body.summary.delivered, null);
  assert.equal(res.body.summary.deliveryConfirmationAvailable, false);
  assert.equal(res.body.summary.failed, 2);
  assert.equal(res.body.summary.pending, 2);
  assert.equal(res.body.summary.skipped, 3);
  assert.equal(res.body.summary.outcomeUnknown, 1);
  assert.equal(res.body.summary.cancelled, 1);
  assert.equal(res.body.summary.smtpAcceptanceRate, 60);
});

test("email templates are read-only, scoped to EMAIL, and preview content is sanitized", async () => {
  let query;
  const template = {
    id: "template-1",
    name: "Payment Reminder",
    triggerStage: "OVERDUE",
    channel: "EMAIL",
    subject: "Invoice reminder",
    body: "<script>alert(1)</script><b>Hello {{customerName}}</b> person@example.test",
    isActive: true,
    updatedAt: new Date("2026-12-01T10:00:00.000Z"),
    organisation: { id: "org-1", name: "Example Organisation" },
  };
  const controller = createPlatformAdminNotificationsController({
    db: baseDb({
      reminderTemplate: {
        ...emptyModel,
        findMany: async ({ where, orderBy }) => {
          query = { where, orderBy };
          return [template];
        },
        count: async () => 1,
        findFirst: async () => template,
      },
    }),
  });
  const list = response();
  await controller.listEmailTemplates({ query: { search: "Overdue" } }, list);
  assert.equal(list.statusCode, 200);
  assert.equal(query.where.AND[0].channel, "EMAIL");
  assert.deepEqual(query.orderBy, [{ updatedAt: "desc" }, { id: "desc" }]);
  assert.equal(list.body.templates[0].editable, false);
  assert.equal(list.body.templates[0].bodyPreview.includes("<script>"), false);
  assert.equal(list.body.templates[0].bodyPreview.includes("person@example.test"), false);
  assert.equal(list.body.templates[0].bodyPreview.includes("{{customerName}}"), true);

  const details = response();
  await controller.getEmailTemplate({ params: { templateId: "template-1" } }, details);
  assert.equal(details.statusCode, 200);
  assert.equal(details.body.template.subject, "Invoice reminder");
});

test("only persisted organisation automatic-reminder preferences are returned", async () => {
  let where;
  const controller = createPlatformAdminNotificationsController({
    db: baseDb({
      organisationSettings: {
        ...emptyModel,
        findMany: async (args) => {
          where = args.where;
          return [{
            organisationId: "org-1",
            escalationEnabled: true,
            escalationDays: 15,
            updatedAt: new Date("2026-12-02T00:00:00.000Z"),
            organisation: { id: "org-1", name: "Example Organisation" },
          }];
        },
        count: async () => 1,
      },
    }),
  });
  const res = response();
  await controller.getNotificationPreferences({ query: { search: "Example" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(where.organisation.is.name.contains, "Example");
  assert.deepEqual(res.body.preferences[0].automaticReminders, {
    enabled: true,
    escalationDays: 15,
  });
  assert.equal(res.body.editable, false);
  assert.ok(res.body.unsupportedCategories.includes("Receipt notifications"));
});

test("invalid inputs fail before database reads and database errors do not leak details", async () => {
  let called = false;
  const controller = createPlatformAdminNotificationsController({
    db: baseDb({
      emailDeliveryAttempt: {
        ...emptyModel,
        findMany: async () => { called = true; return []; },
      },
    }),
  });
  const invalid = response();
  await controller.listNotifications({
    query: { dateFrom: "2026-12-03", dateTo: "2026-12-01" },
  }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(called, false);

  const brokenController = createPlatformAdminNotificationsController({
    db: baseDb({
      emailDeliveryAttempt: {
        ...emptyModel,
        groupBy: async () => { throw new Error("SMTP password and database query details"); },
      },
    }),
  });
  const failure = response();
  await brokenController.getNotificationSummary({}, failure);
  assert.equal(failure.statusCode, 500);
  assert.equal(failure.body.message, "Unable to load platform notification data.");
  assert.equal(JSON.stringify(failure.body).includes("password"), false);
});
