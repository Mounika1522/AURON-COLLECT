import { apiRequest } from "./api.js";

const basePath = "/api/platform-admin/users";
const queryString = (values) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== "") {
      query.set(key, String(value));
    }
  }
  const encoded = query.toString();
  return encoded ? `?${encoded}` : "";
};

export const getPlatformBusinessUsers = (filters = {}) =>
  apiRequest(`${basePath}${queryString(filters)}`);

export const getPlatformBusinessUser = (userId) =>
  apiRequest(`${basePath}/${encodeURIComponent(userId)}`);

export const activatePlatformBusinessUser = (userId) =>
  apiRequest(`${basePath}/${encodeURIComponent(userId)}/activate`, {
    method: "POST",
    body: "{}",
  });

export const deactivatePlatformBusinessUser = (userId) =>
  apiRequest(`${basePath}/${encodeURIComponent(userId)}/deactivate`, {
    method: "POST",
    body: "{}",
  });
