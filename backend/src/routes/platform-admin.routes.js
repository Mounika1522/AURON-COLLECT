import express from "express";
import rateLimit from "express-rate-limit";
import {
  enrollPlatformAdminMfa,
  getPlatformAdminMe,
  loginPlatformAdmin,
  logoutPlatformAdmin,
  regeneratePlatformAdminRecoveryCodes,
  verifyPlatformAdminMfaEnrollment,
} from "../controllers/platform-admin-auth.controller.js";
import {
  getOrganisation,
  getOrganisationActivity,
  getOrganisationSubscription,
  getOrganisationUsers,
  listOrganisations,
  reactivateOrganisation,
  suspendOrganisation,
} from "../controllers/platform-admin-organisations.controller.js";
import {
  platformAdminAuthMiddleware,
  platformAdminMfaSetupMiddleware,
  rejectAuthorizationHeader,
  requirePlatformAdminPermission,
} from "../middleware/platform-admin-auth.middleware.js";

const router = express.Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many platform administrator authentication attempts.",
  },
});
const mfaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many MFA attempts. Please wait before trying again.",
  },
});

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  res.set("Pragma", "no-cache");
  next();
});
router.use(rejectAuthorizationHeader);
router.post("/auth/login", loginLimiter, loginPlatformAdmin);
router.post(
  "/auth/mfa/enroll",
  mfaLimiter,
  platformAdminMfaSetupMiddleware,
  enrollPlatformAdminMfa,
);
router.post(
  "/auth/mfa/verify",
  mfaLimiter,
  platformAdminMfaSetupMiddleware,
  verifyPlatformAdminMfaEnrollment,
);
router.post("/auth/logout", logoutPlatformAdmin);

router.use(platformAdminAuthMiddleware);
router.get(
  "/auth/me",
  requirePlatformAdminPermission("profile.read"),
  getPlatformAdminMe,
);
router.post(
  "/auth/mfa/recovery-codes/regenerate",
  mfaLimiter,
  requirePlatformAdminPermission("security.manage"),
  regeneratePlatformAdminRecoveryCodes,
);
router.get(
  "/organisations",
  requirePlatformAdminPermission("organisations.read"),
  listOrganisations,
);
router.get(
  "/organisations/:organisationId",
  requirePlatformAdminPermission("organisations.read"),
  getOrganisation,
);
router.get(
  "/organisations/:organisationId/users",
  requirePlatformAdminPermission("users.read"),
  getOrganisationUsers,
);
router.get(
  "/organisations/:organisationId/subscription",
  requirePlatformAdminPermission("subscriptions.read"),
  getOrganisationSubscription,
);
router.get(
  "/organisations/:organisationId/activity",
  requirePlatformAdminPermission("audit.read"),
  getOrganisationActivity,
);
router.post(
  "/organisations/:organisationId/suspend",
  requirePlatformAdminPermission("organisations.manage"),
  suspendOrganisation,
);
router.post(
  "/organisations/:organisationId/reactivate",
  requirePlatformAdminPermission("organisations.manage"),
  reactivateOrganisation,
);

export default router;
