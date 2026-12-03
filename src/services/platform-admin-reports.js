import { apiRequest } from "./api.js";

const basePath = "/api/platform-admin/reports";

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

export const getPlatformAdminReportFilterOptions = () =>
  apiRequest(`${basePath}/filter-options`);

export const getPlatformAdminReport = (filters = {}) =>
  apiRequest(`${basePath}${queryString(filters)}`);

export const exportPlatformAdminReport = (filters = {}) =>
  apiRequest(`${basePath}/export${queryString(filters)}`);
