import { apiRequest } from "./api.js";

const basePath = "/api/platform-admin/audit-logs";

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

export const getPlatformAuditSummary = () =>
  apiRequest(`${basePath}/summary`);

export const getPlatformAuditFilterOptions = () =>
  apiRequest(`${basePath}/filter-options`);

export const getPlatformAuditEvents = (filters = {}) =>
  apiRequest(`${basePath}${queryString(filters)}`);

export const getPlatformAuditEvent = (eventId) =>
  apiRequest(`${basePath}/${encodeURIComponent(eventId)}`);
