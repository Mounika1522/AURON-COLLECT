import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import test, { after, before } from "node:test";
import prisma from "../config/prisma.js";
import { createCookieOriginGuard, PLATFORM_ADMIN_AUTH_COOKIE } from "../services/auth-cookie.service.js";
import {
  hashPlatformAdminSessionIdentifier,
  issuePlatformAdminSessionToken,
} from "../services/platform-admin-auth.service.js";
import platformAdminRoutes from "./platform-admin.routes.js";

const originalSecret = process.env.PLATFORM_ADMIN_JWT_SECRET;
const originalDelegates = {};
const sessionIdentifier = "reports-route-session";
const admin = {
  id: "reports-route-admin",
  email: "reports.admin@example.test",
  role: "AUDITOR",
  permissions: ["reports.read"],
  isActive: true,
  mfaEnabled: true,
  sessionVersion: 1,
};
let session;
let server;
let baseUrl;

const authenticatedRequest = (path) => fetch(`${baseUrl}${path}`, {
  headers: {
    Origin: "http://localhost:5173",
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
    id: "reports-session-row",
    platformAdminId: admin.id,
    sessionIdentifierHash: hashPlatformAdminSessionIdentifier(sessionIdentifier),
    purpose: "AUTHENTICATED",
    mfaVerifiedAt: new Date(),
    lastActivityAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    platformAdmin: admin,
  };
  for (const [model, methods] of Object.entries({
    platformAdmin: ["findUnique"],
    platformAdminSession: ["findUnique", "findFirst", "updateMany"],
  })) {
    originalDelegates[model] = {};
    for (const method of methods) originalDelegates[model][method] = prisma[model][method];
  }
  prisma.platformAdmin.findUnique = async () => admin;
  prisma.platformAdminSession.findUnique = async ({ where }) =>
    where.sessionIdentifierHash === session.sessionIdentifierHash ||
    where.id === session.id
      ? { ...session, platformAdmin: admin }
      : null;
  prisma.platformAdminSession.findFirst = async () => ({ createdAt: new Date() });
  prisma.platformAdminSession.updateMany = async () => ({ count: 1 });

  const app = express();
  app.use(express.json());
  app.use(createCookieOriginGuard(["http://localhost:5173"]));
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
    for (const [method, original] of Object.entries(methods)) prisma[model][method] = original;
  }
  if (originalSecret === undefined) delete process.env.PLATFORM_ADMIN_JWT_SECRET;
  else process.env.PLATFORM_ADMIN_JWT_SECRET = originalSecret;
});

test("report reads require an authenticated, MFA-complete Platform Admin session and reports.read", async () => {
  const anonymous = await fetch(`${baseUrl}/api/platform-admin/reports?category=bad`);
  assert.equal(anonymous.status, 401);

  session.mfaVerifiedAt = null;
  const missingMfa = await authenticatedRequest("/api/platform-admin/reports?category=bad");
  assert.equal(missingMfa.status, 401);
  session.mfaVerifiedAt = new Date();

  const permissions = admin.permissions;
  admin.permissions = [];
  const denied = await authenticatedRequest("/api/platform-admin/reports?category=bad");
  assert.equal(denied.status, 403);
  admin.permissions = permissions;

  const report = await authenticatedRequest("/api/platform-admin/reports?category=bad");
  assert.equal(report.status, 400);
  const exportResponse = await authenticatedRequest("/api/platform-admin/reports/export?category=bad");
  assert.equal(exportResponse.status, 400);
});
