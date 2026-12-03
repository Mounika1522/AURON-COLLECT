import prisma from "../config/prisma.js";
import {
  getPlatformAdminDashboardMetrics as loadPlatformAdminDashboardMetrics,
} from "../services/platform-admin-dashboard-metrics.service.js";

export const createPlatformAdminDashboardController = ({
  db = prisma,
  clock = () => new Date(),
} = {}) => ({
  getMetrics: async (_req, res) => {
    try {
      const dashboard = await loadPlatformAdminDashboardMetrics({
        db,
        now: clock(),
      });
      return res.status(200).json({ success: true, ...dashboard });
    } catch (error) {
      const errorCode =
        typeof error?.code === "string"
          ? error.code
          : error instanceof Error
            ? error.name
            : "UnknownError";
      console.error("Platform Admin dashboard metrics failed:", errorCode);
      return res.status(500).json({
        success: false,
        message: "Unable to load platform dashboard metrics.",
      });
    }
  },
});

export const getPlatformAdminDashboardMetrics =
  createPlatformAdminDashboardController().getMetrics;
