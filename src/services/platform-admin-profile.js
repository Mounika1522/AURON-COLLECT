import { apiRequest } from "./api";
import {
  regeneratePlatformAdminRecoveryCodes,
} from "./platform-admin-auth";

const request = (path, method = "GET", body) =>
  apiRequest(`/api/platform-admin/profile${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export const getPlatformAdminProfile = () => request("");

export const updatePlatformAdminProfile = (profile) =>
  request("", "PATCH", profile);

export const getPlatformAdminSecurityOverview = () =>
  request("/security");

export const getPlatformAdminSecurityActivity = () =>
  request("/activity");

export const getPlatformAdminSessions = () =>
  request("/sessions");

export const changePlatformAdminPassword = (passwords) =>
  request("/password", "POST", passwords);

export const startPlatformAdminMfaReenrollment = (credentials) =>
  request("/mfa/re-enrollment/start", "POST", credentials);

export const verifyPlatformAdminMfaReenrollment = (code) =>
  request("/mfa/re-enrollment/verify", "POST", { code });

export const cancelPlatformAdminMfaReenrollment = () =>
  request("/mfa/re-enrollment/cancel", "POST", {});

export const regeneratePlatformAdminProfileRecoveryCodes =
  regeneratePlatformAdminRecoveryCodes;

export const revokeOtherPlatformAdminSessions = (totpCode) =>
  request("/sessions/revoke-others", "POST", { totpCode });
