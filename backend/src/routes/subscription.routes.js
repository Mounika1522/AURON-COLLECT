import express from "express";
import authMiddleware from "../middleware/auth.middleware.js";
import {
  approvePlanConfiguration,
  createSubscriptionPlan,
  getCurrentSubscription,
  getPlanConfigurations,
  getSubscriptionPlans,
  updatePlanConfiguration
} from "../controllers/subscription.controller.js";
import {
  createSubscriptionOrder,
  disableOrganizationAutoRenew,
  enableOrganizationAutoRenew,
  verifySubscriptionPayment
} from "../controllers/subscription-billing.controller.js";

const router = express.Router();

router.use(authMiddleware);

router.get("/plans", getSubscriptionPlans);
router.get("/plans/configuration", getPlanConfigurations);
router.post("/plans", createSubscriptionPlan);
router.patch("/plans/:code/configuration", updatePlanConfiguration);
router.post("/plans/:code/approve", approvePlanConfiguration);

router.get("/current", getCurrentSubscription);
router.post("/orders", createSubscriptionOrder);
router.post("/orders/verify", verifySubscriptionPayment);
router.post("/:id/enable-auto-renew", enableOrganizationAutoRenew);
router.post("/:id/disable-auto-renew", disableOrganizationAutoRenew);

export default router;
