import prisma from "../config/prisma.js";
import { getOfficialSubscriptionPlan } from "../services/official-subscription-plans.js";
import { writePlatformAuditLog } from "../services/platform-admin-audit.service.js";

const PLAN_FIELDS = [
  "name",
  "code",
  "description",
  "monthlyPrice",
  "yearlyPrice",
  "currency",
  "features",
  "usageLimits",
];
const USAGE_LIMIT_FIELDS = [
  "maxUsers",
  "maxCustomers",
  "maxInvoicesPerMonth",
];
const ACTIVE_SUBSCRIPTION_STATUSES = ["ACTIVE", "SCHEDULED"];
const MAX_FEATURES = 40;
const MAX_FEATURE_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_PLAN_PRICE = "999999999999.99";

export class PlatformPlanError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "PlatformPlanError";
    this.status = status;
  }
}

const hasControlCharacters = (value) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const rejectUnknownFields = (value, allowed, label) => {
  const unexpected = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unexpected.length) {
    throw new PlatformPlanError(`${label} contains unsupported fields.`);
  }
};

const parseText = (value, field, { required = false, maxLength = 200 } = {}) => {
  if (value === undefined && !required) return undefined;
  if (value === null && !required) return null;
  if (typeof value !== "string" || hasControlCharacters(value)) {
    throw new PlatformPlanError(`${field} must be a valid string.`);
  }
  const trimmed = value.trim();
  if (!trimmed && required) {
    throw new PlatformPlanError(`${field} is required.`);
  }
  if (trimmed.length > maxLength) {
    throw new PlatformPlanError(`${field} must be ${maxLength} characters or fewer.`);
  }
  return trimmed || null;
};

const parsePlanCode = (value) => {
  const code = parseText(value, "code", { required: true, maxLength: 40 });
  if (!/^[A-Z][A-Z0-9_]{1,39}$/.test(code)) {
    throw new PlatformPlanError(
      "code must start with a letter and contain only uppercase letters, numbers, or underscores.",
    );
  }
  return code;
};

const parsePrice = (value, field) => {
  if (value === null) return null;
  if (
    (typeof value !== "string" && typeof value !== "number") ||
    !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(String(value))
  ) {
    throw new PlatformPlanError(
      `${field} must be a non-negative amount with at most two decimal places.`,
    );
  }
  const normalized = String(value).includes(".")
    ? String(value).padEnd(String(value).indexOf(".") + 3, "0")
    : `${value}.00`;
  if (normalized > MAX_PLAN_PRICE) {
    throw new PlatformPlanError(`${field} exceeds the supported amount.`);
  }
  return normalized;
};

const priceIsPositive = (value) => value != null && Number(value) > 0;

const parseCurrency = (value) => {
  if (typeof value !== "string") {
    throw new PlatformPlanError("currency must be a three-letter ISO currency code.");
  }
  const currency = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new PlatformPlanError("currency must be a three-letter ISO currency code.");
  }
  try {
    new Intl.NumberFormat("en", { style: "currency", currency });
  } catch {
    throw new PlatformPlanError("currency is not supported by this application.");
  }
  return currency;
};

const parseFeatures = (value) => {
  if (!Array.isArray(value) || value.length > MAX_FEATURES) {
    throw new PlatformPlanError(`features must be an array of up to ${MAX_FEATURES} items.`);
  }
  const features = value.map((feature) => {
    const parsed = parseText(feature, "feature", {
      required: true,
      maxLength: MAX_FEATURE_LENGTH,
    });
    if (!parsed) throw new PlatformPlanError("features cannot contain empty items.");
    return parsed;
  });
  if (new Set(features.map((feature) => feature.toLocaleLowerCase())).size !== features.length) {
    throw new PlatformPlanError("features cannot contain duplicates.");
  }
  return features;
};

const parseUsageLimits = (value) => {
  if (!isPlainObject(value)) {
    throw new PlatformPlanError("usageLimits must be an object.");
  }
  rejectUnknownFields(value, USAGE_LIMIT_FIELDS, "usageLimits");
  if (Object.keys(value).length === 0) {
    throw new PlatformPlanError("usageLimits must include at least one limit.");
  }
  const result = {};
  for (const field of USAGE_LIMIT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(value, field)) continue;
    const limit = value[field];
    if (limit === null) {
      result[field] = null;
      continue;
    }
    if (!Number.isInteger(limit) || limit < 0 || limit > 2147483647) {
      throw new PlatformPlanError(`${field} must be a non-negative integer or null.`);
    }
    result[field] = limit;
  }
  return result;
};

const parsePlanPayload = (body, { create = false } = {}) => {
  if (!isPlainObject(body)) {
    throw new PlatformPlanError("A JSON object is required.");
  }
  rejectUnknownFields(body, PLAN_FIELDS, "Plan");
  if (!create && Object.prototype.hasOwnProperty.call(body, "code")) {
    throw new PlatformPlanError("Plan codes cannot be changed.");
  }
  if (create && !["name", "code", "monthlyPrice", "yearlyPrice", "currency", "features", "usageLimits"].every(
    (field) => Object.prototype.hasOwnProperty.call(body, field),
  )) {
    throw new PlatformPlanError(
      "name, code, prices, currency, features, and usageLimits are required.",
    );
  }
  if (!create && Object.keys(body).length === 0) {
    throw new PlatformPlanError("At least one plan field must be provided.");
  }

  const data = {};
  if (Object.prototype.hasOwnProperty.call(body, "name")) {
    data.name = parseText(body.name, "name", { required: true, maxLength: 100 });
  }
  if (create) data.code = parsePlanCode(body.code);
  if (Object.prototype.hasOwnProperty.call(body, "description")) {
    data.description = parseText(body.description, "description", {
      maxLength: MAX_DESCRIPTION_LENGTH,
    });
  }
  if (Object.prototype.hasOwnProperty.call(body, "currency")) {
    data.currency = parseCurrency(body.currency);
  }
  const hasPriceProposal =
    Object.prototype.hasOwnProperty.call(body, "monthlyPrice") ||
    Object.prototype.hasOwnProperty.call(body, "yearlyPrice");
  if (hasPriceProposal) {
    const monthlyPrice = Object.prototype.hasOwnProperty.call(body, "monthlyPrice")
      ? parsePrice(body.monthlyPrice, "monthlyPrice")
      : undefined;
    const yearlyPrice = Object.prototype.hasOwnProperty.call(body, "yearlyPrice")
      ? parsePrice(body.yearlyPrice, "yearlyPrice")
      : undefined;
    if (monthlyPrice !== undefined) data.proposedMonthlyPrice = monthlyPrice;
    if (yearlyPrice !== undefined) data.proposedYearlyPrice = yearlyPrice;
    data.pricingProposalStatus = "PENDING_APPROVAL";
  }
  if (Object.prototype.hasOwnProperty.call(body, "features")) {
    data.features = parseFeatures(body.features);
  }
  if (Object.prototype.hasOwnProperty.call(body, "usageLimits")) {
    const limits = parseUsageLimits(body.usageLimits);
    for (const [field, value] of Object.entries(limits)) {
      data[`proposed${field[0].toUpperCase()}${field.slice(1)}`] = value;
    }
    data.limitsProposalStatus = "PENDING_APPROVAL";
  }
  if (create) {
    if (
      !priceIsPositive(data.proposedMonthlyPrice) &&
      !priceIsPositive(data.proposedYearlyPrice)
    ) {
      throw new PlatformPlanError("At least one proposed price must be greater than zero.");
    }
    data.description ??= null;
  }
  return { data, hasPriceProposal };
};

const parseApprovalRequest = (body) => {
  if (!isPlainObject(body)) {
    throw new PlatformPlanError("A JSON object is required.");
  }
  rejectUnknownFields(body, ["pricing", "limits"], "Approval");
  const pricing = body.pricing === true;
  const limits = body.limits === true;
  if (!pricing && !limits) {
    throw new PlatformPlanError("Select pricing, limits, or both for approval.");
  }
  if (
    (Object.prototype.hasOwnProperty.call(body, "pricing") &&
      typeof body.pricing !== "boolean") ||
    (Object.prototype.hasOwnProperty.call(body, "limits") &&
      typeof body.limits !== "boolean")
  ) {
    throw new PlatformPlanError("pricing and limits must be booleans.");
  }
  return { pricing, limits };
};

const parseStatusRequest = (body) => {
  if (!isPlainObject(body) || Object.keys(body).length !== 1 ||
      typeof body.isActive !== "boolean") {
    throw new PlatformPlanError("isActive must be a boolean.");
  }
  return body.isActive;
};

const planIsPurchasable = (plan) =>
  plan.currency === "INR" &&
  plan.pricingStatus === "APPROVED" &&
  plan.limitsStatus === "APPROVED" &&
  (priceIsPositive(plan.monthlyPrice) || priceIsPositive(plan.yearlyPrice));

const formatPlan = (plan, activeOrganisationCount = 0) => {
  const officialPlan = getOfficialSubscriptionPlan(plan.code);
  const catalogPlan = officialPlan
    ? {
        ...plan,
        name: officialPlan.name,
        description: officialPlan.description,
        features: [...officialPlan.features],
        monthlyPrice: officialPlan.monthlyPrice,
        yearlyPrice: null,
        currency: officialPlan.currency,
        isActive: true,
      }
    : plan;
  return {
    ...catalogPlan,
    isOfficial: Boolean(officialPlan),
    isPurchasable: officialPlan
      ? officialPlan.monthlyPrice !== null
      : plan.isActive && planIsPurchasable(plan),
    activeOrganisationCount,
  };
};

const filterPlanList = (plans, query = {}) => {
  const search = query.search === undefined ? "" : query.search;
  if (
    typeof search !== "string" ||
    search.length > 120 ||
    hasControlCharacters(search)
  ) {
    throw new PlatformPlanError("search must be 120 characters or fewer.");
  }
  const status = query.status === undefined || query.status === "" ? "ALL" : query.status;
  const billingCycle =
    query.billingCycle === undefined || query.billingCycle === ""
      ? "ALL"
      : query.billingCycle;
  if (!["ALL", "ACTIVE", "INACTIVE"].includes(status)) {
    throw new PlatformPlanError("status must be ACTIVE, INACTIVE, or ALL.");
  }
  if (!["ALL", "MONTHLY", "YEARLY"].includes(billingCycle)) {
    throw new PlatformPlanError("billingCycle must be MONTHLY, YEARLY, or ALL.");
  }
  const needle = search.trim().toLocaleLowerCase();
  return plans.filter((plan) => {
    if (status !== "ALL" && plan.isActive !== (status === "ACTIVE")) return false;
    if (
      billingCycle === "MONTHLY" &&
      !priceIsPositive(plan.monthlyPrice) &&
      !priceIsPositive(plan.proposedMonthlyPrice)
    ) {
      return false;
    }
    if (
      billingCycle === "YEARLY" &&
      !priceIsPositive(plan.yearlyPrice) &&
      !priceIsPositive(plan.proposedYearlyPrice)
    ) {
      return false;
    }
    if (!needle) return true;
    return [
      plan.name,
      plan.code,
      plan.description,
      ...(Array.isArray(plan.features) ? plan.features : []),
    ].some((value) => String(value || "").toLocaleLowerCase().includes(needle));
  });
};

const loadActiveOrganisationCounts = async (db, plans) => {
  if (!plans.length) return new Map();
  const subscriptions = await db.subscription.findMany({
    where: {
      planId: { in: plans.map(({ id }) => id) },
      status: { in: ACTIVE_SUBSCRIPTION_STATUSES },
    },
    select: { planId: true, organisationId: true },
    distinct: ["planId", "organisationId"],
  });
  const counts = new Map();
  const counted = new Set();
  for (const { planId, organisationId } of subscriptions) {
    const key = `${planId}\u0000${organisationId}`;
    if (counted.has(key)) continue;
    counted.add(key);
    counts.set(planId, (counts.get(planId) || 0) + 1);
  }
  return counts;
};

const sendFailure = (res, error) => {
  if (error instanceof PlatformPlanError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  if (error?.code === "P2002") {
    return res.status(409).json({
      success: false,
      message: "A plan with that code already exists.",
    });
  }
  if (error?.code === "P2034") {
    return res.status(409).json({
      success: false,
      message: "The plan changed concurrently. Refresh and try again.",
    });
  }
  if (error?.code === "P2025") {
    return res.status(404).json({ success: false, message: "Plan not found." });
  }
  console.error("Platform plan request failed:", error?.code || error?.name);
  return res.status(500).json({
    success: false,
    message: "Unable to process the subscription plan request.",
  });
};

export const createPlatformAdminPlansController = ({ db = prisma } = {}) => ({
  listPlans: async (req, res) => {
    try {
      filterPlanList([], req.query);
      const plans = await db.subscriptionPlan.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      });
      const counts = await loadActiveOrganisationCounts(db, plans);
      const projected = plans.map((plan) =>
        formatPlan(plan, counts.get(plan.id) || 0),
      );
      return res.status(200).json({
        success: true,
        plans: filterPlanList(projected, req.query),
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  getPlan: async (req, res) => {
    try {
      const plan = await db.subscriptionPlan.findUnique({
        where: { id: req.params.planId },
      });
      if (!plan) {
        return res.status(404).json({ success: false, message: "Plan not found." });
      }
      const counts = await loadActiveOrganisationCounts(db, [plan]);
      return res.status(200).json({
        success: true,
        plan: formatPlan(plan, counts.get(plan.id) || 0),
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  createPlan: async (req, res) => {
    try {
      const { data } = parsePlanPayload(req.body, { create: true });
      if (getOfficialSubscriptionPlan(data.code)) {
        throw new PlatformPlanError(
          "Official AURON COLLECT plans are code-managed and cannot be duplicated.",
          409,
        );
      }
      const plan = await db.$transaction(async (tx) => {
        const created = await tx.subscriptionPlan.create({
          data: {
            ...data,
            monthlyPrice: null,
            yearlyPrice: null,
            maxUsers: null,
            maxCustomers: null,
            maxInvoicesPerMonth: null,
            isActive: false,
            pricingStatus: "PENDING_APPROVAL",
            limitsStatus: "PENDING_APPROVAL",
            pricingApprovedAt: null,
            pricingApprovedBy: null,
            limitsApprovedAt: null,
            limitsApprovedBy: null,
            pricingProposalStatus: "PENDING_APPROVAL",
            limitsProposalStatus: "PENDING_APPROVAL",
          },
        });
        await writePlatformAuditLog(tx, {
          platformAdminId: req.platformAdmin.id,
          action: "SUBSCRIPTION_PLAN_CREATED",
          entityType: "SUBSCRIPTION_PLAN",
          entityId: created.id,
          metadata: {
            planCode: created.code,
            pricingStatus: created.pricingStatus,
            limitsStatus: created.limitsStatus,
          },
        });
        return created;
      });
      return res.status(201).json({
        success: true,
        message: "Plan created as an inactive proposal pending approval.",
        plan: formatPlan(plan),
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  updatePlan: async (req, res) => {
    try {
      const { data, hasPriceProposal } = parsePlanPayload(req.body);
      const plan = await db.$transaction(async (tx) => {
        const current = await tx.subscriptionPlan.findUnique({
          where: { id: req.params.planId },
        });
        if (!current) return null;
        if (getOfficialSubscriptionPlan(current.code)) {
          throw new PlatformPlanError(
            "Official AURON COLLECT plans are code-managed and read-only.",
            409,
          );
        }
        if (
          current.isActive &&
          data.currency !== undefined &&
          data.currency !== current.currency
        ) {
          throw new PlatformPlanError(
            "Deactivate the plan before changing its currency.",
            409,
          );
        }
        if (hasPriceProposal) {
          const preservePendingProposal =
            current.pricingProposalStatus === "PENDING_APPROVAL";
          for (const [proposedField, currentField] of [
            ["proposedMonthlyPrice", "monthlyPrice"],
            ["proposedYearlyPrice", "yearlyPrice"],
          ]) {
            if (!Object.prototype.hasOwnProperty.call(data, proposedField)) {
              data[proposedField] = preservePendingProposal
                ? current[proposedField]
                : current[currentField];
            }
          }
        }
        if (data.limitsProposalStatus === "PENDING_APPROVAL") {
          const preservePendingProposal =
            current.limitsProposalStatus === "PENDING_APPROVAL";
          for (const [proposedField, currentField] of [
            ["proposedMaxUsers", "maxUsers"],
            ["proposedMaxCustomers", "maxCustomers"],
            ["proposedMaxInvoicesPerMonth", "maxInvoicesPerMonth"],
          ]) {
            if (!Object.prototype.hasOwnProperty.call(data, proposedField)) {
              data[proposedField] = preservePendingProposal
                ? current[proposedField]
                : current[currentField];
            }
          }
        }
        const updated = await tx.subscriptionPlan.update({
          where: { id: current.id },
          data,
        });
        await writePlatformAuditLog(tx, {
          platformAdminId: req.platformAdmin.id,
          action: "SUBSCRIPTION_PLAN_UPDATED",
          entityType: "SUBSCRIPTION_PLAN",
          entityId: updated.id,
          metadata: {
            planCode: updated.code,
            changedFields: Object.keys(req.body),
            pricingProposalStatus: hasPriceProposal
              ? "PENDING_APPROVAL"
              : updated.pricingProposalStatus,
          },
        });
        return updated;
      }, { isolationLevel: "Serializable" });
      if (!plan) {
        return res.status(404).json({ success: false, message: "Plan not found." });
      }
      return res.status(200).json({
        success: true,
        message: hasPriceProposal
          ? "Plan updated; proposed prices require approval before taking effect."
          : "Plan updated.",
        plan: formatPlan(plan),
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  approvePlanConfiguration: async (req, res) => {
    try {
      const approval = parseApprovalRequest(req.body);
      const plan = await db.$transaction(async (tx) => {
        const current = await tx.subscriptionPlan.findUnique({
          where: { id: req.params.planId },
        });
        if (!current) return null;
        if (getOfficialSubscriptionPlan(current.code)) {
          throw new PlatformPlanError(
            "Official AURON COLLECT plans do not use database pricing approvals.",
            409,
          );
        }

        const data = {};
        if (approval.pricing) {
          if (current.pricingProposalStatus !== "PENDING_APPROVAL") {
            throw new PlatformPlanError("There is no pending pricing proposal to approve.");
          }
          if (
            !priceIsPositive(current.proposedMonthlyPrice) &&
            !priceIsPositive(current.proposedYearlyPrice)
          ) {
            throw new PlatformPlanError(
              "At least one proposed price must be greater than zero.",
            );
          }
          const currentPriceChanged =
            String(current.monthlyPrice ?? "") !==
              String(current.proposedMonthlyPrice ?? "") ||
            String(current.yearlyPrice ?? "") !==
              String(current.proposedYearlyPrice ?? "");
          if (currentPriceChanged) {
            const legacyAutoRenewal = await tx.subscription.findFirst({
              where: {
                planId: current.id,
                status: "ACTIVE",
                autoRenew: true,
                billingAmount: null,
              },
              select: { id: true },
            });
            if (legacyAutoRenewal) {
              throw new PlatformPlanError(
                "Pricing cannot be changed while an active auto-renewing subscription has no recorded price snapshot.",
                409,
              );
            }
          }
          data.monthlyPrice = current.proposedMonthlyPrice;
          data.yearlyPrice = current.proposedYearlyPrice;
          data.pricingStatus = "APPROVED";
          data.pricingProposalStatus = "APPROVED";
          data.pricingApprovedAt = new Date();
          data.pricingApprovedBy = req.platformAdmin.id;
        }
        if (approval.limits) {
          if (current.limitsProposalStatus !== "PENDING_APPROVAL") {
            throw new PlatformPlanError("There is no pending usage-limit proposal to approve.");
          }
          data.maxUsers = current.proposedMaxUsers;
          data.maxCustomers = current.proposedMaxCustomers;
          data.maxInvoicesPerMonth = current.proposedMaxInvoicesPerMonth;
          data.limitsStatus = "APPROVED";
          data.limitsProposalStatus = "APPROVED";
          data.limitsApprovedAt = new Date();
          data.limitsApprovedBy = req.platformAdmin.id;
        }

        const updated = await tx.subscriptionPlan.update({
          where: { id: current.id },
          data,
        });
        await writePlatformAuditLog(tx, {
          platformAdminId: req.platformAdmin.id,
          action: "SUBSCRIPTION_PLAN_CONFIGURATION_APPROVED",
          entityType: "SUBSCRIPTION_PLAN",
          entityId: updated.id,
          metadata: {
            planCode: updated.code,
            pricingApproved: approval.pricing,
            limitsApproved: approval.limits,
            isActive: updated.isActive,
          },
        });
        return updated;
      }, { isolationLevel: "Serializable" });
      if (!plan) {
        return res.status(404).json({ success: false, message: "Plan not found." });
      }
      return res.status(200).json({
        success: true,
        message: "Configuration approved. Plan availability is unchanged.",
        plan: formatPlan(plan),
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  setPlanStatus: async (req, res) => {
    try {
      const isActive = parseStatusRequest(req.body);
      const plan = await db.$transaction(async (tx) => {
        const current = await tx.subscriptionPlan.findUnique({
          where: { id: req.params.planId },
        });
        if (!current) return null;
        if (getOfficialSubscriptionPlan(current.code)) {
          throw new PlatformPlanError(
            "Official AURON COLLECT plans are code-managed and cannot be toggled here.",
            409,
          );
        }
        if (current.isActive === isActive) return current;
        if (isActive && !planIsPurchasable(current)) {
          throw new PlatformPlanError(
            current.currency !== "INR"
              ? "Subscription checkout currently supports INR plans only."
              : "Approve valid pricing and usage limits before activating this plan.",
            409,
          );
        }
        const updated = await tx.subscriptionPlan.update({
          where: { id: current.id },
          data: { isActive },
        });
        await writePlatformAuditLog(tx, {
          platformAdminId: req.platformAdmin.id,
          action: isActive
            ? "SUBSCRIPTION_PLAN_ACTIVATED"
            : "SUBSCRIPTION_PLAN_DEACTIVATED",
          entityType: "SUBSCRIPTION_PLAN",
          entityId: updated.id,
          metadata: {
            planCode: updated.code,
            previousStatus: current.isActive ? "ACTIVE" : "INACTIVE",
            status: isActive ? "ACTIVE" : "INACTIVE",
          },
        });
        return updated;
      }, { isolationLevel: "Serializable" });
      if (!plan) {
        return res.status(404).json({ success: false, message: "Plan not found." });
      }
      return res.status(200).json({
        success: true,
        message: isActive
          ? "Plan activated for future subscriptions."
          : "Plan deactivated; existing subscriptions were not changed.",
        plan: formatPlan(plan),
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },
});

const controller = createPlatformAdminPlansController();

export const {
  listPlans,
  getPlan,
  createPlan,
  updatePlan,
  approvePlanConfiguration,
  setPlanStatus,
} = controller;
