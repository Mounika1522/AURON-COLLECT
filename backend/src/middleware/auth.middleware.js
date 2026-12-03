
import jwt from "jsonwebtoken";
import prisma from "../config/prisma.js";
import {
  getRequestCookie,
  STAFF_AUTH_COOKIE
} from "../services/auth-cookie.service.js";

export const createAuthMiddleware = (db = prisma) =>
  async (req, res, next) => {
    try {
      const authHeader = req.headers.authorization;
      const token = getRequestCookie(req, STAFF_AUTH_COOKIE) ||
        (authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length) : null);

      if (!token) {
        return res.status(401).json({
          success: false,
          message: "Access denied. Token required."
        });
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      if (!decoded.userId || !decoded.organisationId) {
        return res.status(401).json({
          success: false,
          message: "Invalid authentication token"
        });
      }

      const user = await db.user.findFirst({
        where: {
          id: decoded.userId,
          organisationId: decoded.organisationId
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          organisationId: true,
          isActive: true,
          sessionVersion: true,
          organisation: {
            select: { status: true }
          }
        }
      });

      if (!user || !user.isActive) {
        return res.status(401).json({
          success: false,
          message: "User account not found or access revoked"
        });
      }

      if (user.organisation?.status !== "ACTIVE") {
        return res.status(403).json({
          success: false,
          code: user.organisation?.status === "SUSPENDED"
            ? "ORGANISATION_SUSPENDED"
            : "ORGANISATION_UNAVAILABLE",
          message: "Access to this organisation is unavailable."
        });
      }

      const tokenSessionVersion = decoded.sessionVersion ?? 0;
      if (
        !Number.isInteger(tokenSessionVersion) ||
        tokenSessionVersion !== user.sessionVersion
      ) {
        return res.status(401).json({
          success: false,
          message: "Your session is no longer valid. Please sign in again."
        });
      }

      req.user = {
        userId: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        organisationId: user.organisationId
      };

      return next();
    } catch (error) {
      if (
        error.name === "JsonWebTokenError" ||
        error.name === "TokenExpiredError"
      ) {
        return res.status(401).json({
          success: false,
          message: "Invalid or expired token"
        });
      }

      console.error("Authentication error:", error);

      return res.status(500).json({
        success: false,
        message: "Authentication failed"
      });
    }
  };

const authMiddleware = createAuthMiddleware();

export default authMiddleware;
