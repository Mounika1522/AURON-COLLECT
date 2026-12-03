import { apiRequest } from "./api";

export const getPlatformAdminDashboardMetrics = () =>
  apiRequest("/api/platform-admin/dashboard/metrics");
