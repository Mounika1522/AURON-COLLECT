export const OFFICIAL_SAAS_PLANS = Object.freeze([
  {
    code: 'STARTER',
    name: 'STARTER',
    monthlyPrice: 999,
    description:
      'Customer management, basic invoice tracking, manual receipts, basic ageing and dashboard.',
    features: [
      'Customer management',
      'Basic invoice tracking',
      'Manual receipts',
      'Basic ageing',
      'Dashboard'
    ]
  },
  {
    code: 'GROWTH',
    name: 'GROWTH',
    monthlyPrice: 2499,
    description:
      'Excel imports, partial allocation, task assignment, promises, reminder templates, statements and advanced ageing.',
    features: [
      'Excel imports',
      'Partial allocation',
      'Task assignment',
      'Payment promises',
      'Reminder templates',
      'Statements',
      'Advanced ageing'
    ]
  },
  {
    code: 'BUSINESS',
    name: 'BUSINESS',
    monthlyPrice: 5999,
    description:
      'Advanced workflows, prioritisation, disputes, team performance, dashboards and advanced reporting.',
    features: [
      'Advanced workflows',
      'Prioritisation',
      'Disputes',
      'Team performance',
      'Dashboards',
      'Advanced reporting'
    ]
  },
  {
    code: 'ENTERPRISE',
    name: 'ENTERPRISE',
    monthlyPrice: null,
    description:
      'Custom limits, multi-entity support, advanced access, API, custom reports and integrations.',
    features: [
      'Custom limits',
      'Multi-entity support',
      'Advanced access',
      'API',
      'Custom reports',
      'Integrations'
    ]
  }
]);

export const canAccessOrganizationBillingPortal = (role) =>
  role === 'ADMIN' || role === 'OWNER';

export const canViewOrganizationBillingPlans = ({ role }) =>
  canAccessOrganizationBillingPortal(role);

const OFFICIAL_PLAN_RANK = Object.freeze({
  STARTER: 0,
  GROWTH: 1,
  BUSINESS: 2,
  ENTERPRISE: 3
});
const OFFICIAL_PLAN_CODES = new Set(
  OFFICIAL_SAAS_PLANS.map((plan) => plan.code)
);

export const getOfficialPlanChangeAction = (targetPlanCode, currentPlanCode) => {
  if (!currentPlanCode) return 'Subscribe';
  if (targetPlanCode === currentPlanCode) return 'Current Plan';
  return OFFICIAL_PLAN_RANK[targetPlanCode] > OFFICIAL_PLAN_RANK[currentPlanCode]
    ? 'Upgrade'
    : 'Downgrade';
};

const isApprovedActivePlan = (plan) =>
  Boolean(
    plan?.isActive &&
    plan.pricingStatus === 'APPROVED' &&
    plan.limitsStatus === 'APPROVED'
  );

export const getApprovedSubscriptionBillingCycles = (plans) => [
  { value: 'MONTHLY', label: 'Monthly' },
  ...((Array.isArray(plans) ? plans : []).some(
    (plan) =>
      !OFFICIAL_PLAN_CODES.has(plan?.code) &&
      isApprovedActivePlan(plan) &&
      plan.currency === 'INR' &&
      Number(plan.yearlyPrice) > 0
  )
    ? [{ value: 'YEARLY', label: 'Annual' }]
    : [])
];

export const canCheckoutOfficialPlan = (
  officialPlan,
  backendPlan,
  billingCycle
) => {
  if (
    !officialPlan ||
    officialPlan?.code === 'ENTERPRISE' ||
    !backendPlan ||
    backendPlan.code !== officialPlan?.code
  ) {
    return false;
  }

  if (backendPlan.isBuiltIn === true) {
    return (
      billingCycle === 'MONTHLY' &&
      backendPlan.currency === 'INR' &&
      Number(backendPlan.monthlyPrice) === officialPlan.monthlyPrice
    );
  }

  if (!isApprovedActivePlan(backendPlan)) return false;

  const price =
    billingCycle === 'YEARLY'
      ? Number(backendPlan.yearlyPrice)
      : billingCycle === 'MONTHLY'
        ? Number(backendPlan.monthlyPrice)
        : NaN;
  if (!Number.isFinite(price) || price <= 0) return false;

  return billingCycle !== 'MONTHLY' || price === officialPlan.monthlyPrice;
};

export const canCheckoutPublishedPlan = (plan, backendPlan, billingCycle) => {
  if (!plan || !backendPlan || backendPlan.code !== plan.code) return false;

  const officialPlan = OFFICIAL_SAAS_PLANS.find(
    (candidate) => candidate.code === plan.code
  );
  if (officialPlan) {
    return canCheckoutOfficialPlan(officialPlan, backendPlan, billingCycle);
  }

  if (!isApprovedActivePlan(backendPlan) || backendPlan.currency !== 'INR') {
    return false;
  }

  const price =
    billingCycle === 'YEARLY'
      ? Number(backendPlan.yearlyPrice)
      : billingCycle === 'MONTHLY'
        ? Number(backendPlan.monthlyPrice)
        : NaN;
  return Number.isFinite(price) && price > 0;
};

export const getSubscriptionCatalogPlans = (plans) => {
  const backendPlans = Array.isArray(plans) ? plans : [];
  const officialPlans = OFFICIAL_SAAS_PLANS.map((plan) => ({
    plan,
    backendPlan: backendPlans.find((candidate) => candidate?.code === plan.code) || null,
    isOfficial: true
  }));
  const publishedCustomPlans = backendPlans
    .filter((plan) =>
      plan &&
      !OFFICIAL_PLAN_CODES.has(plan.code) &&
      isApprovedActivePlan(plan) &&
      plan.currency === 'INR'
    )
    .map((backendPlan) => ({
      plan: {
        code: backendPlan.code,
        name: backendPlan.name,
        description: backendPlan.description,
        features: Array.isArray(backendPlan.features) ? backendPlan.features : []
      },
      backendPlan,
      isOfficial: false
    }));

  return [...officialPlans, ...publishedCustomPlans];
};

export const getOfficialMonthlyPriceLabel = (plan) => {
  const price = plan?.monthlyPrice;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    return null;
  }
  return `₹${price.toLocaleString('en-IN')}`;
};
