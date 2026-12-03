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
  cancelMfaReenrollment,
  changePassword,
  getProfile,
  getSecurityActivity,
  getSecurityOverview,
  getSessions,
  revokeOtherSessions,
  startMfaReenrollment,
  updateProfile,
  verifyMfaReenrollment,
} from "../controllers/platform-admin-profile.controller.js";
import {
  getOrganisation,
  getOrganisationActivity,
  getOrganisationSubscription,
  getOrganisationUsers,
  listOrganisations,
  reactivateOrganisation,
  suspendOrganisation,
} from "../controllers/platform-admin-organisations.controller.js";
import { getPlatformAdminDashboardMetrics } from "../controllers/platform-admin-dashboard.controller.js";
import {
  activateBusinessUser,
  deactivateBusinessUser,
  getBusinessUser,
  listBusinessUsers,
} from "../controllers/platform-admin-users.controller.js";
import {
  approvePlanConfiguration,
  createPlan,
  getPlan,
  listPlans,
  setPlanStatus,
  updatePlan,
} from "../controllers/platform-admin-plans.controller.js";
import {
  disableAutoRenew,
  getSubscription,
  getSubscriptionAnalytics,
  getSubscriptionPayments,
  listSubscriptions,
} from "../controllers/platform-admin-subscriptions.controller.js";
import {
  getAvailableFilterOptions,
  getBusinessCollection,
  getPaymentSummary,
  getPlatformPayment,
  getReconciliation,
  getRevenueAnalytics,
  listBusinessCollections,
  listPlatformPayments,
} from "../controllers/platform-admin-finance.controller.js";
import {
  downloadPlatformInvoicePdf,
  getBillingAnalytics,
  getBillingFilterOptions,
  getBillingSummary,
  getBusinessInvoice,
  getPlatformInvoice,
  listBusinessInvoices,
  listPlatformInvoices,
} from "../controllers/platform-admin-billing.controller.js";
import {
  getAuditEvent,
  getAuditFilterOptions,
  getAuditSummary,
  listAuditLogs,
} from "../controllers/platform-admin-audit.controller.js";
import {
  getEmailDeliveryStatus,
  getEmailTemplate,
  getNotification,
  getNotificationFilterOptions,
  getNotificationPreferences,
  getNotificationSummary,
  listEmailTemplates,
  listNotifications,
} from "../controllers/platform-admin-notifications.controller.js";
import {
  getEmailConfiguration,
  getPlatformSettings,
  getSecurityConfiguration,
  getSubscriptionConfiguration,
  updateApplicationPreferences,
  updatePlatformInformation,
} from "../controllers/platform-admin-settings.controller.js";
import {
  exportPlatformAdminReport,
  getPlatformAdminReport,
  getPlatformAdminReportFilterOptions,
} from "../controllers/platform-admin-reports.controller.js";
import {
  addPlatformSupportInternalNote,
  addPlatformSupportReply,
  assignPlatformSupportTicket,
  changePlatformSupportTicketPriority,
  changePlatformSupportTicketStatus,
  getPlatformSupportAnalytics,
  getPlatformSupportTicket,
  getPlatformSupportTicketActivity,
  listPlatformSupportTickets,
  listSupportTicketAssignees,
} from "../controllers/support-ticket.controller.js";
import {
  PLATFORM_ADMIN_AUTH_RATE_LIMIT,
  PLATFORM_ADMIN_MFA_RATE_LIMIT,
  PLATFORM_ADMIN_RATE_LIMIT_WINDOW_MS,
} from "../services/platform-admin-auth.service.js";
import {
  platformAdminAuthMiddleware,
  platformAdminMfaSetupMiddleware,
  rejectAuthorizationHeader,
  requirePlatformAdminPermission,
} from "../middleware/platform-admin-auth.middleware.js";

const router = express.Router();
const loginLimiter = rateLimit({
  windowMs: PLATFORM_ADMIN_RATE_LIMIT_WINDOW_MS,
  limit: PLATFORM_ADMIN_AUTH_RATE_LIMIT,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many platform administrator authentication attempts.",
  },
});
const mfaLimiter = rateLimit({
  windowMs: PLATFORM_ADMIN_RATE_LIMIT_WINDOW_MS,
  limit: PLATFORM_ADMIN_MFA_RATE_LIMIT,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many MFA attempts. Please wait before trying again.",
  },
});
const profileSecurityLimiter = rateLimit({
  windowMs: PLATFORM_ADMIN_RATE_LIMIT_WINDOW_MS,
  limit: PLATFORM_ADMIN_MFA_RATE_LIMIT,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many security attempts. Please wait before trying again.",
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
router.get(
  "/profile",
  requirePlatformAdminPermission("profile.read"),
  getProfile,
);
router.patch(
  "/profile",
  profileSecurityLimiter,
  requirePlatformAdminPermission("security.manage"),
  updateProfile,
);
router.get(
  "/profile/security",
  requirePlatformAdminPermission("profile.read"),
  getSecurityOverview,
);
router.get(
  "/profile/activity",
  requirePlatformAdminPermission("profile.read"),
  getSecurityActivity,
);
router.get(
  "/profile/sessions",
  requirePlatformAdminPermission("profile.read"),
  getSessions,
);
router.post(
  "/profile/password",
  profileSecurityLimiter,
  requirePlatformAdminPermission("security.manage"),
  changePassword,
);
router.post(
  "/profile/mfa/re-enrollment/start",
  profileSecurityLimiter,
  requirePlatformAdminPermission("security.manage"),
  startMfaReenrollment,
);
router.post(
  "/profile/mfa/re-enrollment/verify",
  profileSecurityLimiter,
  requirePlatformAdminPermission("security.manage"),
  verifyMfaReenrollment,
);
router.post(
  "/profile/mfa/re-enrollment/cancel",
  profileSecurityLimiter,
  requirePlatformAdminPermission("security.manage"),
  cancelMfaReenrollment,
);
router.post(
  "/profile/sessions/revoke-others",
  profileSecurityLimiter,
  requirePlatformAdminPermission("security.manage"),
  revokeOtherSessions,
);
router.post(
  "/auth/mfa/recovery-codes/regenerate",
  mfaLimiter,
  requirePlatformAdminPermission("security.manage"),
  regeneratePlatformAdminRecoveryCodes,
);
router.get(
  "/dashboard/metrics",
  requirePlatformAdminPermission("dashboard.read"),
  getPlatformAdminDashboardMetrics,
);
router.get(
  "/organisations",
  requirePlatformAdminPermission("organisations.read"),
  listOrganisations,
);
router.get(
  "/users",
  requirePlatformAdminPermission("users.read"),
  listBusinessUsers,
);
router.get(
  "/users/:userId",
  requirePlatformAdminPermission("users.read"),
  getBusinessUser,
);
router.post(
  "/users/:userId/activate",
  requirePlatformAdminPermission("users.manage"),
  activateBusinessUser,
);
router.post(
  "/users/:userId/deactivate",
  requirePlatformAdminPermission("users.manage"),
  deactivateBusinessUser,
);
router.get(
  "/support/analytics",
  requirePlatformAdminPermission("support.read"),
  getPlatformSupportAnalytics,
);
router.get(
  "/support/tickets",
  requirePlatformAdminPermission("support.read"),
  listPlatformSupportTickets,
);
router.get(
  "/support/assignees",
  requirePlatformAdminPermission("support.manage"),
  listSupportTicketAssignees,
);
router.get(
  "/support/tickets/:ticketId/activity",
  requirePlatformAdminPermission("support.read"),
  getPlatformSupportTicketActivity,
);
router.get(
  "/support/tickets/:ticketId",
  requirePlatformAdminPermission("support.read"),
  getPlatformSupportTicket,
);
router.patch(
  "/support/tickets/:ticketId/assignment",
  requirePlatformAdminPermission("support.manage"),
  assignPlatformSupportTicket,
);
router.post(
  "/support/tickets/:ticketId/replies",
  requirePlatformAdminPermission("support.manage"),
  addPlatformSupportReply,
);
router.post(
  "/support/tickets/:ticketId/notes",
  requirePlatformAdminPermission("support.manage"),
  addPlatformSupportInternalNote,
);
router.patch(
  "/support/tickets/:ticketId/priority",
  requirePlatformAdminPermission("support.manage"),
  changePlatformSupportTicketPriority,
);
router.patch(
  "/support/tickets/:ticketId/status",
  requirePlatformAdminPermission("support.manage"),
  changePlatformSupportTicketStatus,
);
router.get("/plans", requirePlatformAdminPermission("plans.read"), listPlans);
router.get("/plans/:planId", requirePlatformAdminPermission("plans.read"), getPlan);
router.post("/plans", requirePlatformAdminPermission("plans.manage"), createPlan);
router.patch(
  "/plans/:planId",
  requirePlatformAdminPermission("plans.manage"),
  updatePlan,
);
router.patch(
  "/plans/:planId/approvals",
  requirePlatformAdminPermission("plans.manage"),
  approvePlanConfiguration,
);
router.patch(
  "/plans/:planId/status",
  requirePlatformAdminPermission("plans.manage"),
  setPlanStatus,
);
router.get(
  "/subscriptions",
  requirePlatformAdminPermission("subscriptions.read"),
  listSubscriptions,
);
router.get(
  "/subscriptions/analytics",
  requirePlatformAdminPermission("subscriptions.read"),
  getSubscriptionAnalytics,
);
router.get(
  "/subscriptions/:subscriptionId/payments",
  requirePlatformAdminPermission("subscriptions.read"),
  getSubscriptionPayments,
);
router.get(
  "/subscriptions/:subscriptionId",
  requirePlatformAdminPermission("subscriptions.read"),
  getSubscription,
);
router.post(
  "/subscriptions/:subscriptionId/disable-auto-renew",
  requirePlatformAdminPermission("subscriptions.manage"),
  disableAutoRenew,
);
router.get(
  "/finance/summary",
  requirePlatformAdminPermission("finance.read"),
  getPaymentSummary,
);
router.get(
  "/finance/filter-options",
  requirePlatformAdminPermission("finance.read"),
  getAvailableFilterOptions,
);
router.get(
  "/finance/platform-payments",
  requirePlatformAdminPermission("finance.read"),
  listPlatformPayments,
);
router.get(
  "/finance/platform-payments/:paymentId",
  requirePlatformAdminPermission("finance.read"),
  getPlatformPayment,
);
router.get(
  "/finance/business-collections",
  requirePlatformAdminPermission("finance.read"),
  listBusinessCollections,
);
router.get(
  "/finance/business-collections/:receiptId",
  requirePlatformAdminPermission("finance.read"),
  getBusinessCollection,
);
router.get(
  "/finance/revenue-analytics",
  requirePlatformAdminPermission("finance.read"),
  getRevenueAnalytics,
);
router.get(
  "/finance/reconciliation",
  requirePlatformAdminPermission("finance.read"),
  getReconciliation,
);
router.get(
  "/billing/summary",
  requirePlatformAdminPermission("finance.read"),
  getBillingSummary,
);
router.get(
  "/billing/filter-options",
  requirePlatformAdminPermission("finance.read"),
  getBillingFilterOptions,
);
router.get(
  "/billing/analytics",
  requirePlatformAdminPermission("finance.read"),
  getBillingAnalytics,
);
router.get(
  "/billing/platform-invoices",
  requirePlatformAdminPermission("finance.read"),
  listPlatformInvoices,
);
router.get(
  "/billing/platform-invoices/:invoiceId/pdf",
  requirePlatformAdminPermission("finance.read"),
  downloadPlatformInvoicePdf,
);
router.get(
  "/billing/platform-invoices/:invoiceId",
  requirePlatformAdminPermission("finance.read"),
  getPlatformInvoice,
);
router.get(
  "/billing/business-invoices",
  requirePlatformAdminPermission("finance.read"),
  listBusinessInvoices,
);
router.get(
  "/billing/business-invoices/:invoiceId",
  requirePlatformAdminPermission("finance.read"),
  getBusinessInvoice,
);
router.get(
  "/audit-logs/summary",
  requirePlatformAdminPermission("audit.read"),
  getAuditSummary,
);
router.get(
  "/audit-logs/filter-options",
  requirePlatformAdminPermission("audit.read"),
  getAuditFilterOptions,
);
router.get(
  "/audit-logs",
  requirePlatformAdminPermission("audit.read"),
  listAuditLogs,
);
router.get(
  "/audit-logs/:eventId",
  requirePlatformAdminPermission("audit.read"),
  getAuditEvent,
);
router.get(
  "/notifications/summary",
  requirePlatformAdminPermission("notifications.read"),
  getNotificationSummary,
);
router.get(
  "/notifications/filter-options",
  requirePlatformAdminPermission("notifications.read"),
  getNotificationFilterOptions,
);
router.get(
  "/notifications/preferences",
  requirePlatformAdminPermission("notifications.read"),
  getNotificationPreferences,
);
router.get(
  "/notifications/templates",
  requirePlatformAdminPermission("notifications.read"),
  listEmailTemplates,
);
router.get(
  "/notifications/templates/:templateId",
  requirePlatformAdminPermission("notifications.read"),
  getEmailTemplate,
);
router.get(
  "/notifications/delivery/:attemptId",
  requirePlatformAdminPermission("notifications.read"),
  getEmailDeliveryStatus,
);
router.get(
  "/notifications",
  requirePlatformAdminPermission("notifications.read"),
  listNotifications,
);
router.get(
  "/notifications/:notificationId",
  requirePlatformAdminPermission("notifications.read"),
  getNotification,
);
router.get(
  "/settings",
  requirePlatformAdminPermission("settings.read"),
  getPlatformSettings,
);
router.patch(
  "/settings/platform-information",
  requirePlatformAdminPermission("settings.manage"),
  updatePlatformInformation,
);
router.patch(
  "/settings/application-preferences",
  requirePlatformAdminPermission("settings.manage"),
  updateApplicationPreferences,
);
router.get(
  "/settings/security",
  requirePlatformAdminPermission("settings.read"),
  getSecurityConfiguration,
);
router.get(
  "/settings/email",
  requirePlatformAdminPermission("settings.read"),
  getEmailConfiguration,
);
router.get(
  "/settings/subscriptions",
  requirePlatformAdminPermission("settings.read"),
  getSubscriptionConfiguration,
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
router.get(
  "/reports/filter-options",
  requirePlatformAdminPermission("reports.read"),
  getPlatformAdminReportFilterOptions,
);
router.get(
  "/reports",
  requirePlatformAdminPermission("reports.read"),
  getPlatformAdminReport,
);
router.get(
  "/reports/export",
  requirePlatformAdminPermission("reports.read"),
  exportPlatformAdminReport,
);

export default router;
