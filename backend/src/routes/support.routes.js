import express from "express";
import authMiddleware from "../middleware/auth.middleware.js";
import supportBusinessAccountGuard from "../middleware/support-ticket-access.middleware.js";
import {
  createSupportTicket,
  getBusinessSupportTicket,
  listBusinessSupportTickets,
  reopenBusinessSupportTicket,
  replyToBusinessSupportTicket,
} from "../controllers/support-ticket.controller.js";

const router = express.Router();

router.use(authMiddleware, supportBusinessAccountGuard);
router.get("/tickets", listBusinessSupportTickets);
router.post("/tickets", createSupportTicket);
router.get("/tickets/:ticketId", getBusinessSupportTicket);
router.post("/tickets/:ticketId/replies", replyToBusinessSupportTicket);
router.post("/tickets/:ticketId/reopen", reopenBusinessSupportTicket);

export default router;
