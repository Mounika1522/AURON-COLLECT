import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import test, { after, before } from "node:test";
import prisma from "../config/prisma.js";
import platformAdminRoutes from "./platform-admin.routes.js";
import { createCookieOriginGuard, PLATFORM_ADMIN_AUTH_COOKIE } from "../services/auth-cookie.service.js";
import {
  issuePlatformAdminSessionToken,
  hashPlatformAdminSessionIdentifier,
} from "../services/platform-admin-auth.service.js";

const originalEnvironment = process.env.PLATFORM_ADMIN_JWT_SECRET;
const originalDelegates = {};
const sessionIdentifier = "profile-route-session";
const admin = {
  id: "profile-admin-route-test",
  email: "profile.admin@example.test",
  role: "AUDITOR",
  permissions: ["profile.read"],
  isActive: true,
  mfaEnabled: true,
  sessionVersion: 4,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-02T00:00:00.000Z"),
  displayName: "Profile Auditor",
};
let session;
let server;
let baseUrl;
let requestSequence = 1;

const request = (path, options = {}) => {
  const ip = `198.51.100.${requestSequence}`;
  requestSequence = requestSequence % 200 + 1;
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      Origin: "http://localhost:5173",
      "X-Forwarded-For": ip,
      Cookie: `${PLATFORM_ADMIN_AUTH_COOKIE}=${issuePlatformAdminSessionToken({
        adminId: admin.id,
        sessionIdentifier,
        sessionVersion: admin.sessionVersion,
        expiresAt: new Date(Date.now() + 60_000),
      })}`,
      ...options.headers,
    },
  });
};

before(async () => {
  process.env.PLATFORM_ADMIN_JWT_SECRET = crypto.randomBytes(48).toString("base64url");
  session = {
    id: "profile-session-row",
    platformAdminId: admin.id,
    sessionIdentifierHash: hashPlatformAdminSessionIdentifier(sessionIdentifier),
    purpose: "AUTHENTICATED",
    mfaVerifiedAt: new Date(),
    createdAt: new Date("2026-01-02T00:00:00.000Z"),
    lastActivityAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    platformAdmin: admin,
  };
  const delegates = {
    platformAdmin: ["findUnique"],
    platformAdminSession: ["findUnique", "findFirst", "updateMany"],
  };
  for (const [model, methods] of Object.entries(delegates)) {
    originalDelegates[model] = {};
    for (const method of methods) {
      originalDelegates[model][method] = prisma[model][method];
    }
  }
  prisma.platformAdmin.findUnique = async () => admin;
  prisma.platformAdminSession.findUnique = async ({ where }) =>
    where.sessionIdentifierHash === session.sessionIdentifierHash ||
    where.id === session.id
      ? { ...session, platformAdmin: admin }
      : null;
  prisma.platformAdminSession.findFirst = async () => ({ createdAt: session.createdAt });
  prisma.platformAdminSession.updateMany = async ({ where, data }) => {
    if (where.id !== session.id || session.revokedAt) return { count: 0 };
    Object.assign(session, data);
    return { count: 1 };
  };

  const app = express();
  app.set("trust proxy", 1);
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
    for (const [method, original] of Object.entries(methods)) {
      prisma[model][method] = original;
    }
  }
  if (originalEnvironment === undefined) delete process.env.PLATFORM_ADMIN_JWT_SECRET;
  else process.env.PLATFORM_ADMIN_JWT_SECRET = originalEnvironment;
});

test("profile endpoints require the independent Platform Admin session and completed MFA", async () => {
  const anonymous = await fetch(`${baseUrl}/api/platform-admin/profile`);
  assert.equal(anonymous.status, 401);

  session.mfaVerifiedAt = null;
  const missingMfa = await request("/api/platform-admin/profile");
  assert.equal(missingMfa.status, 401);
  session.mfaVerifiedAt = new Date();
});

test("profile reads require profile.read and never return credentials", async () => {
  const response = await request("/api/platform-admin/profile");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.profile.displayName, admin.displayName);
  assert.equal(body.profile.email, admin.email);
  assert.equal(body.profile.role, "AUDITOR");
  assert.equal(JSON.stringify(body).includes("passwordHash"), false);
  assert.equal(JSON.stringify(body).includes("mfaSecret"), false);
  assert.equal(JSON.stringify(body).includes("permissions"), false);

});

test("profile mutation endpoints enforce security.manage authorization", async () => {
  const permissions = admin.permissions;
  admin.permissions = [];
  const readDenied = await request("/api/platform-admin/profile");
  assert.equal(readDenied.status, 403);
  admin.permissions = permissions;

  const response = await request("/api/platform-admin/profile", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ displayName: "Changed Name" }),
  });
  assert.equal(response.status, 403);
});

test("profile mutations are rate limited", async () => {
  const token = issuePlatformAdminSessionToken({
    adminId: admin.id,
    sessionIdentifier,
    sessionVersion: admin.sessionVersion,
    expiresAt: new Date(Date.now() + 60_000),
  });
  const statuses = [];
  for (let attempt = 0; attempt < 11; attempt += 1) {
    const response = await fetch(`${baseUrl}/api/platform-admin/profile`, {
      method: "PATCH",
      headers: {
        Origin: "http://localhost:5173",
        "X-Forwarded-For": "203.0.113.201",
        Cookie: `${PLATFORM_ADMIN_AUTH_COOKIE}=${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ displayName: "Rate Limit Test" }),
    });
    statuses.push(response.status);
  }
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(403));
  assert.equal(statuses[10], 429);
});
