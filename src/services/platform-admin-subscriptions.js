import { apiRequest } from "./api.js";

const basePath = "/api/platform-admin/subscriptions";

const queryString = (values = {}) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== "") {
      query.set(key, String(value));
    }
  }
  const encoded = query.toString();
  return encoded ? `?${encoded}` : "";
};

export const getPlatformSubscriptions = (filters = {}) =>
  apiRequest(`${basePath}${queryString(filters)}`);

export const getPlatformSubscriptionAnalytics = () =>
  apiRequest(`${basePath}/analytics`);

export const getPlatformSubscription = (subscriptionId) =>
  apiRequest(`${basePath}/${encodeURIComponent(subscriptionId)}`);

export const getPlatformSubscriptionPayments = (subscriptionId, filters = {}) =>
  apiRequest(
    `${basePath}/${encodeURIComponent(subscriptionId)}/payments${queryString(filters)}`,
  );

export const disablePlatformSubscriptionAutoRenew = (subscriptionId) =>
  apiRequest(
    `${basePath}/${encodeURIComponent(subscriptionId)}/disable-auto-renew`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
