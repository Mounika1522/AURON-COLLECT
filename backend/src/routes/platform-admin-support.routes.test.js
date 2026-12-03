import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import test, { after, before } from "node:test";
import prisma from "../config/prisma.js";
import { PLATFORM_ADMIN_AUTH_COOKIE } from "../services/auth-cookie.service.js";
import {
  hashPlatformAdminSessionIdentifier,
  issuePlatformAdminSessionToken,
} from "../services/platform-admin-auth.service.js";
import platformAdminRoutes from "./platform-admin.routes.js";

const originalSecret = process.env.PLATFORM_ADMIN_JWT_SECRET;
const originalDelegates = {};
const originalSupportTicket = prisma.supportTicket;
const originalSupportTicketActivity = prisma.supportTicketActivity;
const sessionIdentifier = "support-route-session";
const admin = {
  id: "support-route-admin",
  email: "support-admin@example.test",
  role: "SUPPORT_AGENT",
  permissions: ["support.read"],
  isActive: true,
  mfaEnabled: true,
  sessionVersion: 1,
};
let session;
let listQuery;
let server;
let baseUrl;

const authenticatedRequest = (path, options = {}) => fetch(`${baseUrl}${path}`, {
  ...options,
  headers: {
    ...(options.headers || {}),
    Cookie: `${PLATFORM_ADMIN_AUTH_COOKIE}=${issuePlatformAdminSessionToken({
      adminId: admin.id,
      sessionIdentifier,
      sessionVersion: admin.sessionVersion,
      expiresAt: new Date(Date.now() + 60_000),
    })}`,
  },
});

before(async () => {
  process.env.PLATFORM_ADMIN_JWT_SECRET = crypto.randomBytes(48).toString("base64url");
  session = {
    id: "support-session-row",
    platformAdminId: admin.id,
    sessionIdentifierHash: hashPlatformAdminSessionIdentifier(sessionIdentifier),
    purpose: "AUTHENTICATED",
    mfaVerifiedAt: new Date(),
    lastActivityAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    platformAdmin: admin,
  };
  const methods = {
    platformAdminSession: ["findUnique", "updateMany"],
  };
  for (const [model, names] of Object.entries(methods)) {
    originalDelegates[model] = {};
    for (const name of names) originalDelegates[model][name] = prisma[model][name];
  }
  prisma.platformAdminSession.findUnique = async () => session;
  prisma.platformAdminSession.updateMany = async () => ({ count: 1 });
  prisma.supportTicket = {
    groupBy: async ({ by }) => by[0] === "status"
      ? [{ status: "OPEN", _count: { _all: 1 } }]
      : [{ priority: "HIGH", _count: { _all: 1 } }],
    count: async () => 1,
    findMany: async (query) => {
      listQuery = query;
      return [{
        id: "ticket-1",
        ticketNumber: "AC-2026-ABCDEF0123",
        subject: "Invoice help",
      }];
    },
  };
  prisma.supportTicketActivity = { findMany: async () => [] };

  const app = express();
  app.use(express.json());
  app.use("/api/platform-admin", platformAdminRoutes);
  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server?.close((error) => error ? reject(error) : resolve());
  });
  for (const [model, methods] of Object.entries(originalDelegates)) {
    for (const [name, original] of Object.entries(methods)) prisma[model][name] = original;
  }
  if (originalSupportTicket === undefined) delete prisma.supportTicket;
  else prisma.supportTicket = originalSupportTicket;
  if (originalSupportTicketActivity === undefined) delete prisma.supportTicketActivity;
  else prisma.supportTicketActivity = originalSupportTicketActivity;
  if (originalSecret === undefined) delete process.env.PLATFORM_ADMIN_JWT_SECRET;
  else process.env.PLATFORM_ADMIN_JWT_SECRET = originalSecret;
});

test("Platform Admin support routes require authentication, completed MFA, and support.read", async () => {
  const unauthenticated = await fetch(`${baseUrl}/api/platform-admin/support/analytics`);
  assert.equal(unauthenticated.status, 401);

  session.mfaVerifiedAt = null;
  const missingMfa = await authenticatedRequest("/api/platform-admin/support/analytics");
  assert.equal(missingMfa.status, 401);
  session.mfaVerifiedAt = new Date();

  const originalPermissions = admin.permissions;
  admin.permissions = [];
  const denied = await authenticatedRequest("/api/platform-admin/support/analytics");
  assert.equal(denied.status, 403);
  admin.permissions = originalPermissions;

  const response = await authenticatedRequest("/api/platform-admin/support/analytics");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.metrics.total, 1);
  assert.equal(body.metrics.open, 1);
});

test("Platform Admin ticket listing applies server-side filters and stable pagination", async () => {
  const response = await authenticatedRequest(
    "/api/platform-admin/support/tickets?view=unassigned&page=2&pageSize=10&sortBy=updatedAt",
  );
  assert.equal(response.status, 200);
  assert.equal(listQuery.where.assignedAdminId, null);
  assert.deepEqual(listQuery.orderBy, [{ updatedAt: "desc" }, { id: "asc" }]);
  assert.equal(listQuery.skip, 10);
  assert.equal(listQuery.take, 10);
});

test("support.manage is required for ticket mutations", async () => {
  const response = await authenticatedRequest("/api/platform-admin/support/tickets/ticket-1/status", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "RESOLVED" }),
  });
  assert.equal(response.status, 403);
});
