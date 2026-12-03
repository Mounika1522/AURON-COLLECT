import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import prisma from "../config/prisma.js";
import {
  clearPlatformAdminAuthCookie,
} from "../services/auth-cookie.service.js";
import {
  createOtpAuthUrl,
  createRecoveryCodes,
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotpSecret,
  getVerifiedTotpCounter,
  hashRecoveryCode,
} from "../services/platform-admin-crypto.service.js";
import { writePlatformAuditLog } from "../services/platform-admin-audit.service.js";

const PASSWORD_HASH_ROUNDS = 12;
const PASSWORD_MIN_CHARACTERS = 12;
const PASSWORD_MAX_UTF8_BYTES = 72;
const MAX_SECURITY_ACTIVITY = 30;
const SECURITY_ACTIVITY_ACTIONS = [
  "PLATFORM_ADMIN_PROFILE_UPDATED",
  "PLATFORM_ADMIN_PASSWORD_CHANGED",
  "PLATFORM_ADMIN_MFA_REENROLLMENT_STARTED",
  "PLATFORM_ADMIN_MFA_REENROLLED",
  "PLATFORM_ADMIN_MFA_REENROLLMENT_CANCELLED",
  "PLATFORM_ADMIN_RECOVERY_CODES_REGENERATED",
  "PLATFORM_ADMIN_OTHER_SESSIONS_REVOKED",
];

const hasOnlyKeys = (value, allowedKeys) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.keys(value).every((key) => allowedKeys.includes(key));

const validTotpCode = (value) =>
  typeof value === "string" && /^\d{6}$/.test(value);

const containsControlCharacter = (value) =>
  Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint < 32 || codePoint === 127;
  });

const passwordPolicyValid = (password) => {
  if (
    typeof password !== "string" ||
    Array.from(password).length < PASSWORD_MIN_CHARACTERS ||
    Buffer.byteLength(password, "utf8") > PASSWORD_MAX_UTF8_BYTES
  ) {
    return false;
  }

  const classes = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^a-zA-Z0-9]/.test(password),
  ];
  return classes.filter(Boolean).length >= 3;
};

const passwordPolicy = {
  minimumCharacters: PASSWORD_MIN_CHARACTERS,
  maximumUtf8Bytes: PASSWORD_MAX_UTF8_BYTES,
  requiredCharacterClasses: 3,
};

const failure = (res, error, operation, status = 500, message = null) => {
  if (error) console.error(`${operation} failed:`, error.name);
  return res.status(status).json({
    success: false,
    message: status === 500
      ? "Unable to complete the Platform Admin security request."
      : message || ({
        400: "The submitted security information is invalid.",
        401: "The supplied verification information is invalid.",
        404: "The Platform Admin account or session was not found.",
        409: "The requested security workflow is no longer available.",
      }[status] || "The security request could not be completed."),
  });
};

const activityEvent = (tx, adminId, action, metadata) =>
  writePlatformAuditLog(tx, {
    platformAdminId: adminId,
    action,
    entityType: "PLATFORM_ADMIN_SECURITY",
    entityId: adminId,
    ...(metadata ? { metadata } : {}),
  });

const readAdminForTotp = (db, adminId) =>
  db.platformAdmin.findUnique({
    where: { id: adminId },
    select: {
      id: true,
      passwordHash: true,
      isActive: true,
      mfaEnabled: true,
      mfaSecretEncrypted: true,
      mfaLastTotpCounter: true,
      sessionVersion: true,
    },
  });

const verifyCurrentTotp = (admin, code) => {
  if (
    !admin?.isActive ||
    !admin.mfaEnabled ||
    !admin.mfaSecretEncrypted ||
    !validTotpCode(code)
  ) {
    return null;
  }
  const counter = getVerifiedTotpCounter(
    decryptMfaSecret(admin.mfaSecretEncrypted, admin.id),
    code,
  );
  if (
    counter === null ||
    (admin.mfaLastTotpCounter !== null &&
      counter <= admin.mfaLastTotpCounter)
  ) {
    return null;
  }
  return counter;
};

const consumeTotpCounter = async (tx, admin, counter) => {
  const updated = await tx.platformAdmin.updateMany({
    where: {
      id: admin.id,
      isActive: true,
      mfaEnabled: true,
      sessionVersion: admin.sessionVersion,
      mfaLastTotpCounter:
        admin.mfaLastTotpCounter === null
          ? null
          : { lt: counter },
    },
    data: { mfaLastTotpCounter: counter },
  });
  if (updated.count !== 1) {
    throw new Error("The verification code has already been used.");
  }
};

const makeProfile = (admin, lastLoginAt) => ({
  id: admin.id,
  displayName: admin.displayName,
  email: admin.email,
  role: admin.role,
  accountStatus: admin.isActive ? "ACTIVE" : "INACTIVE",
  createdAt: admin.createdAt,
  updatedAt: admin.updatedAt,
  lastLoginAt,
  mfaEnabled: admin.mfaEnabled,
  profileImageSupported: false,
  emailEditable: false,
  roleEditable: false,
});

export const createPlatformAdminProfileController = ({
  db = prisma,
  passwordHasher = bcrypt.hash,
  passwordVerifier = bcrypt.compare,
  crypto = {
    createOtpAuthUrl,
    createRecoveryCodes,
    decryptMfaSecret,
    encryptMfaSecret,
    generateTotpSecret,
    getVerifiedTotpCounter,
    hashRecoveryCode,
  },
  qrCode = QRCode,
} = {}) => {
  const getProfile = async (req, res) => {
    try {
      const admin = await db.platformAdmin.findUnique({
        where: { id: req.platformAdmin.id },
        select: {
          id: true,
          displayName: true,
          email: true,
          role: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          mfaEnabled: true,
        },
      });
      if (!admin) return failure(res, null, "", 404);
      const lastSession = await db.platformAdminSession.findFirst({
        where: {
          platformAdminId: admin.id,
          purpose: "AUTHENTICATED",
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { createdAt: true },
      });
      return res.status(200).json({
        success: true,
        profile: makeProfile(admin, lastSession?.createdAt || null),
      });
    } catch (error) {
      return failure(res, error, "Platform Admin profile read");
    }
  };

  const updateProfile = async (req, res) => {
    const body = req.body;
    if (
      !hasOnlyKeys(body, ["displayName"]) ||
      !Object.prototype.hasOwnProperty.call(body || {}, "displayName") ||
      (body.displayName !== null && typeof body.displayName !== "string") ||
      (typeof body.displayName === "string" &&
        (body.displayName.length > 120 ||
          containsControlCharacter(body.displayName)))
    ) {
      return failure(res, null, "", 400);
    }

    const displayName = typeof body.displayName === "string"
      ? body.displayName.trim() || null
      : null;
    try {
      const updated = await db.$transaction(async (tx) => {
        const admin = await tx.platformAdmin.update({
          where: { id: req.platformAdmin.id },
          data: { displayName },
          select: {
            id: true,
            displayName: true,
            email: true,
            role: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
            mfaEnabled: true,
          },
        });
        await activityEvent(
          tx,
          req.platformAdmin.id,
          "PLATFORM_ADMIN_PROFILE_UPDATED",
          { updatedFields: ["displayName"] },
        );
        return admin;
      });
      const lastSession = await db.platformAdminSession.findFirst({
        where: {
          platformAdminId: updated.id,
          purpose: "AUTHENTICATED",
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { createdAt: true },
      });
      return res.status(200).json({
        success: true,
        message: "Profile updated.",
        profile: makeProfile(updated, lastSession?.createdAt || null),
      });
    } catch (error) {
      return failure(res, error, "Platform Admin profile update");
    }
  };

  const getSecurityOverview = async (req, res) => {
    try {
      const [admin, currentSession, remainingRecoveryCodes, otherActiveSessions] =
        await Promise.all([
          db.platformAdmin.findUnique({
            where: { id: req.platformAdmin.id },
            select: { isActive: true, mfaEnabled: true },
          }),
          db.platformAdminSession.findUnique({
            where: { id: req.platformAdmin.sessionId },
            select: {
              purpose: true,
              mfaVerifiedAt: true,
              createdAt: true,
              expiresAt: true,
              revokedAt: true,
            },
          }),
          db.platformAdminRecoveryCode.count({
            where: { platformAdminId: req.platformAdmin.id, usedAt: null },
          }),
          db.platformAdminSession.count({
            where: {
              platformAdminId: req.platformAdmin.id,
              id: { not: req.platformAdmin.sessionId },
              purpose: "AUTHENTICATED",
              mfaVerifiedAt: { not: null },
              revokedAt: null,
              expiresAt: { gt: new Date() },
            },
          }),
        ]);
      if (!admin || !currentSession) return failure(res, null, "", 404);
      return res.status(200).json({
        success: true,
        security: {
          accountStatus: admin.isActive ? "ACTIVE" : "INACTIVE",
          mfa: {
            mandatory: true,
            enrolled: admin.mfaEnabled,
          },
          password: {
            status: "SET",
            algorithm: "bcrypt",
            workFactor: PASSWORD_HASH_ROUNDS,
            policy: passwordPolicy,
          },
          recoveryCodes: { remaining: remainingRecoveryCodes },
          currentSession: {
            active:
              currentSession.purpose === "AUTHENTICATED" &&
              Boolean(currentSession.mfaVerifiedAt) &&
              !currentSession.revokedAt &&
              currentSession.expiresAt > new Date(),
            createdAt: currentSession.createdAt,
            expiresAt: currentSession.expiresAt,
          },
          otherActiveSessions,
          deviceInformationTracked: false,
          loginAttemptHistoryTracked: false,
        },
      });
    } catch (error) {
      return failure(res, error, "Platform Admin security overview");
    }
  };

  const getSessions = async (req, res) => {
    try {
      const sessions = await db.platformAdminSession.findMany({
        where: {
          platformAdminId: req.platformAdmin.id,
          purpose: "AUTHENTICATED",
          mfaVerifiedAt: { not: null },
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          createdAt: true,
          expiresAt: true,
          lastActivityAt: true,
        },
      });
      return res.status(200).json({
        success: true,
        sessions: sessions.map((session) => ({
          sessionRef: session.id,
          current: session.id === req.platformAdmin.sessionId,
          createdAt: session.createdAt,
          expiresAt: session.expiresAt,
          lastActivityAt: session.lastActivityAt,
        })),
        deviceInformationTracked: false,
      });
    } catch (error) {
      return failure(res, error, "Platform Admin sessions read");
    }
  };

  const getSecurityActivity = async (req, res) => {
    try {
      const events = await db.platformAuditLog.findMany({
        where: {
          platformAdminId: req.platformAdmin.id,
          action: { in: SECURITY_ACTIVITY_ACTIONS },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: MAX_SECURITY_ACTIVITY,
        select: {
          id: true,
          action: true,
          entityType: true,
          createdAt: true,
        },
      });
      return res.status(200).json({
        success: true,
        activity: events,
        loginAttemptHistoryAvailable: false,
        unavailableEvents: [
          "successful logins",
          "failed login attempts",
          "MFA verification events",
        ],
      });
    } catch (error) {
      return failure(res, error, "Platform Admin security activity");
    }
  };

  const changePassword = async (req, res) => {
    const body = req.body;
    if (
      !hasOnlyKeys(body, ["currentPassword", "newPassword", "confirmPassword"]) ||
      typeof body.currentPassword !== "string" ||
      Buffer.byteLength(body.currentPassword, "utf8") > PASSWORD_MAX_UTF8_BYTES ||
      !passwordPolicyValid(body.newPassword) ||
      body.newPassword !== body.confirmPassword
    ) {
      return failure(res, null, "", 400);
    }
    try {
      const admin = await db.platformAdmin.findUnique({
        where: { id: req.platformAdmin.id },
        select: {
          id: true,
          passwordHash: true,
          isActive: true,
          sessionVersion: true,
          mfaEnabled: true,
        },
      });
      if (
        !admin?.isActive ||
        !admin.mfaEnabled ||
        !(await passwordVerifier(body.currentPassword, admin.passwordHash))
      ) {
        return failure(res, null, "", 401);
      }
      if (await passwordVerifier(body.newPassword, admin.passwordHash)) {
        return failure(res, null, "", 400);
      }
      const passwordHash = await passwordHasher(
        body.newPassword,
        PASSWORD_HASH_ROUNDS,
      );
      await db.$transaction(async (tx) => {
        const update = await tx.platformAdmin.updateMany({
          where: {
            id: admin.id,
            isActive: true,
            mfaEnabled: true,
            sessionVersion: admin.sessionVersion,
          },
          data: {
            passwordHash,
            sessionVersion: { increment: 1 },
          },
        });
        if (update.count !== 1) {
          throw new Error("Platform Admin account changed during password update.");
        }
        await tx.platformAdminSession.updateMany({
          where: { platformAdminId: admin.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await activityEvent(
          tx,
          admin.id,
          "PLATFORM_ADMIN_PASSWORD_CHANGED",
        );
      });
      clearPlatformAdminAuthCookie(res);
      return res.status(200).json({
        success: true,
        requiresReauthentication: true,
        message: "Password changed. Sign in again with your new password.",
      });
    } catch (error) {
      return failure(res, error, "Platform Admin password change");
    }
  };

  const startMfaReenrollment = async (req, res) => {
    const body = req.body;
    if (
      !hasOnlyKeys(body, ["currentPassword", "totpCode"]) ||
      typeof body.currentPassword !== "string" ||
      Buffer.byteLength(body.currentPassword, "utf8") > PASSWORD_MAX_UTF8_BYTES ||
      !validTotpCode(body.totpCode)
    ) {
      return failure(res, null, "", 400);
    }
    try {
      const admin = await readAdminForTotp(db, req.platformAdmin.id);
      if (
        !admin?.isActive ||
        !admin.mfaEnabled ||
        !(await passwordVerifier(body.currentPassword, admin.passwordHash))
      ) {
        return failure(res, null, "", 401);
      }
      const totpCounter = verifyCurrentTotp(admin, body.totpCode);
      if (totpCounter === null) {
        return failure(res, null, "", 401);
      }

      const secret = crypto.generateTotpSecret();
      const encryptedSecret = crypto.encryptMfaSecret(secret, admin.id);
      const authUrl = crypto.createOtpAuthUrl(admin.email, secret);
      const qrCodeDataUrl = await qrCode.toDataURL(authUrl, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 256,
      });
      await db.$transaction(async (tx) => {
        await consumeTotpCounter(tx, admin, totpCounter);
        const sessionUpdate = await tx.platformAdminSession.updateMany({
          where: {
            id: req.platformAdmin.sessionId,
            platformAdminId: admin.id,
            purpose: "AUTHENTICATED",
            mfaVerifiedAt: { not: null },
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          data: {
            pendingMfaSecretEncrypted: encryptedSecret,
            mfaAttempts: 0,
          },
        });
        if (sessionUpdate.count !== 1) {
          throw new Error("Current Platform Admin session is no longer active.");
        }
        await activityEvent(tx, admin.id, "PLATFORM_ADMIN_MFA_REENROLLMENT_STARTED");
      });
      return res.status(200).json({
        success: true,
        qrCodeDataUrl,
        manualEntryKey: secret,
      });
    } catch (error) {
      return failure(res, error, "Platform Admin MFA re-enrollment start");
    }
  };

  const verifyMfaReenrollment = async (req, res) => {
    const code = req.body?.code;
    if (!hasOnlyKeys(req.body, ["code"]) || !validTotpCode(code)) {
      return failure(res, null, "", 400);
    }
    try {
      const session = await db.platformAdminSession.findUnique({
        where: { id: req.platformAdmin.sessionId },
        select: {
          id: true,
          platformAdminId: true,
          pendingMfaSecretEncrypted: true,
          mfaAttempts: true,
          purpose: true,
          mfaVerifiedAt: true,
          revokedAt: true,
          expiresAt: true,
        },
      });
      if (
        !session?.pendingMfaSecretEncrypted ||
        session.platformAdminId !== req.platformAdmin.id ||
        session.purpose !== "AUTHENTICATED" ||
        !session.mfaVerifiedAt ||
        session.revokedAt ||
        session.expiresAt <= new Date()
      ) {
        return failure(res, null, "", 409);
      }
      const admin = await db.platformAdmin.findUnique({
        where: { id: req.platformAdmin.id },
        select: { id: true, isActive: true, mfaEnabled: true, sessionVersion: true },
      });
      if (!admin?.isActive || !admin.mfaEnabled) {
        return failure(res, null, "", 401);
      }
      const secret = crypto.decryptMfaSecret(
        session.pendingMfaSecretEncrypted,
        admin.id,
      );
      const totpCounter = crypto.getVerifiedTotpCounter(secret, code);
      if (totpCounter === null) {
        const attempts = session.mfaAttempts + 1;
        await db.platformAdminSession.updateMany({
          where: {
            id: session.id,
            platformAdminId: admin.id,
            pendingMfaSecretEncrypted: session.pendingMfaSecretEncrypted,
            mfaAttempts: session.mfaAttempts,
            revokedAt: null,
          },
          data: {
            mfaAttempts: attempts >= 5 ? 0 : { increment: 1 },
            ...(attempts >= 5 ? { pendingMfaSecretEncrypted: null } : {}),
          },
        });
        return failure(res, null, "", 401);
      }

      const recoveryCodes = crypto.createRecoveryCodes();
      const now = new Date();
      await db.$transaction(async (tx) => {
        const adminUpdate = await tx.platformAdmin.updateMany({
          where: {
            id: admin.id,
            isActive: true,
            mfaEnabled: true,
            sessionVersion: admin.sessionVersion,
          },
          data: {
            mfaSecretEncrypted: session.pendingMfaSecretEncrypted,
            mfaLastTotpCounter: totpCounter,
          },
        });
        if (adminUpdate.count !== 1) {
          throw new Error("Platform Admin account changed during MFA update.");
        }
        const sessionUpdate = await tx.platformAdminSession.updateMany({
          where: {
            id: session.id,
            platformAdminId: admin.id,
            purpose: "AUTHENTICATED",
            mfaVerifiedAt: { not: null },
            pendingMfaSecretEncrypted: session.pendingMfaSecretEncrypted,
            mfaAttempts: { lt: 5 },
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { pendingMfaSecretEncrypted: null, mfaAttempts: 0 },
        });
        if (sessionUpdate.count !== 1) {
          throw new Error("MFA re-enrollment session is no longer valid.");
        }
        await tx.platformAdminRecoveryCode.updateMany({
          where: { platformAdminId: admin.id, usedAt: null },
          data: { usedAt: now },
        });
        await tx.platformAdminRecoveryCode.createMany({
          data: recoveryCodes.map((value) => ({
            platformAdminId: admin.id,
            codeHash: crypto.hashRecoveryCode(value),
          })),
        });
        const revokedSessions = await tx.platformAdminSession.updateMany({
          where: {
            platformAdminId: admin.id,
            id: { not: session.id },
            purpose: "AUTHENTICATED",
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { revokedAt: now },
        });
        await activityEvent(tx, admin.id, "PLATFORM_ADMIN_MFA_REENROLLED", {
          recoveryCodesIssued: recoveryCodes.length,
          otherSessionsRevoked: revokedSessions.count,
        });
      });
      return res.status(200).json({
        success: true,
        message: "Authenticator updated. Save your new recovery codes now.",
        recoveryCodes,
      });
    } catch (error) {
      return failure(res, error, "Platform Admin MFA re-enrollment verification");
    }
  };

  const cancelMfaReenrollment = async (req, res) => {
    try {
      await db.$transaction(async (tx) => {
        await tx.platformAdminSession.updateMany({
          where: {
            id: req.platformAdmin.sessionId,
            platformAdminId: req.platformAdmin.id,
            purpose: "AUTHENTICATED",
            revokedAt: null,
          },
          data: { pendingMfaSecretEncrypted: null, mfaAttempts: 0 },
        });
        await activityEvent(
          tx,
          req.platformAdmin.id,
          "PLATFORM_ADMIN_MFA_REENROLLMENT_CANCELLED",
        );
      });
      return res.status(200).json({ success: true });
    } catch (error) {
      return failure(res, error, "Platform Admin MFA re-enrollment cancellation");
    }
  };

  const revokeOtherSessions = async (req, res) => {
    const code = req.body?.totpCode;
    if (!hasOnlyKeys(req.body, ["totpCode"]) || !validTotpCode(code)) {
      return failure(res, null, "", 400);
    }
    try {
      const admin = await readAdminForTotp(db, req.platformAdmin.id);
      const totpCounter = verifyCurrentTotp(admin, code);
      if (totpCounter === null) return failure(res, null, "", 401);
      const revokedCount = await db.$transaction(async (tx) => {
        await consumeTotpCounter(tx, admin, totpCounter);
        const revoked = await tx.platformAdminSession.updateMany({
          where: {
            platformAdminId: admin.id,
            id: { not: req.platformAdmin.sessionId },
            purpose: "AUTHENTICATED",
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });
        await activityEvent(
          tx,
          admin.id,
          "PLATFORM_ADMIN_OTHER_SESSIONS_REVOKED",
          { revokedSessionCount: revoked.count },
        );
        return revoked.count;
      });
      return res.status(200).json({
        success: true,
        revokedCount,
        message: "Other active sessions were revoked.",
      });
    } catch (error) {
      return failure(res, error, "Platform Admin session revocation");
    }
  };

  return {
    getProfile,
    updateProfile,
    getSecurityOverview,
    getSessions,
    getSecurityActivity,
    changePassword,
    startMfaReenrollment,
    verifyMfaReenrollment,
    cancelMfaReenrollment,
    revokeOtherSessions,
  };
};

export const {
  getProfile,
  updateProfile,
  getSecurityOverview,
  getSessions,
  getSecurityActivity,
  changePassword,
  startMfaReenrollment,
  verifyMfaReenrollment,
  cancelMfaReenrollment,
  revokeOtherSessions,
} = createPlatformAdminProfileController();
