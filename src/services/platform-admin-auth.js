import { apiRequest } from "./api";

const request = (path, method = "GET", body) =>
  apiRequest(`/api/platform-admin/auth${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export const getPlatformAdminSession = () => request("/me");

export const loginPlatformAdmin = (credentials) =>
  request("/login", "POST", credentials);

export const startPlatformAdminMfaEnrollment = (setupToken) =>
  request("/mfa/enroll", "POST", { setupToken });

export const verifyPlatformAdminMfaEnrollment = (setupToken, code) =>
  request("/mfa/verify", "POST", { setupToken, code });

export const logoutPlatformAdmin = () => request("/logout", "POST", {});

export const regeneratePlatformAdminRecoveryCodes = (totpCode) =>
  request("/mfa/recovery-codes/regenerate", "POST", { totpCode });
