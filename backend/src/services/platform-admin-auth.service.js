import crypto from "node:crypto";
import jwt from "jsonwebtoken";

export const PLATFORM_ADMIN_JWT_ISSUER = "alpha-auron-platform-admin";
export const PLATFORM_ADMIN_JWT_AUDIENCE = "auron-collect-platform-admin-api";
export const PLATFORM_ADMIN_SESSION_TTL_MS = 15 * 60 * 1000;
export const PLATFORM_ADMIN_SETUP_TTL_MS = 10 * 60 * 1000;
export const PLATFORM_ADMIN_LOGIN_FAILURE_LIMIT = 5;
export const PLATFORM_ADMIN_ACCOUNT_LOCKOUT_MS = 15 * 60 * 1000;
export const PLATFORM_ADMIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const PLATFORM_ADMIN_AUTH_RATE_LIMIT = 10;
export const PLATFORM_ADMIN_MFA_RATE_LIMIT = 10;

export const normalizePlatformAdminEmail = (email) =>
  typeof email === "string" ? email.trim().toLowerCase() : "";

export const hashPlatformAdminSessionIdentifier = (identifier) =>
  crypto.createHash("sha256").update(identifier).digest("hex");

export const createPlatformAdminSessionIdentifier = () =>
  crypto.randomBytes(32).toString("base64url");

export const getPlatformAdminSigningSecret = () => {
  const secret = process.env.PLATFORM_ADMIN_JWT_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("PLATFORM_ADMIN_JWT_SECRET must contain at least 32 bytes.");
  }
  return secret;
};

const invalidPlatformAdminToken = () => {
  const error = new Error("Invalid platform administrator token.");
  error.name = "PlatformAdminTokenError";
  return error;
};

const tokenOptions = (expiresIn) => ({
  algorithm: "HS256",
  issuer: PLATFORM_ADMIN_JWT_ISSUER,
  audience: PLATFORM_ADMIN_JWT_AUDIENCE,
  expiresIn,
});

export const issuePlatformAdminSessionToken = ({
  adminId,
  sessionIdentifier,
  sessionVersion,
  expiresAt,
}) => {
  const expiresIn = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
  if (expiresIn <= 0) throw new Error("Platform admin session has expired.");
  return jwt.sign(
    {
      sid: sessionIdentifier,
      sessionVersion,
      tokenUse: "platform-admin-session",
    },
    getPlatformAdminSigningSecret(),
    {
      ...tokenOptions(expiresIn),
      subject: adminId,
    },
  );
};

export const issuePlatformAdminMfaSetupToken = ({
  adminId,
  sessionIdentifier,
  sessionVersion,
}) =>
  jwt.sign(
    {
      sid: sessionIdentifier,
      sessionVersion,
      tokenUse: "platform-admin-mfa-setup",
    },
    getPlatformAdminSigningSecret(),
    {
      ...tokenOptions("10m"),
      subject: adminId,
    },
  );

export const verifyPlatformAdminToken = (
  token,
  expectedUse,
  { ignoreExpiration = false } = {},
) => {
  const decoded = jwt.verify(token, getPlatformAdminSigningSecret(), {
    algorithms: ["HS256"],
    issuer: PLATFORM_ADMIN_JWT_ISSUER,
    audience: PLATFORM_ADMIN_JWT_AUDIENCE,
    ignoreExpiration,
  });
  if (
    typeof decoded !== "object" ||
    typeof decoded.sub !== "string" ||
    typeof decoded.sid !== "string" ||
    decoded.tokenUse !== expectedUse ||
    !Number.isInteger(decoded.sessionVersion)
  ) {
    throw invalidPlatformAdminToken();
  }
  return decoded;
};
