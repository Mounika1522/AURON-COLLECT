import assert from "node:assert/strict";
import test from "node:test";
import {
  canTransitionSupportTicket,
  createSupportTicketNumber,
  isPlatformAdminEligibleForSupport,
  parseBusinessTicketFilters,
  parseCreateTicketInput,
  parsePlatformTicketFilters,
  parsePriorityInput,
  parseReplyInput,
  parseStatusInput,
  SupportTicketError,
} from "./support-ticket.service.js";

test("support ticket input validation accepts supported values and rejects unsafe fields", () => {
  assert.deepEqual(
    parseCreateTicketInput({
      subject: "Unable to access an invoice",
      description: "The invoice page is unavailable.\nPlease investigate.",
      category: "INVOICE_ISSUES",
    }),
    {
      subject: "Unable to access an invoice",
      description: "The invoice page is unavailable.\nPlease investigate.",
      category: "INVOICE_ISSUES",
    },
  );
  assert.equal(parseReplyInput({ message: "We still need assistance." }).isInternal, false);
  assert.equal(parseReplyInput({ message: "Private note" }, { internal: true }).isInternal, true);
  assert.equal(parsePriorityInput({ priority: "URGENT" }), "URGENT");
  assert.equal(parseStatusInput({ status: "WAITING_FOR_BUSINESS" }), "WAITING_FOR_BUSINESS");

  assert.throws(
    () => parseCreateTicketInput({
      subject: "Help",
      description: "Please help",
      category: "OTHER",
      requesterId: "another-user",
    }),
    SupportTicketError,
  );
  assert.throws(() => parseCreateTicketInput({
    subject: "Help",
    description: "",
    category: "OTHER",
  }), SupportTicketError);
  assert.throws(() => parseReplyInput({ message: "x".repeat(5001) }), SupportTicketError);
  assert.throws(() => parsePriorityInput({ priority: "CRITICAL" }), SupportTicketError);
  assert.throws(() => parseStatusInput({ status: "ANYTHING" }), SupportTicketError);
});

test("business ticket filters enforce paging bounds and stable supported sorting", () => {
  assert.deepEqual(parseBusinessTicketFilters({
    status: "OPEN",
    page: "3",
    pageSize: "25",
    sortBy: "updatedAt",
    sortDirection: "asc",
  }), {
    page: 3,
    pageSize: 25,
    sortDirection: "asc",
    status: "OPEN",
    sortBy: "updatedAt",
  });
  assert.throws(() => parseBusinessTicketFilters({ page: "0" }), SupportTicketError);
  assert.throws(() => parseBusinessTicketFilters({ pageSize: "101" }), SupportTicketError);
  assert.throws(() => parseBusinessTicketFilters({ sortBy: "password" }), SupportTicketError);
});

test("Platform Admin ticket filters validate dates and include deterministic ordering", () => {
  const filters = parsePlatformTicketFilters({
    search: "overdue invoice",
    organisationId: "org-1",
    category: "BILLING_SUBSCRIPTION",
    priority: "HIGH",
    createdFrom: "2026-03-01",
    createdTo: "2026-03-31",
    view: "assigned-to-me",
    sortBy: "organisation",
    sortDirection: "desc",
  }, "admin-1");
  assert.deepEqual(filters.orderBy, [
    { organisation: { name: "desc" } },
    { id: "asc" },
  ]);
  assert.equal(filters.where.organisationId, "org-1");
  assert.equal(filters.where.assignedAdminId, "admin-1");
  assert.equal(filters.where.createdAt.gte.toISOString(), "2026-03-01T00:00:00.000Z");
  assert.equal(filters.where.createdAt.lt.toISOString(), "2026-04-01T00:00:00.000Z");
  assert.equal(filters.where.OR.length, 4);
  assert.throws(
    () => parsePlatformTicketFilters({ createdFrom: "2026-02-31" }, "admin-1"),
    SupportTicketError,
  );
  assert.throws(
    () => parsePlatformTicketFilters({ unexpected: "filter" }, "admin-1"),
    SupportTicketError,
  );
  assert.throws(
    () => parsePlatformTicketFilters({
      view: "high-priority",
      priority: "LOW",
    }, "admin-1"),
    SupportTicketError,
  );
});

test("ticket lifecycle is explicit and closed tickets are terminal", () => {
  assert.equal(canTransitionSupportTicket("OPEN", "IN_PROGRESS"), true);
  assert.equal(canTransitionSupportTicket("RESOLVED", "OPEN"), true);
  assert.equal(canTransitionSupportTicket("CLOSED", "OPEN"), false);
  assert.equal(canTransitionSupportTicket("OPEN", "CLOSED"), true);
});

test("support assignment accepts only active MFA-enabled Platform Admins with support permissions", () => {
  assert.equal(isPlatformAdminEligibleForSupport({
    role: "PLATFORM_ADMIN",
    isActive: true,
    mfaEnabled: true,
  }), true);
  assert.equal(isPlatformAdminEligibleForSupport({
    role: "SUPPORT_AGENT",
    permissions: ["support.manage"],
    isActive: true,
    mfaEnabled: true,
  }), true);
  assert.equal(isPlatformAdminEligibleForSupport({
    role: "SUPPORT_AGENT",
    permissions: ["support.manage"],
    isActive: false,
    mfaEnabled: true,
  }), false);
  assert.equal(isPlatformAdminEligibleForSupport({
    role: "SUPPORT_AGENT",
    permissions: ["support.manage"],
    isActive: true,
    mfaEnabled: false,
  }), false);
  assert.equal(isPlatformAdminEligibleForSupport({
    role: "SUPPORT_AGENT",
    permissions: ["users.manage"],
    isActive: true,
    mfaEnabled: true,
  }), false);
});

test("support ticket references include a date and a random, non-secret identifier", () => {
  const number = createSupportTicketNumber(new Date("2026-04-15T00:00:00.000Z"));
  assert.match(number, /^AC-2026-[0-9A-F]{16}$/);
});
