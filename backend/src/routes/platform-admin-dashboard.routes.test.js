import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import { after, test } from "node:test";
import prisma from "../config/prisma.js";
import { PLATFORM_ADMIN_AUTH_COOKIE } from "../services/auth-cookie.service.js";
import { issuePlatformAdminSessionToken } from "../services/platform-admin-auth.service.js";
import platformAdminRoutes from "./platform-admin.routes.js";

const originalJwtSecret = process.env.PLATFORM_ADMIN_JWT_SECRET;
process.env.PLATFORM_ADMIN_JWT_SECRET = crypto.randomBytes(32).toString("base64url");

after(() => {
  if (originalJwtSecret === undefined) {
    delete process.env.PLATFORM_ADMIN_JWT_SECRET;
  } else {
    process.env.PLATFORM_ADMIN_JWT_SECRET = originalJwtSecret;
  }
});

const startServer = async (t) => {
  const app = express();
  app.use("/api/platform-admin", platformAdminRoutes);
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
};

const installSession = (role, permissions = []) => {
  const now = new Date();
  const adminId = "dashboard-test-admin";
  const sessionIdentifier = "dashboard-test-session";
  const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);
  const originalFindUnique = prisma.platformAdminSession.findUnique;
  prisma.platformAdminSession.findUnique = async () => ({
    id: "dashboard-test-session-id",
    platformAdminId: adminId,
    purpose: "AUTHENTICATED",
    mfaVerifiedAt: now,
    revokedAt: null,
    expiresAt,
    lastActivityAt: now,
    platformAdmin: {
      id: adminId,
      email: "dashboard-test@example.test",
      role,
      permissions,
      isActive: true,
      mfaEnabled: true,
      sessionVersion: 1,
    },
  });
  const token = issuePlatformAdminSessionToken({
    adminId,
    sessionIdentifier,
    sessionVersion: 1,
    expiresAt,
  });
  return {
    cookie: `${PLATFORM_ADMIN_AUTH_COOKIE}=${token}`,
    restore: () => {
      prisma.platformAdminSession.findUnique = originalFindUnique;
    },
  };
};

test("dashboard metrics endpoint rejects unauthenticated requests", async (t) => {
  const baseUrl = await startServer(t);
  const response = await fetch(`${baseUrl}/api/platform-admin/dashboard/metrics`);

  assert.equal(response.status, 401);
  assert.equal((await response.json()).success, false);
});

test("dashboard metrics endpoint denies authenticated admins without dashboard.read", async (t) => {
  const baseUrl = await startServer(t);
  const session = installSession("AUDITOR", []);
  t.after(session.restore);

  const response = await fetch(`${baseUrl}/api/platform-admin/dashboard/metrics`, {
    headers: { Cookie: session.cookie },
  });

  assert.equal(response.status, 403);
  assert.equal((await response.json()).success, false);
});
