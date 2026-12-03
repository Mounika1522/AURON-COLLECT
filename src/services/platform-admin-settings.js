import { apiRequest } from "./api.js";

const basePath = "/api/platform-admin/settings";

export const getPlatformSettings = () =>
  apiRequest(basePath);

export const updatePlatformInformation = (settings) =>
  apiRequest(`${basePath}/platform-information`, {
    method: "PATCH",
    body: JSON.stringify(settings),
  });

export const updatePlatformApplicationPreferences = (preferences) =>
  apiRequest(`${basePath}/application-preferences`, {
    method: "PATCH",
    body: JSON.stringify(preferences),
  });

export const getPlatformSecurityConfiguration = () =>
  apiRequest(`${basePath}/security`);

export const getPlatformEmailConfiguration = () =>
  apiRequest(`${basePath}/email`);

export const getPlatformSubscriptionConfiguration = () =>
  apiRequest(`${basePath}/subscriptions`);
