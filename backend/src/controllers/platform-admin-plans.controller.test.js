import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformAdminPlansController } from "./platform-admin-plans.controller.js";

const createResponse = () => ({
  statusCode: null,
  body: null,
  status(statusCode) {
    this.statusCode = statusCode;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const officialPlan = {
  id: "starter-id",
  name: "Old Starter",
  code: "STARTER",
  description: "Old description",
  features: [],
  monthlyPrice: null,
  yearlyPrice: null,
  currency: "INR",
  maxUsers: null,
  maxCustomers: null,
  maxInvoicesPerMonth: null,
  isActive: false,
  pricingStatus: "PENDING_APPROVAL",
  limitsStatus: "PENDING_APPROVAL",
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-02T00:00:00.000Z"),
};

const customPlan = (overrides = {}) => ({
  id: "custom-id",
  name: "Custom",
  code: "CUSTOM",
  description: "Custom plan",
  features: ["Exports"],
  monthlyPrice: "1200.00",
  yearlyPrice: null,
  currency: "INR",
  maxUsers: 5,
  maxCustomers: 100,
  maxInvoicesPerMonth: 500,
  proposedMonthlyPrice: "1200.00",
  proposedYearlyPrice: null,
  proposedMaxUsers: 5,
  proposedMaxCustomers: 100,
  proposedMaxInvoicesPerMonth: 500,
  isActive: true,
  pricingStatus: "APPROVED",
  limitsStatus: "APPROVED",
  pricingProposalStatus: "APPROVED",
  limitsProposalStatus: "APPROVED",
  createdAt: new Date("2026-02-01T00:00:00.000Z"),
  updatedAt: new Date("2026-02-02T00:00:00.000Z"),
  ...overrides,
});

const makeDatabase = (initialPlans = []) => {
  const plans = initialPlans.map((plan) => ({ ...plan }));
  const audits = [];
  const subscriptions = [];
  const db = {
    subscriptionPlan: {
      findMany: async () => plans,
      findUnique: async ({ where }) => plans.find((plan) => plan.id === where.id) || null,
      create: async ({ data }) => {
        const plan = {
          id: `plan-${plans.length + 1}`,
          ...data,
          createdAt: new Date("2026-03-01T00:00:00.000Z"),
          updatedAt: new Date("2026-03-01T00:00:00.000Z"),
        };
        plans.push(plan);
        return plan;
      },
      update: async ({ where, data }) => {
        const plan = plans.find((item) => item.id === where.id);
        if (!plan) throw Object.assign(new Error("not found"), { code: "P2025" });
        Object.assign(plan, data);
        return plan;
      },
    },
    subscription: {
      findMany: async () => subscriptions,
      findFirst: async () => null,
    },
    platformAuditLog: {
      create: async ({ data }) => {
        audits.push(data);
        return data;
      },
    },
    $transaction: async (callback) => callback(db),
  };
  return { db, plans, audits, subscriptions };
};

const adminRequest = (overrides = {}) => ({
  platformAdmin: { id: "platform-admin-1" },
  params: {},
  query: {},
  body: {},
  ...overrides,
});

test("plan list projects official pricing, counts unique active organisations, and filters", async () => {
  const { db } = makeDatabase([
    officialPlan,
    customPlan({ yearlyPrice: "12000.00" }),
  ]);
  const controller = createPlatformAdminPlansController({ db });
  db.subscription.findMany = async () => [
    { planId: "starter-id", organisationId: "org-1" },
    { planId: "starter-id", organisationId: "org-1" },
    { planId: "custom-id", organisationId: "org-2" },
  ];
  const response = createResponse();

  await controller.listPlans(
    adminRequest({ query: { search: "Starter", status: "ACTIVE", billingCycle: "MONTHLY" } }),
    response,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.plans.length, 1);
  assert.equal(response.body.plans[0].name, "Starter");
  assert.equal(response.body.plans[0].monthlyPrice, "999.00");
  assert.equal(response.body.plans[0].isOfficial, true);
  assert.equal(response.body.plans[0].isActive, true);
  assert.equal(response.body.plans[0].activeOrganisationCount, 1);

  const annualResponse = createResponse();
  await controller.listPlans(
    adminRequest({ query: { billingCycle: "YEARLY" } }),
    annualResponse,
  );
  assert.deepEqual(
    annualResponse.body.plans.map(({ code }) => code),
    ["CUSTOM"],
  );
});

test("plan details contain usage and subscription counts without changing source records", async () => {
  const { db, subscriptions } = makeDatabase([customPlan()]);
  subscriptions.push({ planId: "custom-id", organisationId: "org-1" });
  const controller = createPlatformAdminPlansController({ db });
  const response = createResponse();

  await controller.getPlan(adminRequest({ params: { planId: "custom-id" } }), response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.plan.activeOrganisationCount, 1);
  assert.deepEqual(response.body.plan.features, ["Exports"]);
  assert.equal(response.body.plan.maxUsers, 5);
  assert.equal(response.body.plan.passwordHash, undefined);
  assert.equal(response.body.plan.isActive, true);
});

test("new plans are inactive proposals and creation is audited transactionally", async () => {
  const { db, plans, audits } = makeDatabase();
  const controller = createPlatformAdminPlansController({ db });
  const response = createResponse();

  await controller.createPlan(adminRequest({
    body: {
      name: "Regional",
      code: "REGIONAL",
      description: "For regional teams",
      monthlyPrice: "1500",
      yearlyPrice: null,
      currency: "INR",
      features: ["Exports", "Team seats"],
      usageLimits: {
        maxUsers: 10,
        maxCustomers: null,
        maxInvoicesPerMonth: 1000,
      },
    },
  }), response);

  assert.equal(response.statusCode, 201);
  assert.equal(plans[0].isActive, false);
  assert.equal(plans[0].monthlyPrice, null);
  assert.equal(plans[0].proposedMonthlyPrice, "1500.00");
  assert.equal(plans[0].pricingStatus, "PENDING_APPROVAL");
  assert.deepEqual(plans[0].features, ["Exports", "Team seats"]);
  assert.equal(audits[0].action, "SUBSCRIPTION_PLAN_CREATED");
  assert.equal(audits[0].platformAdminId, "platform-admin-1");
});

test("invalid price, duplicate official code, and malformed filters are rejected", async () => {
  const { db } = makeDatabase();
  const controller = createPlatformAdminPlansController({ db });
  const badPrice = createResponse();
  await controller.createPlan(adminRequest({
    body: {
      name: "Bad",
      code: "BAD",
      monthlyPrice: "1.999",
      yearlyPrice: null,
      currency: "INR",
      features: [],
      usageLimits: { maxUsers: null },
    },
  }), badPrice);
  assert.equal(badPrice.statusCode, 400);

  const duplicate = createResponse();
  await controller.createPlan(adminRequest({
    body: {
      name: "Starter copy",
      code: "STARTER",
      monthlyPrice: "999",
      yearlyPrice: null,
      currency: "INR",
      features: [],
      usageLimits: { maxUsers: null },
    },
  }), duplicate);
  assert.equal(duplicate.statusCode, 409);

  let queried = false;
  db.subscriptionPlan.findMany = async () => {
    queried = true;
    return [];
  };
  const badFilter = createResponse();
  await controller.listPlans(adminRequest({ query: { status: "ARCHIVED" } }), badFilter);
  assert.equal(badFilter.statusCode, 400);
  assert.equal(queried, false);
});

test("editing custom pricing stores a proposal without changing active price or subscription", async () => {
  const { db, plans, audits, subscriptions } = makeDatabase([customPlan({
    yearlyPrice: "12000.00",
    proposedYearlyPrice: null,
  })]);
  subscriptions.push({ planId: "custom-id", organisationId: "org-1" });
  const controller = createPlatformAdminPlansController({ db });
  const response = createResponse();

  await controller.updatePlan(adminRequest({
    params: { planId: "custom-id" },
    body: {
      monthlyPrice: "1400.00",
      features: ["Exports", "Audit trail"],
      usageLimits: { maxUsers: 8 },
    },
  }), response);

  assert.equal(response.statusCode, 200);
  assert.equal(plans[0].monthlyPrice, "1200.00");
  assert.equal(plans[0].proposedMonthlyPrice, "1400.00");
  assert.equal(plans[0].proposedYearlyPrice, "12000.00");
  assert.equal(plans[0].isActive, true);
  assert.deepEqual(plans[0].features, ["Exports", "Audit trail"]);
  assert.equal(audits[0].action, "SUBSCRIPTION_PLAN_UPDATED");
  assert.equal(subscriptions[0].organisationId, "org-1");
});

test("configuration approval applies future prices without activating the plan", async () => {
  const pending = customPlan({
    isActive: false,
    proposedMonthlyPrice: "1600.00",
    pricingProposalStatus: "PENDING_APPROVAL",
    proposedMaxUsers: 12,
    limitsProposalStatus: "PENDING_APPROVAL",
  });
  const { db, plans, audits } = makeDatabase([pending]);
  const controller = createPlatformAdminPlansController({ db });
  const response = createResponse();

  await controller.approvePlanConfiguration(adminRequest({
    params: { planId: "custom-id" },
    body: { pricing: true, limits: true },
  }), response);

  assert.equal(response.statusCode, 200);
  assert.equal(plans[0].monthlyPrice, "1600.00");
  assert.equal(plans[0].maxUsers, 12);
  assert.equal(plans[0].isActive, false);
  assert.equal(audits[0].action, "SUBSCRIPTION_PLAN_CONFIGURATION_APPROVED");
});

test("partial usage-limit proposals preserve approved limits that were not changed", async () => {
  const current = customPlan({
    limitsProposalStatus: "APPROVED",
    proposedMaxUsers: null,
    proposedMaxCustomers: null,
    proposedMaxInvoicesPerMonth: null,
  });
  const { db, plans } = makeDatabase([current]);
  const controller = createPlatformAdminPlansController({ db });
  const update = createResponse();
  await controller.updatePlan(adminRequest({
    params: { planId: "custom-id" },
    body: { usageLimits: { maxUsers: 8 } },
  }), update);

  assert.equal(update.statusCode, 200);
  assert.equal(plans[0].proposedMaxUsers, 8);
  assert.equal(plans[0].proposedMaxCustomers, 100);
  assert.equal(plans[0].proposedMaxInvoicesPerMonth, 500);

  const approval = createResponse();
  await controller.approvePlanConfiguration(adminRequest({
    params: { planId: "custom-id" },
    body: { limits: true },
  }), approval);

  assert.equal(approval.statusCode, 200);
  assert.equal(plans[0].maxUsers, 8);
  assert.equal(plans[0].maxCustomers, 100);
  assert.equal(plans[0].maxInvoicesPerMonth, 500);
});

test("pricing approval is blocked for legacy auto-renewals without a price snapshot", async () => {
  const pending = customPlan({
    proposedMonthlyPrice: "1600.00",
    pricingProposalStatus: "PENDING_APPROVAL",
  });
  const { db } = makeDatabase([pending]);
  db.subscription.findFirst = async () => ({ id: "legacy-subscription" });
  const controller = createPlatformAdminPlansController({ db });
  const response = createResponse();

  await controller.approvePlanConfiguration(adminRequest({
    params: { planId: "custom-id" },
    body: { pricing: true },
  }), response);

  assert.equal(response.statusCode, 409);
  assert.equal(response.body.success, false);
  assert.equal(pending.monthlyPrice, "1200.00");
});

test("activation requires approved INR configuration and deactivation preserves subscriptions", async () => {
  const { db, plans, audits, subscriptions } = makeDatabase([
    customPlan({ isActive: false, pricingStatus: "PENDING_APPROVAL" }),
  ]);
  subscriptions.push({ planId: "custom-id", organisationId: "org-1" });
  const controller = createPlatformAdminPlansController({ db });
  const blocked = createResponse();

  await controller.setPlanStatus(adminRequest({
    params: { planId: "custom-id" },
    body: { isActive: true },
  }), blocked);
  assert.equal(blocked.statusCode, 409);

  plans[0].pricingStatus = "APPROVED";
  const activated = createResponse();
  await controller.setPlanStatus(adminRequest({
    params: { planId: "custom-id" },
    body: { isActive: true },
  }), activated);
  assert.equal(activated.statusCode, 200);
  assert.equal(plans[0].isActive, true);

  const deactivated = createResponse();
  await controller.setPlanStatus(adminRequest({
    params: { planId: "custom-id" },
    body: { isActive: false },
  }), deactivated);
  assert.equal(deactivated.statusCode, 200);
  assert.equal(plans[0].isActive, false);
  assert.equal(subscriptions.length, 1);
  assert.deepEqual(audits.map(({ action }) => action), [
    "SUBSCRIPTION_PLAN_ACTIVATED",
    "SUBSCRIPTION_PLAN_DEACTIVATED",
  ]);
});

test("official plan edits and status changes are rejected", async () => {
  const { db } = makeDatabase([officialPlan]);
  const controller = createPlatformAdminPlansController({ db });
  const update = createResponse();
  await controller.updatePlan(adminRequest({
    params: { planId: "starter-id" },
    body: { monthlyPrice: "1100" },
  }), update);
  assert.equal(update.statusCode, 409);

  const status = createResponse();
  await controller.setPlanStatus(adminRequest({
    params: { planId: "starter-id" },
    body: { isActive: false },
  }), status);
  assert.equal(status.statusCode, 409);
});

test("active custom plans cannot have checkout currency changed in place", async () => {
  const { db, plans } = makeDatabase([customPlan()]);
  const controller = createPlatformAdminPlansController({ db });
  const response = createResponse();

  await controller.updatePlan(adminRequest({
    params: { planId: "custom-id" },
    body: { currency: "USD" },
  }), response);

  assert.equal(response.statusCode, 409);
  assert.equal(plans[0].currency, "INR");
});
