import jwt from "jsonwebtoken";
import prisma from "../config/prisma.js";
import {
  CUSTOMER_AUTH_COOKIE,
  getRequestCookie
} from "../services/auth-cookie.service.js";

export const createCustomerAuthMiddleware = (db = prisma) =>
  async (req, res, next) => {
    try {
      const authHeader = req.headers.authorization;
      const token = getRequestCookie(req, CUSTOMER_AUTH_COOKIE) ||
        (authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length) : null);
      if (!token) {
        return res.status(401).json({
          success: false,
          message: "Customer access token required."
        });
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      if (
        decoded.tokenType !== "CUSTOMER_PORTAL" ||
        typeof decoded.accountId !== "string" ||
        typeof decoded.customerId !== "string" ||
        !Number.isInteger(decoded.sessionVersion)
      ) {
        return res.status(401).json({
          success: false,
          message: "Invalid customer authentication token."
        });
      }

      const account = await db.customerPortalAccount.findFirst({
        where: {
          id: decoded.accountId,
          customerId: decoded.customerId,
          sessionVersion: decoded.sessionVersion,
          emailVerifiedAt: { not: null }
        },
        select: {
          id: true,
          customerId: true,
          email: true,
          fullName: true,
          sessionVersion: true,
          customer: {
            select: {
              organisationId: true,
              type: true,
              status: true,
              organisation: {
                select: { status: true }
              }
            }
          }
        }
      });

      if (!account || account.customer.status !== "ACTIVE") {
        return res.status(401).json({
          success: false,
          message: "Customer access is unavailable or has been revoked."
        });
      }

      if (account.customer.organisation?.status !== "ACTIVE") {
        return res.status(403).json({
          success: false,
          code: account.customer.organisation?.status === "SUSPENDED"
            ? "ORGANISATION_SUSPENDED"
            : "ORGANISATION_UNAVAILABLE",
          message: "Access to this organisation is unavailable."
        });
      }

      req.customer = {
        accountId: account.id,
        customerId: account.customerId,
        organisationId: account.customer.organisationId,
        customerType: account.customer.type,
        email: account.email,
        fullName: account.fullName,
        sessionVersion: account.sessionVersion
      };

      return next();
    } catch (error) {
      if (
        error.name === "JsonWebTokenError" ||
        error.name === "TokenExpiredError"
      ) {
        return res.status(401).json({
          success: false,
          message: "Invalid or expired customer token."
        });
      }

      console.error("Customer authentication failed:", error.code || error.name);
      return res.status(500).json({
        success: false,
        message: "Unable to authenticate customer."
      });
    }
  };

const customerAuthMiddleware = createCustomerAuthMiddleware();

export default customerAuthMiddleware;
