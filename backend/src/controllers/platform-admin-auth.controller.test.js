import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import test, { after, before } from "node:test";
import prisma from "../config/prisma.js";
import platformAdminRoutes from "../routes/platform-admin.routes.js";
import { createCookieOriginGuard } from "../services/auth-cookie.service.js";
import {
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotpCode,
} from "../services/platform-admin-crypto.service.js";
import {
  PLATFORM_ADMIN_JWT_AUDIENCE,
  PLATFORM_ADMIN_JWT_ISSUER,
  hashPlatformAdminSessionIdentifier,
} from "../services/platform-admin-auth.service.js";

const state = {
  admin: null,
  sessions: [],
  recoveryCodes: [],
  auditEvents: [],
};
const password = "Platform-Admin-Test-Password-94!";
const originalDelegates = {};
const originalTransaction = prisma.$transaction;
const originalEnvironment = {
  PLATFORM_ADMIN_JWT_SECRET: process.env.PLATFORM_ADMIN_JWT_SECRET,
  PLATFORM_ADMIN_MFA_ENCRYPTION_KEY:
    process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY,
};
let server;
let baseUrl;
let ipSequence = 1;

const matchesWhere = (record, where = {}) =>
  Object.entries(where).every(([key, expected]) => {
    const actual = record[key];
    if (expected && typeof expected === "object" && !(expected instanceof Date)) {
      if (expected.gt) return actual > expected.gt;
      if (expected.gte) return actual >= expected.gte;
      if (expected.lt) return actual < expected.lt;
      if (expected.lte) return actual <= expected.lte;
      return false;
    }
    if (actual instanceof Date && expected instanceof Date) {
      return actual.getTime() === expected.getTime();
    }
    return actual === expected;
  });

const applyData = (record, data) => {
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === "object" && Number.isInteger(value.increment)) {
      record[key] += value.increment;
    } else {
      record[key] = value;
    }
  }
};

const createAdmin = async (overrides = {}) => ({
  id: "platform-admin-test",
  email: "platform.admin@company.example",
  passwordHash: await bcrypt.hash(password, 4),
  isActive: true,
  mfaEnabled: false,
  mfaSecretEncrypted: null,
  mfaLastTotpCounter: null,
  sessionVersion: 0,
  failedLoginAttempts: 0,
  lockedUntil: null,
  role: "PLATFORM_ADMIN",
  permissions: [],
  ...overrides,
});

const resetState = async (overrides = {}) => {
  state.admin = await createAdmin(overrides);
  state.sessions = [];
  state.recoveryCodes = [];
  state.auditEvents = [];
};

const cookieFrom = (response) =>
  (response.headers.get("set-cookie") || "").split(";", 1)[0];

const request = (path, { headers = {}, ...options } = {}) => {
  const ip = `198.51.100.${ipSequence}`;
  ipSequence = (ipSequence % 250) + 1;
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      Origin: "http://localhost:5173",
      "X-Forwarded-For": ip,
      ...headers,
    },
  });
};

const postJson = (path, body, headers = {}) =>
  request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

const createSessionToken = (sessionIdentifier, { expiresIn = "1h" } = {}) =>
  jwt.sign(
    {
      sid: sessionIdentifier,
      sessionVersion: state.admin.sessionVersion,
      tokenUse: "platform-admin-session",
    },
    process.env.PLATFORM_ADMIN_JWT_SECRET,
    {
      algorithm: "HS256",
      issuer: PLATFORM_ADMIN_JWT_ISSUER,
      audience: PLATFORM_ADMIN_JWT_AUDIENCE,
      subject: state.admin.id,
      expiresIn,
    },
  );

before(async () => {
  process.env.PLATFORM_ADMIN_JWT_SECRET = crypto.randomBytes(48).toString("base64url");
  process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY =
    crypto.randomBytes(32).toString("base64");

  const delegates = [
    "platformAdmin",
    "platformAdminSession",
    "platformAdminRecoveryCode",
  ];
  for (const name of delegates) {
    originalDelegates[name] = {};
    for (const method of Object.keys(prisma[name])) {
      if (typeof prisma[name][method] === "function") {
        originalDelegates[name][method] = prisma[name][method];
      }
    }
  }

  prisma.platformAdmin.findUnique = async ({ where }) => {
    if (where.email) return state.admin?.email === where.email ? state.admin : null;
    return state.admin?.id === where.id ? state.admin : null;
  };
  prisma.platformAdmin.updateMany = async ({ where, data }) => {
    if (!state.admin || !matchesWhere(state.admin, where)) return { count: 0 };
    applyData(state.admin, data);
    return { count: 1 };
  };

  prisma.platformAdminSession.create = async ({ data }) => {
    const session = {
      id: crypto.randomUUID(),
      pendingMfaSecretEncrypted: null,
      mfaAttempts: 0,
      mfaVerifiedAt: null,
      ...data,
      revokedAt: null,
    };
    state.sessions.push(session);
    return session;
  };
  prisma.platformAdminSession.findUnique = async ({ where }) => {
    const session = state.sessions.find((item) =>
      item.sessionIdentifierHash === where.sessionIdentifierHash,
    );
    return session
      ? { ...session, platformAdmin: state.admin }
      : null;
  };
  prisma.platformAdminSession.updateMany = async ({ where, data }) => {
    const session = state.sessions.find((item) => matchesWhere(item, where));
    if (!session) return { count: 0 };
    applyData(session, data);
    return { count: 1 };
  };

  prisma.platformAdminRecoveryCode.findFirst = async ({ where }) =>
    state.recoveryCodes.find((item) => matchesWhere(item, where)) || null;
  prisma.platformAdminRecoveryCode.updateMany = async ({ where, data }) => {
    const matching = state.recoveryCodes.filter((item) => matchesWhere(item, where));
    for (const code of matching) applyData(code, data);
    return { count: matching.length };
  };
  prisma.platformAdminRecoveryCode.createMany = async ({ data }) => {
    state.recoveryCodes.push(
      ...data.map((item) => ({
        id: crypto.randomUUID(),
        createdAt: new Date(),
        usedAt: null,
        ...item,
      })),
    );
    return { count: data.length };
  };

  prisma.$transaction = async (callback) =>
    callback({
      platformAdmin: prisma.platformAdmin,
      platformAdminSession: prisma.platformAdminSession,
      platformAdminRecoveryCode: prisma.platformAdminRecoveryCode,
      platformAuditLog: {
        create: async ({ data }) => {
          state.auditEvents.push(data);
          return data;
        },
      },
    });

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
  for (const [name, methods] of Object.entries(originalDelegates)) {
    for (const [method, original] of Object.entries(methods)) {
      prisma[name][method] = original;
    }
  }
  prisma.$transaction = originalTransaction;
  for (const [key, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("password login requires MFA setup and enrollment grants only an MFA-verified session", async () => {
  await resetState();
  const loginResponse = await postJson("/api/platform-admin/auth/login", {
    email: " PLATFORM.ADMIN@COMPANY.EXAMPLE ",
    password,
  });
  assert.equal(loginResponse.status, 200);
  assert.equal(loginResponse.headers.get("cache-control"), "no-store");
  const loginBody = await loginResponse.json();
  assert.equal(loginBody.mfaSetupRequired, true);
  assert.equal(typeof loginBody.setupToken, "string");
  assert.equal(loginResponse.headers.get("set-cookie"), null);

  const unauthenticatedMe = await request("/api/platform-admin/auth/me", {
    headers: { Cookie: `auron_platform_admin_session=${loginBody.setupToken}` },
  });
  assert.equal(unauthenticatedMe.status, 401);

  const enrollmentResponse = await postJson(
    "/api/platform-admin/auth/mfa/enroll",
    { setupToken: loginBody.setupToken },
  );
  assert.equal(
    enrollmentResponse.status,
    200,
    await enrollmentResponse.clone().text(),
  );
  assert.equal(enrollmentResponse.headers.get("cache-control"), "no-store");
  const enrollment = await enrollmentResponse.json();
  assert.match(enrollment.qrCodeDataUrl, /^data:image\/png;base64,/);
  assert.match(enrollment.manualEntryKey, /^[A-Z2-7]+$/);

  const verifyResponse = await postJson(
    "/api/platform-admin/auth/mfa/verify",
    {
      setupToken: loginBody.setupToken,
      code: generateTotpCode(enrollment.manualEntryKey),
    },
  );
  assert.equal(verifyResponse.status, 200);
  const verifyBody = await verifyResponse.json();
  assert.equal(verifyBody.recoveryCodes.length, 10);
  assert.equal(state.admin.mfaEnabled, true);
  assert.notEqual(state.admin.mfaSecretEncrypted, enrollment.manualEntryKey);
  assert.equal(
    decryptMfaSecret(state.admin.mfaSecretEncrypted, state.admin.id),
    enrollment.manualEntryKey,
  );
  assert.ok(state.recoveryCodes.every((item) => item.codeHash !== verifyBody.recoveryCodes[0]));

  const platformCookie = cookieFrom(verifyResponse);
  assert.match(platformCookie, /^auron_platform_admin_session=/);
  const meResponse = await request("/api/platform-admin/auth/me", {
    headers: { Cookie: platformCookie },
  });
  assert.equal(meResponse.status, 200);
  assert.equal((await meResponse.json()).admin.mfaEnabled, true);

  const logoutResponse = await postJson(
    "/api/platform-admin/auth/logout",
    {},
    { Cookie: platformCookie },
  );
  assert.equal(logoutResponse.status, 200);
  assert.ok(state.sessions[0].revokedAt instanceof Date);

  const firstRecoveryCode = verifyBody.recoveryCodes[0];
  const recoveryLogin = await postJson("/api/platform-admin/auth/login", {
    email: state.admin.email,
    password,
    recoveryCode: firstRecoveryCode,
  });
  assert.equal(recoveryLogin.status, 200);
  assert.ok(state.recoveryCodes.find((item) =>
    item.codeHash === crypto.createHash("sha256")
      .update(firstRecoveryCode.replace(/-/g, ""))
      .digest("hex")
  ).usedAt instanceof Date);

  await postJson(
    "/api/platform-admin/auth/logout",
    {},
    { Cookie: cookieFrom(recoveryLogin) },
  );
  const reusedRecoveryCode = await postJson("/api/platform-admin/auth/login", {
    email: state.admin.email,
    password,
    recoveryCode: firstRecoveryCode,
  });
  assert.equal(reusedRecoveryCode.status, 401);
});

test("MFA-enabled login accepts a current TOTP code and returns only a dedicated cookie", async () => {
  const secret = "JBSWY3DPEHPK3PXP";
  await resetState({
    mfaEnabled: true,
    mfaSecretEncrypted: encryptMfaSecret(secret, "platform-admin-test"),
  });

  const totpCode = generateTotpCode(secret);
  const response = await postJson("/api/platform-admin/auth/login", {
    email: state.admin.email,
    password,
    totpCode,
  });
  assert.equal(response.status, 200);
  assert.match(cookieFrom(response), /^auron_platform_admin_session=/);
  assert.equal((await response.json()).admin.email, state.admin.email);

  const replayedCode = await postJson("/api/platform-admin/auth/login", {
    email: state.admin.email,
    password,
    totpCode,
  });
  assert.equal(replayedCode.status, 401);
});

test("recovery-code regeneration requires a fresh TOTP, replaces old hashes, and audits no values", async () => {
  const secret = "JBSWY3DPEHPK3PXP";
  await resetState({
    mfaEnabled: true,
    mfaSecretEncrypted: encryptMfaSecret(secret, "platform-admin-test"),
  });
  state.recoveryCodes = [
    { id: "old-recovery-1", platformAdminId: state.admin.id, codeHash: "old-hash-1", usedAt: null },
    { id: "old-recovery-2", platformAdminId: state.admin.id, codeHash: "old-hash-2", usedAt: null },
  ];
  const sessionIdentifier = "recovery-rotation-session";
  state.sessions.push({
    id: "recovery-rotation-session-row",
    platformAdminId: state.admin.id,
    sessionIdentifierHash: hashPlatformAdminSessionIdentifier(sessionIdentifier),
    purpose: "AUTHENTICATED",
    mfaVerifiedAt: new Date(),
    createdAt: new Date(),
    lastActivityAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
  });
  const cookie = `auron_platform_admin_session=${createSessionToken(sessionIdentifier)}`;
  const response = await postJson(
    "/api/platform-admin/auth/mfa/recovery-codes/regenerate",
    { totpCode: generateTotpCode(secret) },
    { Cookie: cookie },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.recoveryCodes.length, 10);
  assert.ok(state.recoveryCodes.slice(0, 2).every((item) => item.usedAt instanceof Date));
  assert.ok(state.recoveryCodes.slice(2).every((item) => item.codeHash !== body.recoveryCodes[0]));
  assert.equal(state.auditEvents.at(-1).action, "PLATFORM_ADMIN_RECOVERY_CODES_REGENERATED");
  assert.equal(JSON.stringify(state.auditEvents).includes(body.recoveryCodes[0]), false);
});

test("invalid and inactive credentials are rejected without issuing sessions", async () => {
  await resetState();
  const invalid = await postJson("/api/platform-admin/auth/login", {
    email: state.admin.email,
    password: "incorrect password",
  });
  assert.equal(invalid.status, 401);
  assert.equal(state.sessions.length, 0);

  await resetState({ isActive: false });
  const inactive = await postJson("/api/platform-admin/auth/login", {
    email: state.admin.email,
    password,
  });
  assert.equal(inactive.status, 401);
  assert.equal(state.sessions.length, 0);
});

test("staff/customer cookies and Bearer tokens cannot authenticate platform routes", async () => {
  await resetState();
  const anonymous = await request("/api/platform-admin/auth/me");
  const staffCookie = await request("/api/platform-admin/auth/me", {
    headers: { Cookie: "auron_staff_session=staff-token" },
  });
  const customerCookie = await request("/api/platform-admin/auth/me", {
    headers: { Cookie: "auron_customer_session=customer-token" },
  });
  assert.equal(staffCookie.status, 401);
  assert.equal(customerCookie.status, 401);

  const staffJwt = jwt.sign(
    { userId: "staff-id", organisationId: "org-id", role: "OWNER" },
    "staff-signing-secret",
  );
  const customerJwt = jwt.sign(
    { tokenType: "CUSTOMER_PORTAL", accountId: "customer-account" },
    "customer-signing-secret",
  );
  assert.equal(anonymous.status, 401);
  for (const role of ["OWNER", "ADMIN", "USER"]) {
    const roleToken = jwt.sign(
      {
        userId: `${role.toLowerCase()}-id`,
        organisationId: "business-organisation-id",
        role,
      },
      "staff-signing-secret",
    );
    const response = await request("/api/platform-admin/auth/me", {
      headers: { Authorization: `Bearer ${roleToken}` },
    });
    assert.equal(response.status, 401);
  }
  for (const token of [staffJwt, customerJwt, createSessionToken("platform-session")]) {
    const response = await request("/api/platform-admin/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, 401);
  }
  for (const token of [staffJwt, customerJwt]) {
    const response = await request("/api/platform-admin/auth/me", {
      headers: { Cookie: `auron_platform_admin_session=${token}` },
    });
    assert.equal(response.status, 401);
  }

  const noRegistration = await postJson(
    "/api/platform-admin/auth/register",
    { email: state.admin.email, password, role: "PLATFORM_ADMIN" },
  );
  assert.equal(noRegistration.status, 401);
  assert.equal(state.sessions.length, 0);
});

test("inactive, expired, revoked and unverified sessions are rejected", async () => {
  await resetState({
    mfaEnabled: true,
    mfaSecretEncrypted: encryptMfaSecret(
      "JBSWY3DPEHPK3PXP",
      "platform-admin-test",
    ),
  });
  const now = new Date();
  const addSession = (id, overrides = {}) => {
    const sessionIdentifier = id;
    state.sessions.push({
      id,
      platformAdminId: state.admin.id,
      sessionIdentifierHash: hashPlatformAdminSessionIdentifier(sessionIdentifier),
      purpose: "AUTHENTICATED",
      pendingMfaSecretEncrypted: null,
      mfaAttempts: 0,
      mfaVerifiedAt: now,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 60_000),
      lastActivityAt: now,
      revokedAt: null,
      ...overrides,
    });
    return sessionIdentifier;
  };

  const expiredId = addSession("expired-session", {
    expiresAt: new Date(now.getTime() - 1000),
  });
  const expiredResponse = await request("/api/platform-admin/auth/me", {
    headers: { Cookie: `auron_platform_admin_session=${createSessionToken(expiredId)}` },
  });
  assert.equal(expiredResponse.status, 401);

  const expiredJwtId = addSession("expired-jwt-session");
  const expiredJwt = createSessionToken(expiredJwtId, { expiresIn: -1 });
  const expiredJwtResponse = await request("/api/platform-admin/auth/me", {
    headers: { Cookie: `auron_platform_admin_session=${expiredJwt}` },
  });
  assert.equal(expiredJwtResponse.status, 401);

  const revokedId = addSession("revoked-session", { revokedAt: now });
  const revokedResponse = await request("/api/platform-admin/auth/me", {
    headers: { Cookie: `auron_platform_admin_session=${createSessionToken(revokedId)}` },
  });
  assert.equal(revokedResponse.status, 401);

  const unverifiedId = addSession("unverified-session", { mfaVerifiedAt: null });
  const unverifiedResponse = await request("/api/platform-admin/auth/me", {
    headers: { Cookie: `auron_platform_admin_session=${createSessionToken(unverifiedId)}` },
  });
  assert.equal(unverifiedResponse.status, 401);

  const inactiveId = addSession("inactive-session");
  state.admin.isActive = false;
  const inactiveResponse = await request("/api/platform-admin/auth/me", {
    headers: { Cookie: `auron_platform_admin_session=${createSessionToken(inactiveId)}` },
  });
  assert.equal(inactiveResponse.status, 401);
});

test("repeated failures lock the account and login requests are rate limited", async () => {
  await resetState();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await postJson("/api/platform-admin/auth/login", {
      email: state.admin.email,
      password: "incorrect password",
    });
    assert.equal(response.status, 401);
  }
  assert.ok(state.admin.lockedUntil instanceof Date);
  const lockedLogin = await postJson("/api/platform-admin/auth/login", {
    email: state.admin.email,
    password,
  });
  assert.equal(lockedLogin.status, 401);

  const ip = "203.0.113.250";
  const statuses = [];
  for (let attempt = 0; attempt < 11; attempt += 1) {
    const response = await fetch(`${baseUrl}/api/platform-admin/auth/login`, {
      method: "POST",
      headers: {
        Origin: "http://localhost:5173",
        "X-Forwarded-For": ip,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    statuses.push(response.status);
  }
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(400));
  assert.equal(statuses[10], 429);
});
