import { apiRequest } from "./api.js";

const basePath = "/api/platform-admin/plans";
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

export const getPlatformSubscriptionPlans = (filters = {}) =>
  apiRequest(`${basePath}${queryString(filters)}`);

export const getPlatformSubscriptionPlan = (planId) =>
  apiRequest(`${basePath}/${encodeURIComponent(planId)}`);

export const createPlatformSubscriptionPlan = (plan) =>
  apiRequest(basePath, {
    method: "POST",
    body: JSON.stringify(plan),
  });

export const updatePlatformSubscriptionPlan = (planId, changes) =>
  apiRequest(`${basePath}/${encodeURIComponent(planId)}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });

export const approvePlatformSubscriptionPlan = (planId, approval) =>
  apiRequest(`${basePath}/${encodeURIComponent(planId)}/approvals`, {
    method: "PATCH",
    body: JSON.stringify(approval),
  });

export const setPlatformSubscriptionPlanStatus = (planId, isActive) =>
  apiRequest(`${basePath}/${encodeURIComponent(planId)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ isActive }),
  });
