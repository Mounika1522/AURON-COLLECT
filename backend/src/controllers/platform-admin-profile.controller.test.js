import assert from "node:assert/strict";
import crypto from "node:crypto";
import test, { after } from "node:test";
import {
  createPlatformAdminProfileController,
} from "./platform-admin-profile.controller.js";
import {
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotpCode,
  getVerifiedTotpCounter,
} from "../services/platform-admin-crypto.service.js";

const originalMfaKey = process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY;
process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");

const now = new Date("2026-12-03T08:00:00.000Z");
const makeState = (overrides = {}) => ({
  admin: {
    id: "profile-admin-test",
    displayName: "Original Name",
    email: "admin@example.test",
    role: "PLATFORM_ADMIN",
    permissions: ["profile.read", "security.manage"],
    isActive: true,
    mfaEnabled: true,
    passwordHash: "old-hash",
    mfaSecretEncrypted: null,
    mfaLastTotpCounter: null,
    sessionVersion: 3,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
  },
  sessions: [{
    id: "current-session",
    platformAdminId: "profile-admin-test",
    purpose: "AUTHENTICATED",
    mfaVerifiedAt: now,
    createdAt: now,
    lastActivityAt: now,
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null,
    pendingMfaSecretEncrypted: null,
    mfaAttempts: 0,
  }],
  recoveryCodes: [],
  audits: [],
  ...overrides,
});

const matches = (record, where = {}) =>
  Object.entries(where).every(([key, condition]) => {
    const value = record[key];
    if (condition && typeof condition === "object" && !(condition instanceof Date)) {
      if ("not" in condition && value === condition.not) return false;
      if ("lt" in condition && !(value < condition.lt)) return false;
      if ("gt" in condition && !(value > condition.gt)) return false;
      if ("in" in condition && !condition.in.includes(value)) return false;
      return true;
    }
    return value === condition;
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

const makeDb = (state) => {
  const platformAdmin = {
    findUnique: async ({ where }) =>
      state.admin?.id === where.id ? { ...state.admin } : null,
    update: async ({ where, data }) => {
      assert.equal(state.admin.id, where.id);
      applyData(state.admin, data);
      return { ...state.admin };
    },
    updateMany: async ({ where, data }) => {
      if (!state.admin || !matches(state.admin, where)) return { count: 0 };
      applyData(state.admin, data);
      return { count: 1 };
    },
  };
  const platformAdminSession = {
    findUnique: async ({ where }) =>
      state.sessions.find((session) => matches(session, where)) || null,
    findFirst: async () =>
      [...state.sessions].sort((a, b) => b.createdAt - a.createdAt)[0] || null,
    findMany: async ({ where }) =>
      state.sessions.filter((session) => matches(session, where)),
    count: async ({ where }) =>
      state.sessions.filter((session) => matches(session, where)).length,
    updateMany: async ({ where, data }) => {
      const selected = state.sessions.filter((session) => matches(session, where));
      for (const session of selected) applyData(session, data);
      return { count: selected.length };
    },
  };
  const platformAdminRecoveryCode = {
    count: async ({ where }) =>
      state.recoveryCodes.filter((code) => matches(code, where)).length,
    updateMany: async ({ where, data }) => {
      const selected = state.recoveryCodes.filter((code) => matches(code, where));
      for (const code of selected) applyData(code, data);
      return { count: selected.length };
    },
    createMany: async ({ data }) => {
      state.recoveryCodes.push(...data.map((code) => ({ ...code, usedAt: null })));
      return { count: data.length };
    },
  };
  const platformAuditLog = {
    findMany: async ({ select }) => {
      state.auditSelect = select;
      return state.audits.map(({ id, action, entityType, createdAt }) => ({
        id,
        action,
        entityType,
        createdAt,
      }));
    },
    create: async ({ data }) => {
      state.audits.push({ id: `audit-${state.audits.length + 1}`, ...data, createdAt: now });
      return state.audits[state.audits.length - 1];
    },
  };
  const transaction = {
    platformAdmin,
    platformAdminSession,
    platformAdminRecoveryCode,
    platformAuditLog,
  };
  return {
    platformAdmin,
    platformAdminSession,
    platformAdminRecoveryCode,
    platformAuditLog,
    $transaction: async (callback) => callback(transaction),
  };
};

const invoke = async (handler, body = {}, extra = {}) => {
  const result = { status: null, body: null, clearedCookie: false };
  const req = {
    body,
    platformAdmin: {
      id: "profile-admin-test",
      email: "admin@example.test",
      sessionId: "current-session",
      sessionVersion: 3,
      mfaVerifiedAt: now,
    },
    ...extra,
  };
  const res = {
    status(status) {
      result.status = status;
      return this;
    },
    json(payload) {
      result.body = payload;
      return this;
    },
    clearCookie() {
      result.clearedCookie = true;
      return this;
    },
  };
  await handler(req, res);
  return result;
};

test("profile retrieval returns actual account/session facts without credentials", async () => {
  const state = makeState();
  const handlers = createPlatformAdminProfileController({ db: makeDb(state) });
  const response = await invoke(handlers.getProfile);
  assert.equal(response.status, 200);
  assert.equal(response.body.profile.email, state.admin.email);
  assert.equal(response.body.profile.role, state.admin.role);
  assert.equal(response.body.profile.lastLoginAt.toISOString(), now.toISOString());
  for (const key of ["passwordHash", "mfaSecretEncrypted", "permissions", "sessionVersion"]) {
    assert.equal(JSON.stringify(response.body).includes(key), false);
  }
});

test("profile updates allow display name only and audit changed field names", async () => {
  const state = makeState();
  const handlers = createPlatformAdminProfileController({ db: makeDb(state) });
  const response = await invoke(handlers.updateProfile, { displayName: " Updated " });
  assert.equal(response.status, 200);
  assert.equal(response.body.profile.displayName, "Updated");
  assert.deepEqual(state.audits[0].metadata, { updatedFields: ["displayName"] });

  const rejected = await invoke(handlers.updateProfile, {
    displayName: "Changed",
    role: "PLATFORM_ADMIN",
  });
  assert.equal(rejected.status, 400);
  assert.equal(state.admin.role, "PLATFORM_ADMIN");
});

test("password changes verify current credentials, apply policy, audit, and revoke sessions", async () => {
  const state = makeState();
  const handlers = createPlatformAdminProfileController({
    db: makeDb(state),
    passwordVerifier: async (value) => value === "current-password",
    passwordHasher: async (value, rounds) => `${rounds}:${value}`,
  });
  const invalid = await invoke(handlers.changePassword, {
    currentPassword: "wrong",
    newPassword: "New-Strong-Password-12!",
    confirmPassword: "New-Strong-Password-12!",
  });
  assert.equal(invalid.status, 401);
  assert.equal(state.audits.length, 0);

  const success = await invoke(handlers.changePassword, {
    currentPassword: "current-password",
    newPassword: "New-Strong-Password-12!",
    confirmPassword: "New-Strong-Password-12!",
  });
  assert.equal(success.status, 200);
  assert.equal(success.clearedCookie, true);
  assert.equal(success.body.requiresReauthentication, true);
  assert.equal(state.admin.passwordHash, "12:New-Strong-Password-12!");
  assert.equal(state.admin.sessionVersion, 4);
  assert.ok(state.sessions[0].revokedAt instanceof Date);
  assert.equal(state.audits[0].action, "PLATFORM_ADMIN_PASSWORD_CHANGED");
  assert.equal(JSON.stringify(success.body).includes("passwordHash"), false);
});

test("security overview and activity expose counts and whitelisted persisted event fields only", async () => {
  const state = makeState();
  state.recoveryCodes = [
    { platformAdminId: state.admin.id, usedAt: null, codeHash: "hash-1" },
    { platformAdminId: state.admin.id, usedAt: now, codeHash: "hash-2" },
  ];
  state.audits = [{
    id: "audit-1",
    action: "PLATFORM_ADMIN_PASSWORD_CHANGED",
    entityType: "PLATFORM_ADMIN_SECURITY",
    createdAt: now,
    metadata: { password: "must-not-be-selected" },
  }];
  const handlers = createPlatformAdminProfileController({ db: makeDb(state) });
  const overview = await invoke(handlers.getSecurityOverview);
  assert.equal(overview.body.security.recoveryCodes.remaining, 1);
  assert.equal(overview.body.security.mfa.mandatory, true);
  assert.equal(overview.body.security.deviceInformationTracked, false);

  const activity = await invoke(handlers.getSecurityActivity);
  assert.equal(activity.body.activity.length, 1);
  assert.equal(activity.body.loginAttemptHistoryAvailable, false);
  assert.equal(JSON.stringify(activity.body).includes("must-not-be-selected"), false);
  assert.equal(JSON.stringify(activity.body).includes("password"), false);
  assert.equal("metadata" in state.auditSelect, false);
});

test("MFA re-enrollment verifies the replacement before changing the current secret", async () => {
  const oldSecret = "JBSWY3DPEHPK3PXP";
  const oldCode = generateTotpCode(oldSecret);
  const oldCounter = getVerifiedTotpCounter(oldSecret, oldCode);
  const state = makeState({
    admin: {
      ...makeState().admin,
      mfaSecretEncrypted: encryptMfaSecret(oldSecret, "profile-admin-test"),
      mfaLastTotpCounter: oldCounter - 1n,
    },
    sessions: [
      ...makeState().sessions,
      {
        ...makeState().sessions[0],
        id: "other-session",
        pendingMfaSecretEncrypted: null,
      },
    ],
    recoveryCodes: [{
      platformAdminId: "profile-admin-test",
      codeHash: "old-hash",
      usedAt: null,
    }],
  });
  const handlers = createPlatformAdminProfileController({
    db: makeDb(state),
    passwordVerifier: async (value) => value === "current-password",
    qrCode: { toDataURL: async () => "data:image/png;base64,qr" },
  });
  const started = await invoke(handlers.startMfaReenrollment, {
    currentPassword: "current-password",
    totpCode: oldCode,
  });
  assert.equal(started.status, 200);
  assert.equal(state.admin.mfaSecretEncrypted.includes(started.body.manualEntryKey), false);
  assert.ok(state.sessions[0].pendingMfaSecretEncrypted);

  const beforeVerification = state.admin.mfaSecretEncrypted;
  const rejected = await invoke(handlers.verifyMfaReenrollment, { code: "000000" });
  assert.equal(rejected.status, 401);
  assert.equal(state.admin.mfaSecretEncrypted, beforeVerification);

  const newCode = generateTotpCode(started.body.manualEntryKey);
  const verified = await invoke(handlers.verifyMfaReenrollment, { code: newCode });
  assert.equal(verified.status, 200);
  assert.equal(
    decryptMfaSecret(state.admin.mfaSecretEncrypted, state.admin.id),
    started.body.manualEntryKey,
  );
  assert.equal(state.sessions[0].pendingMfaSecretEncrypted, null);
  assert.ok(state.sessions[1].revokedAt instanceof Date);
  assert.ok(state.recoveryCodes.find((code) => code.codeHash === "old-hash").usedAt);
  assert.equal(verified.body.recoveryCodes.length, 10);
  assert.equal(
    JSON.stringify(state.audits).includes(verified.body.recoveryCodes[0]),
    false,
  );
});

test("recovery/session operations require fresh TOTP and audit without revealing secrets", async () => {
  const secret = "JBSWY3DPEHPK3PXP";
  const code = generateTotpCode(secret);
  const counter = getVerifiedTotpCounter(secret, code);
  const state = makeState({
    admin: {
      ...makeState().admin,
      mfaSecretEncrypted: encryptMfaSecret(secret, "profile-admin-test"),
      mfaLastTotpCounter: counter - 1n,
    },
    sessions: [
      ...makeState().sessions,
      {
        ...makeState().sessions[0],
        id: "other-session",
        revokedAt: null,
      },
    ],
    recoveryCodes: [{
      platformAdminId: "profile-admin-test",
      codeHash: "old-hash",
      usedAt: null,
    }],
  });
  const handlers = createPlatformAdminProfileController({ db: makeDb(state) });
  const badCode = await invoke(handlers.revokeOtherSessions, { totpCode: "000000" });
  assert.equal(badCode.status, 401);
  assert.equal(state.sessions[1].revokedAt, null);

  const revoked = await invoke(handlers.revokeOtherSessions, { totpCode: code });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.revokedCount, 1);
  assert.ok(state.sessions[1].revokedAt instanceof Date);
  assert.equal(state.audits.at(-1).action, "PLATFORM_ADMIN_OTHER_SESSIONS_REVOKED");
});

after(() => {
  if (originalMfaKey === undefined) delete process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY;
  else process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY = originalMfaKey;
});
