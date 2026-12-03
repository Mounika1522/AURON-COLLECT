import { apiRequest } from "./api.js";

const basePath = "/api/platform-admin/notifications";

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

export const getPlatformNotificationSummary = () =>
  apiRequest(`${basePath}/summary`);

export const getPlatformNotificationFilterOptions = () =>
  apiRequest(`${basePath}/filter-options`);

export const getPlatformNotifications = (filters = {}) =>
  apiRequest(`${basePath}${queryString(filters)}`);

export const getPlatformNotification = (notificationId) =>
  apiRequest(`${basePath}/${encodeURIComponent(notificationId)}`);

export const getPlatformNotificationDelivery = (attemptId) =>
  apiRequest(`${basePath}/delivery/${encodeURIComponent(attemptId)}`);

export const getPlatformEmailTemplates = (filters = {}) =>
  apiRequest(`${basePath}/templates${queryString(filters)}`);

export const getPlatformEmailTemplate = (templateId) =>
  apiRequest(`${basePath}/templates/${encodeURIComponent(templateId)}`);

export const getPlatformNotificationPreferences = (filters = {}) =>
  apiRequest(`${basePath}/preferences${queryString(filters)}`);
