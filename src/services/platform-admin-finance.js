import { apiRequest } from "./api.js";

const basePath = "/api/platform-admin/finance";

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

export const getPlatformPaymentSummary = () =>
  apiRequest(`${basePath}/summary`);

export const getPlatformFinanceFilterOptions = () =>
  apiRequest(`${basePath}/filter-options`);

export const getPlatformPayments = (filters = {}) =>
  apiRequest(`${basePath}/platform-payments${queryString(filters)}`);

export const getPlatformPayment = (paymentId) =>
  apiRequest(`${basePath}/platform-payments/${encodeURIComponent(paymentId)}`);

export const getBusinessCollections = (filters = {}) =>
  apiRequest(`${basePath}/business-collections${queryString(filters)}`);

export const getBusinessCollection = (receiptId) =>
  apiRequest(`${basePath}/business-collections/${encodeURIComponent(receiptId)}`);

export const getPlatformRevenueAnalytics = (filters = {}) =>
  apiRequest(`${basePath}/revenue-analytics${queryString(filters)}`);

export const getPlatformPaymentReconciliation = (filters = {}) =>
  apiRequest(`${basePath}/reconciliation${queryString(filters)}`);
