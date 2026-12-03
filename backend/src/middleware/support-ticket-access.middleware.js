import prisma from "../config/prisma.js";

export const createSupportBusinessAccountGuard = (db = prisma) =>
  async (req, res, next) => {
    try {
      const user = await db.user.findFirst({
        where: {
          id: req.user?.userId,
          organisationId: req.user?.organisationId,
        },
        select: { isActive: true },
      });
      if (!user?.isActive) {
        return res.status(403).json({
          success: false,
          message: "An active business employee account is required for support access.",
        });
      }
      return next();
    } catch (error) {
      console.error("Support business-account check failed:", error?.code || error?.name || "unknown");
      return res.status(500).json({
        success: false,
        message: "Unable to verify business support access.",
      });
    }
  };

const supportBusinessAccountGuard = createSupportBusinessAccountGuard();
export default supportBusinessAccountGuard;
