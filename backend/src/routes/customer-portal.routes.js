import express from "express";
import rateLimit from "express-rate-limit";
import customerAuthMiddleware from "../middleware/customer-auth.middleware.js";
import {
  answerCustomerAssistant,
  getCustomerAssistantHistory
} from "../controllers/customer-assistant.controller.js";
import {
  changeCustomerPassword,
  getCustomerDashboard,
  getCustomerInvoicePdf,
  getCustomerInvoices,
  getCustomerNotifications,
  getCustomerProfile,
  getCustomerReceiptPdf,
  getCustomerReceipts,
  markAllCustomerNotificationsRead,
  markCustomerNotificationRead,
  updateCustomerProfile
} from "../controllers/customer-portal.controller.js";
import {
  denyCustomerOrganizationSubscriptionAccess
} from "../controllers/customer-organization-subscription.controller.js";

const router = express.Router();
const customerAssistantLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { success: false, message: "Please wait a moment before asking Auron another question." }
});

router.use(customerAuthMiddleware);
router.use("/organization-subscription", denyCustomerOrganizationSubscriptionAccess);
router.use("/subscriptions", (_req, res) =>
  res.status(404).json({ success: false, message: "Not found." })
);
router.get("/profile", getCustomerProfile);
router.patch("/profile", updateCustomerProfile);
router.patch("/profile/password", changeCustomerPassword);
router.get("/dashboard", getCustomerDashboard);
router.get("/invoices", getCustomerInvoices);
router.get("/invoices/:invoiceId/pdf", getCustomerInvoicePdf);
router.get("/receipts", getCustomerReceipts);
router.get("/receipts/:receiptId/pdf", getCustomerReceiptPdf);
router.get("/notifications", getCustomerNotifications);
router.patch("/notifications/read-all", markAllCustomerNotificationsRead);
router.patch("/notifications/:notificationId/read", markCustomerNotificationRead);
router.get("/assistant/history", customerAssistantLimit, getCustomerAssistantHistory);
router.post("/assistant/chat", customerAssistantLimit, answerCustomerAssistant);

export default router;
