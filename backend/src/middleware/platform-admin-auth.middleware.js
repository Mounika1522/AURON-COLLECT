import { getRequestCookie, PLATFORM_ADMIN_AUTH_COOKIE } from "../services/auth-cookie.service.js";
import {
  hashPlatformAdminSessionIdentifier,
  verifyPlatformAdminToken,
} from "../services/platform-admin-auth.service.js";
import {
  getPlatformAdminPermissions,
  hasPlatformAdminPermission,
} from "../services/platform-admin-permissions.js";
import prisma from "../config/prisma.js";

const respondUnauthorized = (res) =>
  res.status(401).json({
    success: false,
    message: "Platform administrator authentication is required.",
  });

export const rejectAuthorizationHeader = (req, res, next) => {
  if (req.headers.authorization) return respondUnauthorized(res);
  return next();
};

export const platformAdminAuthMiddleware = async (req, res, next) => {
  try {
    const token = getRequestCookie(req, PLATFORM_ADMIN_AUTH_COOKIE);
    if (!token) return respondUnauthorized(res);

    const decoded = verifyPlatformAdminToken(token, "platform-admin-session");
    const now = new Date();
    const session = await prisma.platformAdminSession.findUnique({
      where: {
        sessionIdentifierHash: hashPlatformAdminSessionIdentifier(decoded.sid),
      },
      include: {
        platformAdmin: {
          select: {
            id: true,
            email: true,
            role: true,
            permissions: true,
            isActive: true,
            mfaEnabled: true,
            sessionVersion: true,
          },
        },
      },
    });

    if (
      !session ||
      session.platformAdminId !== decoded.sub ||
      session.purpose !== "AUTHENTICATED" ||
      !session.mfaVerifiedAt ||
      session.revokedAt ||
      session.expiresAt <= now ||
      !session.platformAdmin.isActive ||
      !session.platformAdmin.mfaEnabled ||
      session.platformAdmin.sessionVersion !== decoded.sessionVersion
    ) {
      return respondUnauthorized(res);
    }

    if (now.getTime() - session.lastActivityAt.getTime() >= 5 * 60 * 1000) {
      await prisma.platformAdminSession.updateMany({
        where: {
          id: session.id,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { lastActivityAt: now },
      });
    }

    req.platformAdmin = {
      id: session.platformAdmin.id,
      email: session.platformAdmin.email,
      role: session.platformAdmin.role,
      permissions: getPlatformAdminPermissions(session.platformAdmin),
      sessionId: session.id,
      sessionVersion: decoded.sessionVersion,
      mfaVerifiedAt: session.mfaVerifiedAt,
    };
    return next();
  } catch (error) {
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "TokenExpiredError" ||
      error.name === "PlatformAdminTokenError"
    ) {
      return respondUnauthorized(res);
    }
    console.error("Platform administrator authentication failed:", error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to verify platform administrator access.",
    });
  }
};

export const requirePlatformAdminPermission = (permission) =>
  (req, res, next) => {
    if (!req.platformAdmin?.mfaVerifiedAt) return respondUnauthorized(res);
    if (!hasPlatformAdminPermission(req.platformAdmin, permission)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to access this platform resource.",
      });
    }
    return next();
  };

export const platformAdminMfaSetupMiddleware = async (req, res, next) => {
  try {
    const setupToken = req.body?.setupToken;
    if (typeof setupToken !== "string" || !setupToken) {
      return respondUnauthorized(res);
    }
    const decoded = verifyPlatformAdminToken(
      setupToken,
      "platform-admin-mfa-setup",
    );
    const now = new Date();
    const session = await prisma.platformAdminSession.findUnique({
      where: {
        sessionIdentifierHash: hashPlatformAdminSessionIdentifier(decoded.sid),
      },
      include: {
        platformAdmin: {
          select: {
            id: true,
            email: true,
            isActive: true,
            mfaEnabled: true,
            sessionVersion: true,
          },
        },
      },
    });
    if (
      !session ||
      session.platformAdminId !== decoded.sub ||
      session.purpose !== "MFA_ENROLLMENT" ||
      session.mfaVerifiedAt ||
      session.revokedAt ||
      session.expiresAt <= now ||
      session.mfaAttempts >= 5 ||
      !session.platformAdmin.isActive ||
      session.platformAdmin.mfaEnabled ||
      session.platformAdmin.sessionVersion !== decoded.sessionVersion
    ) {
      return respondUnauthorized(res);
    }
    req.platformAdminMfaSetup = {
      admin: session.platformAdmin,
      session,
      sessionIdentifier: decoded.sid,
    };
    return next();
  } catch (error) {
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "TokenExpiredError" ||
      error.name === "PlatformAdminTokenError"
    ) {
      return respondUnauthorized(res);
    }
    console.error("Platform administrator MFA setup validation failed:", error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to verify MFA setup access.",
    });
  }
};
