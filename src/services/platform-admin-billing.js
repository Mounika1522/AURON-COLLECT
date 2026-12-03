import { apiDownload, apiRequest } from "./api.js";

const basePath = "/api/platform-admin/billing";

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

export const getPlatformBillingSummary = () =>
  apiRequest(`${basePath}/summary`);

export const getPlatformBillingFilterOptions = () =>
  apiRequest(`${basePath}/filter-options`);

export const getPlatformInvoices = (filters = {}) =>
  apiRequest(`${basePath}/platform-invoices${queryString(filters)}`);

export const getPlatformInvoice = (invoiceId) =>
  apiRequest(`${basePath}/platform-invoices/${encodeURIComponent(invoiceId)}`);

export const downloadPlatformInvoicePdf = (invoiceId, preview = false) =>
  apiDownload(
    `${basePath}/platform-invoices/${encodeURIComponent(invoiceId)}/pdf${preview ? "?preview=1" : ""}`,
  );

export const getBusinessInvoices = (filters = {}) =>
  apiRequest(`${basePath}/business-invoices${queryString(filters)}`);

export const getBusinessInvoice = (invoiceId) =>
  apiRequest(`${basePath}/business-invoices/${encodeURIComponent(invoiceId)}`);

export const getPlatformBillingAnalytics = (filters = {}) =>
  apiRequest(`${basePath}/analytics${queryString(filters)}`);
