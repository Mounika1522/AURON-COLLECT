import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canAccessOrganizationBillingPortal,
  canViewOrganizationBillingPlans,
  canCheckoutOfficialPlan,
  canCheckoutPublishedPlan,
  getOfficialPlanChangeAction,
  getApprovedSubscriptionBillingCycles,
  getSubscriptionCatalogPlans,
  getOfficialMonthlyPriceLabel,
  OFFICIAL_SAAS_PLANS
} from './subscription-plans.js';

test('organization plan portal is restricted to organization admins and owners', () => {
  assert.equal(canAccessOrganizationBillingPortal('ADMIN'), true);
  assert.equal(canAccessOrganizationBillingPortal('OWNER'), true);
  assert.equal(canAccessOrganizationBillingPortal('SUPER_ADMIN'), false);
  assert.equal(canAccessOrganizationBillingPortal('EMPLOYEE'), false);
  assert.equal(canAccessOrganizationBillingPortal('USER'), false);
  assert.equal(canAccessOrganizationBillingPortal('COLLECTOR'), false);
  assert.equal(canAccessOrganizationBillingPortal('CUSTOMER'), false);
  assert.equal(canAccessOrganizationBillingPortal(null), false);
  assert.equal(canViewOrganizationBillingPlans({ role: undefined }), false);
  assert.equal(canViewOrganizationBillingPlans({ role: 'CUSTOMER' }), false);
});

test("official plan actions distinguish subscription upgrades and downgrades", () => {
  assert.equal(getOfficialPlanChangeAction("STARTER", null), "Subscribe");
  assert.equal(getOfficialPlanChangeAction("GROWTH", "STARTER"), "Upgrade");
  assert.equal(getOfficialPlanChangeAction("STARTER", "BUSINESS"), "Downgrade");
  assert.equal(getOfficialPlanChangeAction("GROWTH", "GROWTH"), "Current Plan");
});

test("official monthly plan prices match the product pricing", () => {
  assert.deepEqual(
    OFFICIAL_SAAS_PLANS.map(({ code, monthlyPrice }) => [code, monthlyPrice]),
    [
      ['STARTER', 999],
      ['GROWTH', 2499],
      ['BUSINESS', 5999],
      ['ENTERPRISE', null]
    ]
  );
});

test("annual billing is offered only when a published plan cycle is supported and approved", () => {
  assert.deepEqual(getApprovedSubscriptionBillingCycles([]), [
    { value: 'MONTHLY', label: 'Monthly' }
  ]);
  assert.deepEqual(
    getApprovedSubscriptionBillingCycles([{
      code: 'STARTER',
      isActive: true,
      pricingStatus: 'APPROVED',
      limitsStatus: 'PENDING_APPROVAL',
      yearlyPrice: 12000
    }]),
    [{ value: 'MONTHLY', label: 'Monthly' }]
  );
  assert.deepEqual(
    getApprovedSubscriptionBillingCycles([{
      code: 'STARTER',
      isActive: true,
      pricingStatus: 'APPROVED',
      limitsStatus: 'APPROVED',
      currency: 'INR',
      yearlyPrice: 12000
    }]),
    [{ value: 'MONTHLY', label: 'Monthly' }]
  );
  assert.deepEqual(getApprovedSubscriptionBillingCycles([{
    code: 'CUSTOM',
    isActive: true,
    pricingStatus: 'APPROVED',
    limitsStatus: 'APPROVED',
    currency: 'INR',
    yearlyPrice: 12000
  }]), [
    { value: 'MONTHLY', label: 'Monthly' },
    { value: 'YEARLY', label: 'Annual' }
  ]);
  assert.deepEqual(getApprovedSubscriptionBillingCycles(null), [
    { value: 'MONTHLY', label: 'Monthly' }
  ]);
  assert.deepEqual(getApprovedSubscriptionBillingCycles(undefined), [
    { value: 'MONTHLY', label: 'Monthly' }
  ]);
  assert.deepEqual(getApprovedSubscriptionBillingCycles([null, {}]), [
    { value: 'MONTHLY', label: 'Monthly' }
  ]);
});

test('monthly price labels safely support custom-priced plans', () => {
  assert.equal(getOfficialMonthlyPriceLabel(OFFICIAL_SAAS_PLANS[0]), '₹999');
  assert.equal(getOfficialMonthlyPriceLabel(OFFICIAL_SAAS_PLANS[3]), null);
  assert.equal(getOfficialMonthlyPriceLabel(null), null);
  assert.equal(getOfficialMonthlyPriceLabel({ monthlyPrice: undefined }), null);
});

test("checkout requires the matching backend plan with approved price and limits", () => {
  const starter = OFFICIAL_SAAS_PLANS[0];
  const approvedPlan = {
    code: 'STARTER',
    isActive: true,
    pricingStatus: 'APPROVED',
    limitsStatus: 'APPROVED',
    monthlyPrice: "999.00",
    yearlyPrice: null
  };

  assert.equal(canCheckoutOfficialPlan(starter, approvedPlan, 'MONTHLY'), true);
  assert.equal(canCheckoutOfficialPlan(starter, approvedPlan, 'YEARLY'), false);
  assert.equal(canCheckoutOfficialPlan(starter, null, 'MONTHLY'), false);
  assert.equal(canCheckoutOfficialPlan(null, approvedPlan, 'MONTHLY'), false);
  assert.equal(canCheckoutOfficialPlan(starter, {
    ...approvedPlan,
    monthlyPrice: '1000.00'
  }, 'MONTHLY'), false);
  assert.equal(canCheckoutOfficialPlan(starter, {
    ...approvedPlan,
    limitsStatus: 'PENDING_APPROVAL'
  }, 'MONTHLY'), false);
  assert.equal(
    canCheckoutOfficialPlan(OFFICIAL_SAAS_PLANS[3], approvedPlan, 'MONTHLY'),
    false
  );
});

test('built-in monthly plans do not require manual approval but must match official terms', () => {
  const builtInPlan = {
    code: 'STARTER',
    isBuiltIn: true,
    isActive: false,
    pricingStatus: 'PENDING_APPROVAL',
    limitsStatus: 'PENDING_APPROVAL',
    monthlyPrice: '999.00',
    currency: 'INR'
  };

  assert.equal(
    canCheckoutOfficialPlan(OFFICIAL_SAAS_PLANS[0], builtInPlan, 'MONTHLY'),
    true
  );
  assert.equal(
    canCheckoutOfficialPlan(OFFICIAL_SAAS_PLANS[0], builtInPlan, 'YEARLY'),
    false
  );
  assert.equal(
    canCheckoutOfficialPlan(OFFICIAL_SAAS_PLANS[0], {
      ...builtInPlan,
      monthlyPrice: '1000.00'
    }, 'MONTHLY'),
    false
  );
});

test('subscription catalog includes official plans and only active approved custom plans', () => {
  const catalog = getSubscriptionCatalogPlans([
    {
      code: 'CUSTOM_ACTIVE',
      name: 'Custom Active',
      description: 'Published custom plan',
      features: ['Feature A'],
      currency: 'INR',
      isActive: true,
      pricingStatus: 'APPROVED',
      limitsStatus: 'APPROVED'
    },
    {
      code: 'CUSTOM_PENDING',
      name: 'Custom Pending',
      currency: 'INR',
      isActive: true,
      pricingStatus: 'PENDING_APPROVAL',
      limitsStatus: 'APPROVED'
    },
    {
      code: 'CUSTOM_INACTIVE',
      name: 'Custom Inactive',
      currency: 'INR',
      isActive: false,
      pricingStatus: 'APPROVED',
      limitsStatus: 'APPROVED'
    },
    {
      code: 'CUSTOM_USD',
      name: 'Custom USD',
      currency: 'USD',
      isActive: true,
      pricingStatus: 'APPROVED',
      limitsStatus: 'APPROVED'
    }
  ]);

  assert.deepEqual(
    catalog.filter((entry) => entry.isOfficial).map((entry) => entry.plan.code),
    ['STARTER', 'GROWTH', 'BUSINESS', 'ENTERPRISE']
  );
  assert.deepEqual(
    catalog.filter((entry) => !entry.isOfficial).map((entry) => entry.plan.code),
    ['CUSTOM_ACTIVE']
  );
});

test('custom published plans can be checked out only with an approved INR price for the selected cycle', () => {
  const plan = { code: 'CUSTOM', name: 'Custom Plan' };
  const backendPlan = {
    code: 'CUSTOM',
    isActive: true,
    pricingStatus: 'APPROVED',
    limitsStatus: 'APPROVED',
    currency: 'INR',
    monthlyPrice: '1500.00',
    yearlyPrice: '15000.00'
  };

  assert.equal(canCheckoutPublishedPlan(plan, backendPlan, 'MONTHLY'), true);
  assert.equal(canCheckoutPublishedPlan(plan, backendPlan, 'YEARLY'), true);
  assert.equal(canCheckoutPublishedPlan(plan, { ...backendPlan, isActive: false }, 'MONTHLY'), false);
  assert.equal(canCheckoutPublishedPlan(plan, { ...backendPlan, currency: 'USD' }, 'MONTHLY'), false);
  assert.equal(canCheckoutPublishedPlan(plan, { ...backendPlan, monthlyPrice: null }, 'MONTHLY'), false);
  assert.equal(canCheckoutPublishedPlan(plan, { ...backendPlan, code: 'OTHER' }, 'MONTHLY'), false);
});
