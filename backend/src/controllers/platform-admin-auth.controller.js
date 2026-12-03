import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import QRCode from "qrcode";
import prisma from "../config/prisma.js";
import {
  clearPlatformAdminAuthCookie,
  getRequestCookie,
  PLATFORM_ADMIN_AUTH_COOKIE,
  setPlatformAdminAuthCookie,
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
import { getPlatformAdminPermissions } from "../services/platform-admin-permissions.js";
import { writePlatformAuditLog } from "../services/platform-admin-audit.service.js";
import {
  createPlatformAdminSessionIdentifier,
  getPlatformAdminSigningSecret,
  hashPlatformAdminSessionIdentifier,
  issuePlatformAdminMfaSetupToken,
  issuePlatformAdminSessionToken,
  normalizePlatformAdminEmail,
  PLATFORM_ADMIN_ACCOUNT_LOCKOUT_MS,
  PLATFORM_ADMIN_LOGIN_FAILURE_LIMIT,
  PLATFORM_ADMIN_SESSION_TTL_MS,
  PLATFORM_ADMIN_SETUP_TTL_MS,
  verifyPlatformAdminToken,
} from "../services/platform-admin-auth.service.js";

const validEmail = (email) =>
  email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const dummyPasswordHash = bcrypt.hash(
  crypto.randomBytes(32).toString("hex"),
  12,
);

const invalidCredentials = (res) =>
  res.status(401).json({
    success: false,
    message: "Invalid platform administrator credentials or verification code.",
  });

const createAuthenticatedSession = async (admin) => {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PLATFORM_ADMIN_SESSION_TTL_MS);
  const sessionIdentifier = createPlatformAdminSessionIdentifier();
  const session = await prisma.platformAdminSession.create({
    data: {
      platformAdminId: admin.id,
      sessionIdentifierHash:
        hashPlatformAdminSessionIdentifier(sessionIdentifier),
      purpose: "AUTHENTICATED",
      mfaVerifiedAt: now,
      createdAt: now,
      lastActivityAt: now,
      expiresAt,
    },
  });
  const token = issuePlatformAdminSessionToken({
    adminId: admin.id,
    sessionIdentifier,
    sessionVersion: admin.sessionVersion,
    expiresAt,
  });
  return { session, token };
};

const recordFailedLoginAttempt = async (adminId) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const admin = await prisma.platformAdmin.findUnique({
      where: { id: adminId },
      select: {
        failedLoginAttempts: true,
        lockedUntil: true,
      },
    });
    if (!admin) return;

    const now = new Date();
    if (admin.lockedUntil && admin.lockedUntil > now) return;
    const previousAttempts =
      admin.lockedUntil && admin.lockedUntil <= now
        ? 0
        : admin.failedLoginAttempts;
    const failedLoginAttempts = previousAttempts + 1;
    const updated = await prisma.platformAdmin.updateMany({
      where: {
        id: adminId,
        failedLoginAttempts: admin.failedLoginAttempts,
        lockedUntil: admin.lockedUntil,
      },
      data: {
        failedLoginAttempts,
        lockedUntil:
          failedLoginAttempts >= PLATFORM_ADMIN_LOGIN_FAILURE_LIMIT
            ? new Date(now.getTime() + PLATFORM_ADMIN_ACCOUNT_LOCKOUT_MS)
            : null,
      },
    });
    if (updated.count === 1) return;
  }
  throw new Error("Unable to record platform admin authentication attempt.");
};

const resetFailedLoginAttempts = async (admin, totpCounter = null) => {
  const result = await prisma.platformAdmin.updateMany({
    where: {
      id: admin.id,
      isActive: true,
      mfaEnabled: true,
      sessionVersion: admin.sessionVersion,
      ...(totpCounter === null
        ? {}
        : {
            mfaLastTotpCounter:
              admin.mfaLastTotpCounter === null
                ? null
                : { lt: totpCounter },
          }),
    },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
      ...(totpCounter === null ? {} : { mfaLastTotpCounter: totpCounter }),
    },
  });
  return result.count === 1;
};

const makeMfaSetupSession = async (admin) => {
  const now = new Date();
  const sessionIdentifier = createPlatformAdminSessionIdentifier();
  await prisma.platformAdminSession.updateMany({
    where: {
      platformAdminId: admin.id,
      purpose: "MFA_ENROLLMENT",
      mfaVerifiedAt: null,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    data: { revokedAt: now },
  });
  await prisma.platformAdminSession.create({
    data: {
      platformAdminId: admin.id,
      sessionIdentifierHash:
        hashPlatformAdminSessionIdentifier(sessionIdentifier),
      purpose: "MFA_ENROLLMENT",
      createdAt: now,
      lastActivityAt: now,
      expiresAt: new Date(now.getTime() + PLATFORM_ADMIN_SETUP_TTL_MS),
    },
  });
  return issuePlatformAdminMfaSetupToken({
    adminId: admin.id,
    sessionIdentifier,
    sessionVersion: admin.sessionVersion,
  });
};

const verifyRecoveryCode = async (adminId, recoveryCode) => {
  const codeHash = hashRecoveryCode(recoveryCode);
  const code = await prisma.platformAdminRecoveryCode.findFirst({
    where: {
      platformAdminId: adminId,
      codeHash,
      usedAt: null,
    },
    select: { id: true },
  });
  if (!code) return false;

  const result = await prisma.platformAdminRecoveryCode.updateMany({
    where: { id: code.id, platformAdminId: adminId, usedAt: null },
    data: { usedAt: new Date() },
  });
  return result.count === 1;
};

const adminResponse = (admin) => ({
  id: admin.id,
  email: admin.email,
  role: admin.role,
  permissions: getPlatformAdminPermissions(admin),
  mfaEnabled: admin.mfaEnabled,
});

export const loginPlatformAdmin = async (req, res) => {
  try {
    getPlatformAdminSigningSecret();
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const email = normalizePlatformAdminEmail(body.email);
    const password = body.password;
    if (
      !validEmail(email) ||
      typeof password !== "string" ||
      !password ||
      Buffer.byteLength(password, "utf8") > 72 ||
      (typeof body.totpCode === "string" &&
        body.totpCode.length > 0 &&
        !/^\d{6}$/.test(body.totpCode)) ||
      (typeof body.recoveryCode === "string" &&
        body.recoveryCode.length > 0 &&
        !/^[A-Fa-f0-9]{8}(?:-[A-Fa-f0-9]{8}){3}$/.test(body.recoveryCode)) ||
      (typeof body.totpCode === "string" &&
        body.totpCode.length > 0 &&
        typeof body.recoveryCode === "string" &&
        body.recoveryCode.length > 0)
    ) {
      return res.status(400).json({
        success: false,
        message: "Provide valid credentials and only one verification code.",
      });
    }

    const admin = await prisma.platformAdmin.findUnique({
      where: { email },
    });
    const passwordMatches = await bcrypt.compare(
      password,
      admin?.passwordHash || await dummyPasswordHash,
    );
    const now = new Date();
    const isLocked = Boolean(admin?.lockedUntil && admin.lockedUntil > now);
    if (
      !admin ||
      !admin.isActive ||
      !passwordMatches ||
      isLocked
    ) {
      if (admin && !isLocked) await recordFailedLoginAttempt(admin.id);
      return invalidCredentials(res);
    }

    if (!admin.mfaEnabled) {
      const setupToken = await makeMfaSetupSession(admin);
      return res.status(200).json({
        success: true,
        mfaSetupRequired: true,
        setupToken,
      });
    }

    let mfaValid = false;
    let totpCounter = null;
    if (typeof body.totpCode === "string" && body.totpCode && admin.mfaSecretEncrypted) {
      totpCounter = getVerifiedTotpCounter(
        decryptMfaSecret(admin.mfaSecretEncrypted, admin.id),
        body.totpCode,
      );
      mfaValid =
        totpCounter !== null &&
        (admin.mfaLastTotpCounter === null ||
          totpCounter > admin.mfaLastTotpCounter);
    } else if (typeof body.recoveryCode === "string") {
      mfaValid = await verifyRecoveryCode(admin.id, body.recoveryCode);
    }

    if (!mfaValid) {
      await recordFailedLoginAttempt(admin.id);
      return invalidCredentials(res);
    }
    if (!(await resetFailedLoginAttempts(admin, totpCounter))) {
      await recordFailedLoginAttempt(admin.id);
      return invalidCredentials(res);
    }

    const { token } = await createAuthenticatedSession(admin);
    setPlatformAdminAuthCookie(res, token);
    return res.status(200).json({
      success: true,
      admin: adminResponse(admin),
    });
  } catch (error) {
    console.error("Platform administrator login failed:", error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to complete platform administrator sign-in.",
    });
  }
};

export const enrollPlatformAdminMfa = async (req, res) => {
  try {
    const { admin, session } = req.platformAdminMfaSetup;
    const secret = session.pendingMfaSecretEncrypted
      ? decryptMfaSecret(session.pendingMfaSecretEncrypted, admin.id)
      : generateTotpSecret();

    if (!session.pendingMfaSecretEncrypted) {
      const update = await prisma.platformAdminSession.updateMany({
        where: {
          id: session.id,
          purpose: "MFA_ENROLLMENT",
          mfaVerifiedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: {
          pendingMfaSecretEncrypted: encryptMfaSecret(secret, admin.id),
        },
      });
      if (update.count !== 1) return invalidCredentials(res);
    }

    const otpAuthUrl = createOtpAuthUrl(admin.email, secret);
    const qrCodeDataUrl = await QRCode.toDataURL(otpAuthUrl, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 256,
    });
    return res.status(200).json({
      success: true,
      qrCodeDataUrl,
      manualEntryKey: secret,
      expiresAt: session.expiresAt,
    });
  } catch (error) {
    console.error("Platform administrator MFA enrollment failed:", error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to start MFA enrollment.",
    });
  }
};

export const verifyPlatformAdminMfaEnrollment = async (req, res) => {
  try {
    const { admin, session, sessionIdentifier } = req.platformAdminMfaSetup;
    const code = req.body?.code;
    const totpCounter = session.pendingMfaSecretEncrypted
      ? getVerifiedTotpCounter(
          decryptMfaSecret(session.pendingMfaSecretEncrypted, admin.id),
          code,
        )
      : null;
    if (totpCounter === null) {
      const nextAttempt = session.mfaAttempts + 1;
      await prisma.platformAdminSession.updateMany({
        where: {
          id: session.id,
          purpose: "MFA_ENROLLMENT",
          mfaVerifiedAt: null,
          revokedAt: null,
          mfaAttempts: session.mfaAttempts,
        },
        data: {
          mfaAttempts: { increment: 1 },
          ...(nextAttempt >= 5 ? { revokedAt: new Date() } : {}),
        },
      });
      return invalidCredentials(res);
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + PLATFORM_ADMIN_SESSION_TTL_MS);
    const recoveryCodes = createRecoveryCodes();
    const encryptedSecret = session.pendingMfaSecretEncrypted;
    await prisma.$transaction(async (tx) => {
      const sessionUpdate = await tx.platformAdminSession.updateMany({
        where: {
          id: session.id,
          platformAdminId: admin.id,
          purpose: "MFA_ENROLLMENT",
          mfaVerifiedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
          mfaAttempts: { lt: 5 },
        },
        data: {
          purpose: "AUTHENTICATED",
          pendingMfaSecretEncrypted: null,
          mfaVerifiedAt: now,
          lastActivityAt: now,
          expiresAt,
        },
      });
      if (sessionUpdate.count !== 1) {
        throw new Error("MFA enrollment session is no longer valid.");
      }

      const adminUpdate = await tx.platformAdmin.updateMany({
        where: {
          id: admin.id,
          isActive: true,
          mfaEnabled: false,
          sessionVersion: admin.sessionVersion,
          mfaLastTotpCounter: null,
        },
        data: {
          mfaEnabled: true,
          mfaSecretEncrypted: encryptedSecret,
          mfaLastTotpCounter: totpCounter,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });
      if (adminUpdate.count !== 1) {
        throw new Error("Platform administrator is no longer eligible for MFA enrollment.");
      }

      await tx.platformAdminRecoveryCode.createMany({
        data: recoveryCodes.map((codeValue) => ({
          platformAdminId: admin.id,
          codeHash: hashRecoveryCode(codeValue),
        })),
      });
    });

    const token = issuePlatformAdminSessionToken({
      adminId: admin.id,
      sessionIdentifier,
      sessionVersion: admin.sessionVersion,
      expiresAt,
    });
    setPlatformAdminAuthCookie(res, token);
    return res.status(200).json({
      success: true,
      admin: {
        id: admin.id,
        email: admin.email,
        role: admin.role,
        permissions: getPlatformAdminPermissions(admin),
      },
      recoveryCodes,
    });
  } catch (error) {
    console.error("Platform administrator MFA verification failed:", error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to complete MFA enrollment.",
    });
  }
};

export const regeneratePlatformAdminRecoveryCodes = async (req, res) => {
  try {
    const code = req.body?.totpCode;
    const encryptedSecret = await prisma.platformAdmin.findUnique({
      where: { id: req.platformAdmin.id },
      select: {
        mfaSecretEncrypted: true,
        isActive: true,
        mfaLastTotpCounter: true,
      },
    });
    const totpCounter = encryptedSecret?.mfaSecretEncrypted
      ? getVerifiedTotpCounter(
          decryptMfaSecret(encryptedSecret.mfaSecretEncrypted, req.platformAdmin.id),
          code,
        )
      : null;
    if (
      !encryptedSecret?.isActive ||
      totpCounter === null ||
      (encryptedSecret.mfaLastTotpCounter !== null &&
        totpCounter <= encryptedSecret.mfaLastTotpCounter)
    ) {
      return invalidCredentials(res);
    }

    const recoveryCodes = createRecoveryCodes();
    await prisma.$transaction(async (tx) => {
      const update = await tx.platformAdmin.updateMany({
        where: {
          id: req.platformAdmin.id,
          isActive: true,
          mfaEnabled: true,
          mfaLastTotpCounter:
            encryptedSecret.mfaLastTotpCounter === null
              ? null
              : { lt: totpCounter },
        },
        data: { mfaLastTotpCounter: totpCounter },
      });
      if (update.count !== 1) {
        throw new Error("MFA verification code has already been used.");
      }
      await tx.platformAdminRecoveryCode.updateMany({
        where: {
          platformAdminId: req.platformAdmin.id,
          usedAt: null,
        },
        data: { usedAt: new Date() },
      });
      await tx.platformAdminRecoveryCode.createMany({
        data: recoveryCodes.map((codeValue) => ({
          platformAdminId: req.platformAdmin.id,
          codeHash: hashRecoveryCode(codeValue),
        })),
      });
      await writePlatformAuditLog(tx, {
        platformAdminId: req.platformAdmin.id,
        action: "PLATFORM_ADMIN_RECOVERY_CODES_REGENERATED",
        entityType: "PLATFORM_ADMIN_SECURITY",
        entityId: req.platformAdmin.id,
        metadata: { recoveryCodesIssued: recoveryCodes.length },
      });
    });
    return res.status(200).json({ success: true, recoveryCodes });
  } catch (error) {
    console.error("Platform administrator recovery-code rotation failed:", error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to rotate MFA recovery codes.",
    });
  }
};

export const getPlatformAdminMe = (req, res) =>
  res.status(200).json({
    success: true,
    admin: {
      id: req.platformAdmin.id,
      email: req.platformAdmin.email,
      role: req.platformAdmin.role,
      permissions: req.platformAdmin.permissions,
      mfaEnabled: true,
    },
  });

export const logoutPlatformAdmin = async (req, res) => {
  const token = getRequestCookie(req, PLATFORM_ADMIN_AUTH_COOKIE);
  clearPlatformAdminAuthCookie(res);
  if (!token) return res.status(200).json({ success: true });

  try {
    const decoded = verifyPlatformAdminToken(
      token,
      "platform-admin-session",
      { ignoreExpiration: true },
    );
    await prisma.platformAdminSession.updateMany({
      where: {
        platformAdminId: decoded.sub,
        sessionIdentifierHash:
          hashPlatformAdminSessionIdentifier(decoded.sid),
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
    return res.status(200).json({ success: true });
  } catch (error) {
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "PlatformAdminTokenError" ||
      error.name === "TokenExpiredError"
    ) {
      return res.status(200).json({ success: true });
    }
    console.error("Platform administrator logout failed:", error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to end the platform administrator session.",
    });
  }
};
