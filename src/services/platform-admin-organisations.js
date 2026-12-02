import { apiRequest } from "./api";

const basePath = "/api/platform-admin/organisations";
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

const request = (path, method = "GET", body) =>
  apiRequest(`${basePath}${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export const getPlatformOrganisations = (filters = {}) =>
  request(queryString(filters));

export const getPlatformOrganisation = (organisationId) =>
  request(`/${encodeURIComponent(organisationId)}`);

export const getPlatformOrganisationUsers = (organisationId, filters = {}) =>
  request(`/${encodeURIComponent(organisationId)}/users${queryString(filters)}`);

export const getPlatformOrganisationSubscription = (organisationId) =>
  request(`/${encodeURIComponent(organisationId)}/subscription`);

export const getPlatformOrganisationActivity = (organisationId, limit = 50) =>
  request(`/${encodeURIComponent(organisationId)}/activity${queryString({ limit })}`);

export const suspendPlatformOrganisation = (organisationId, reason) =>
  request(`/${encodeURIComponent(organisationId)}/suspend`, "POST", { reason });

export const reactivatePlatformOrganisation = (organisationId, reason) =>
  request(`/${encodeURIComponent(organisationId)}/reactivate`, "POST", { reason });
