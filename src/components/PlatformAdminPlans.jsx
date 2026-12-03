import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  CircleDollarSign,
  CreditCard,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  approvePlatformSubscriptionPlan,
  createPlatformSubscriptionPlan,
  getPlatformSubscriptionPlan,
  getPlatformSubscriptionPlans,
  setPlatformSubscriptionPlanStatus,
  updatePlatformSubscriptionPlan,
} from "../services/platform-admin-plans";

const EMPTY_FORM = {
  name: "",
  code: "",
  description: "",
  monthlyPrice: "",
  yearlyPrice: "",
  currency: "INR",
  features: "",
  maxUsers: "",
  maxCustomers: "",
  maxInvoicesPerMonth: "",
};

const formFromPlan = (plan) => {
  if (!plan) return EMPTY_FORM;
  return {
    name: plan.name || "",
    code: plan.code || "",
    description: plan.description || "",
    monthlyPrice: String(plan.proposedMonthlyPrice ?? plan.monthlyPrice ?? ""),
    yearlyPrice: String(plan.proposedYearlyPrice ?? plan.yearlyPrice ?? ""),
    currency: plan.currency || "INR",
    features: (plan.features || []).join("\n"),
    maxUsers: String(plan.proposedMaxUsers ?? plan.maxUsers ?? ""),
    maxCustomers: String(plan.proposedMaxCustomers ?? plan.maxCustomers ?? ""),
    maxInvoicesPerMonth: String(
      plan.proposedMaxInvoicesPerMonth ?? plan.maxInvoicesPerMonth ?? "",
    ),
  };
};

const canManagePlans = (admin) =>
  String(admin?.role || "").trim().toUpperCase() === "PLATFORM_ADMIN" ||
  (Array.isArray(admin?.permissions) &&
    admin.permissions.includes("plans.manage"));

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

const formatPrice = (value, currency) => {
  if (value === null || value === undefined || value === "") return "Not configured";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "Not configured";
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
};

const fieldClass = (darkMode) =>
  `min-h-11 w-full rounded-xl border px-3 text-sm outline-none transition focus:border-red-500 ${
    darkMode
      ? "border-white/10 bg-[#0B1729] text-slate-100"
      : "border-slate-300 bg-white text-slate-900"
  }`;

const cardClass = (darkMode) =>
  darkMode
    ? "border-white/10 bg-[#102139]"
    : "border-slate-200 bg-white shadow-sm";

const mutedClass = (darkMode) =>
  darkMode ? "text-slate-400" : "text-slate-500";

const limitValue = (value, status) => {
  if (status !== "APPROVED") return "Pending approval";
  return value == null ? "Not set" : new Intl.NumberFormat("en-IN").format(value);
};

const usageSummary = (plan) =>
  plan.isOfficial
    ? "Code-managed"
    : plan.limitsStatus !== "APPROVED"
      ? "Pending approval"
      : `Users ${plan.maxUsers ?? "—"} · Customers ${plan.maxCustomers ?? "—"} · Invoices ${plan.maxInvoicesPerMonth ?? "—"}`;

function StatusBadge({ active, official = false }) {
  const text = official ? "Official · Active" : active ? "Active" : "Inactive";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
        official
          ? "bg-blue-500/10 text-blue-400"
          : active
            ? "bg-emerald-500/10 text-emerald-500"
            : "bg-red-500/10 text-red-400"
      }`}
      title={official ? "Availability is managed by the official code catalog" : undefined}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          official ? "bg-blue-400" : active ? "bg-emerald-500" : "bg-red-400"
        }`}
      />
      {text}
      {official && <span className="sr-only">; code-managed plan</span>}
    </span>
  );
}

function PlanForm({ darkMode, initialPlan, onCancel, onSave, saving }) {
  const [form, setForm] = useState(() => formFromPlan(initialPlan));
  const [error, setError] = useState("");

  const change = (field) => (event) =>
    setForm((current) => ({ ...current, [field]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    const features = form.features
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean);
    const usageLimits = {
      maxUsers: form.maxUsers === "" ? null : Number(form.maxUsers),
      maxCustomers: form.maxCustomers === "" ? null : Number(form.maxCustomers),
      maxInvoicesPerMonth:
        form.maxInvoicesPerMonth === "" ? null : Number(form.maxInvoicesPerMonth),
    };
    const payload = {
      name: form.name,
      description: form.description || null,
      currency: form.currency.toUpperCase(),
    };
    if (!initialPlan) {
      Object.assign(payload, {
        code: form.code.trim().toUpperCase(),
        monthlyPrice: form.monthlyPrice === "" ? null : form.monthlyPrice,
        yearlyPrice: form.yearlyPrice === "" ? null : form.yearlyPrice,
        features,
        usageLimits,
      });
    } else {
      const original = formFromPlan(initialPlan);
      if (form.monthlyPrice !== original.monthlyPrice) {
        payload.monthlyPrice = form.monthlyPrice === "" ? null : form.monthlyPrice;
      }
      if (form.yearlyPrice !== original.yearlyPrice) {
        payload.yearlyPrice = form.yearlyPrice === "" ? null : form.yearlyPrice;
      }
      if (form.features !== original.features) payload.features = features;
      const changedLimits = {};
      for (const field of ["maxUsers", "maxCustomers", "maxInvoicesPerMonth"]) {
        if (form[field] !== original[field]) {
          changedLimits[field] = form[field] === "" ? null : Number(form[field]);
        }
      }
      if (Object.keys(changedLimits).length) payload.usageLimits = changedLimits;
    }
    try {
      await onSave(payload);
    } catch (requestError) {
      setError(requestError.message || "Unable to save the plan.");
    }
  };

  const labelClass = `mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`;
  return (
    <form
      onSubmit={submit}
      className={`rounded-2xl border p-5 sm:p-6 ${cardClass(darkMode)}`}
      aria-label={initialPlan ? "Edit subscription plan" : "Create subscription plan"}
    >
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">
            {initialPlan ? "Plan configuration" : "New plan"}
          </p>
          <h2 className="mt-1 text-2xl font-black">
            {initialPlan ? `Edit ${initialPlan.name}` : "Create subscription plan"}
          </h2>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className={`min-h-10 rounded-lg border px-3 text-sm font-semibold ${mutedClass(darkMode)}`}
        >
          Cancel
        </button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label>
          <span className={labelClass}>Plan name</span>
          <input
            className={fieldClass(darkMode)}
            value={form.name}
            onChange={change("name")}
            maxLength={100}
            required
          />
        </label>
        {!initialPlan && (
          <label>
            <span className={labelClass}>Plan code</span>
            <input
              className={fieldClass(darkMode)}
              value={form.code}
              onChange={change("code")}
              maxLength={40}
              pattern="[A-Za-z][A-Za-z0-9_]{1,39}"
              required
            />
          </label>
        )}
        <label className="sm:col-span-2">
          <span className={labelClass}>Description</span>
          <textarea
            className={`${fieldClass(darkMode)} min-h-20 py-3`}
            value={form.description}
            onChange={change("description")}
            maxLength={2000}
          />
        </label>
        <label>
          <span className={labelClass}>Currency</span>
          <input
            className={fieldClass(darkMode)}
            value={form.currency}
            onChange={change("currency")}
            maxLength={3}
            minLength={3}
            pattern="[A-Za-z]{3}"
            required
          />
          <span className={`mt-1 block text-xs ${mutedClass(darkMode)}`}>
            Subscription checkout currently accepts INR only.
          </span>
        </label>
        <label>
          <span className={labelClass}>Monthly price</span>
          <input
            className={fieldClass(darkMode)}
            type="number"
            min="0"
            step="0.01"
            value={form.monthlyPrice}
            onChange={change("monthlyPrice")}
          />
        </label>
        <label>
          <span className={labelClass}>Annual price</span>
          <input
            className={fieldClass(darkMode)}
            type="number"
            min="0"
            step="0.01"
            value={form.yearlyPrice}
            onChange={change("yearlyPrice")}
          />
        </label>
        <label className="sm:col-span-2">
          <span className={labelClass}>Included features (one per line)</span>
          <textarea
            className={`${fieldClass(darkMode)} min-h-28 py-3`}
            value={form.features}
            onChange={change("features")}
            maxLength={6000}
          />
        </label>
        <div className="sm:col-span-2">
          <h3 className="mb-2 text-sm font-bold">Usage limits</h3>
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              ["maxUsers", "Business users"],
              ["maxCustomers", "Customers"],
              ["maxInvoicesPerMonth", "Invoices per month"],
            ].map(([field, label]) => (
              <label key={field}>
                <span className={labelClass}>{label}</span>
                <input
                  className={fieldClass(darkMode)}
                  type="number"
                  min="0"
                  step="1"
                  value={form[field]}
                  onChange={change(field)}
                  placeholder="Not set"
                />
              </label>
            ))}
          </div>
        </div>
      </div>
      {initialPlan && (
        <p className={`mt-4 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-sm ${mutedClass(darkMode)}`}>
          Price and usage-limit changes are proposals. Existing subscriptions retain their recorded amounts; approve proposals separately before they affect future checkouts.
        </p>
      )}
      {!initialPlan && (
        <p className={`mt-4 rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-sm ${mutedClass(darkMode)}`}>
          New plans start inactive. Prices and usage limits require approval before the plan can be activated.
        </p>
      )}
      {error && (
        <p className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400" role="alert">
          {error}
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${mutedClass(darkMode)}`}
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white disabled:opacity-50"
        >
          {saving && <RefreshCw size={15} className="animate-spin" aria-hidden="true" />}
          {saving ? "Saving…" : "Save plan"}
        </button>
      </div>
    </form>
  );
}

function ConfirmationDialog({ action, darkMode, busy, onCancel, onConfirm }) {
  if (!action) return null;
  const content = {
    activate: {
      title: "Activate this plan?",
      body: "The plan will be available for eligible future subscriptions. Existing subscriptions will not be changed.",
      confirm: "Activate plan",
    },
    deactivate: {
      title: "Deactivate this plan?",
      body: "New subscriptions will be prevented. Existing subscriptions, billing history, and renewal snapshots will remain unchanged.",
      confirm: "Deactivate plan",
    },
    approve: {
      title: "Approve pending configuration?",
      body: "Approved pricing and limits become the plan configuration for future purchases. Existing subscription amounts and payment records are preserved.",
      confirm: "Approve configuration",
    },
  }[action];
  return (
    <div
      className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/70 p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-confirm-title"
        className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl ${cardClass(darkMode)}`}
      >
        <h2 id="plan-confirm-title" className="text-xl font-black">{content.title}</h2>
        <p className={`mt-3 text-sm leading-6 ${mutedClass(darkMode)}`}>{content.body}</p>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={`min-h-10 rounded-xl border px-4 text-sm font-semibold ${mutedClass(darkMode)}`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="min-h-10 rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? "Working…" : content.confirm}
          </button>
        </div>
      </section>
    </div>
  );
}

function PlanDetails({ plan, darkMode, canManage, onBack, onEdit, onAction }) {
  const card = `rounded-2xl border p-5 sm:p-6 ${cardClass(darkMode)}`;
  const usage = [
    ["Business users", plan.maxUsers],
    ["Customers", plan.maxCustomers],
    ["Invoices per month", plan.maxInvoicesPerMonth],
  ];
  const pendingPricing = plan.pricingProposalStatus === "PENDING_APPROVAL";
  const pendingLimits = plan.limitsProposalStatus === "PENDING_APPROVAL";
  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-red-400 hover:bg-red-500/10"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to plans
      </button>
      <section className={card}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-red-500/10 text-red-400">
              <CreditCard size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">
                Subscription plan
              </p>
              <h2 className="mt-1 break-words text-2xl font-black">{plan.name}</h2>
              <p className={`mt-1 text-sm ${mutedClass(darkMode)}`}>
                Code <span className="font-mono">{plan.code}</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge active={plan.isActive} official={plan.isOfficial} />
            {canManage && !plan.isOfficial && (
              <>
                <button
                  type="button"
                  onClick={onEdit}
                  className={`min-h-10 rounded-xl border px-3 text-xs font-bold ${mutedClass(darkMode)}`}
                >
                  Edit plan
                </button>
                <button
                  type="button"
                  onClick={() => onAction(plan.isActive ? "deactivate" : "activate")}
                  className={`min-h-10 rounded-xl border px-3 text-xs font-bold ${
                    plan.isActive
                      ? "border-red-500/30 text-red-400 hover:bg-red-500/10"
                      : "border-emerald-500/30 text-emerald-500 hover:bg-emerald-500/10"
                  }`}
                >
                  {plan.isActive ? "Deactivate" : "Activate"}
                </button>
              </>
            )}
          </div>
        </div>
        <p className={`mt-5 max-w-4xl text-sm leading-6 ${mutedClass(darkMode)}`}>
          {plan.description || "No description provided."}
        </p>
        {plan.isOfficial && (
          <p className={`mt-4 rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-sm ${mutedClass(darkMode)}`}>
            Official plan details are fixed in the application catalog to preserve current checkout behavior. Enterprise uses custom pricing and is not a self-service checkout plan.
          </p>
        )}
        {pendingPricing || pendingLimits ? (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-bold text-amber-500">Configuration awaiting approval</p>
              <p className={`mt-1 text-xs ${mutedClass(darkMode)}`}>
                {pendingPricing ? "Pricing" : ""}
                {pendingPricing && pendingLimits ? " and " : ""}
                {pendingLimits ? "usage limits" : ""} will not take effect until approved.
              </p>
            </div>
            {canManage && !plan.isOfficial && (
              <button
                type="button"
                onClick={() => onAction("approve")}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-amber-500 px-3 text-xs font-bold text-slate-950"
              >
                <ShieldCheck size={15} aria-hidden="true" /> Approve pending
              </button>
            )}
          </div>
        ) : null}
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Monthly price", formatPrice(plan.monthlyPrice, plan.currency)],
          ["Annual price", formatPrice(plan.yearlyPrice, plan.currency)],
          ["Subscribed organisations", new Intl.NumberFormat("en-IN").format(plan.activeOrganisationCount || 0)],
          ["Availability", plan.isPurchasable ? "Available for checkout" : plan.isOfficial && plan.code === "ENTERPRISE" ? "Contact sales" : plan.isActive ? "Not purchasable" : "Inactive"],
        ].map(([label, value]) => (
          <div key={label} className={`rounded-2xl border p-4 ${cardClass(darkMode)}`}>
            <p className={`text-xs font-semibold ${mutedClass(darkMode)}`}>{label}</p>
            <p className="mt-2 break-words text-lg font-black">{value}</p>
          </div>
        ))}
      </section>

      {pendingPricing && !plan.isOfficial && (
        <section className={card}>
          <h3 className="text-base font-black">Pending pricing proposal</h3>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <dt className={`text-xs ${mutedClass(darkMode)}`}>Proposed monthly</dt>
              <dd className="mt-1 font-bold">
                {formatPrice(plan.proposedMonthlyPrice, plan.currency)}
              </dd>
            </div>
            <div>
              <dt className={`text-xs ${mutedClass(darkMode)}`}>Proposed annual</dt>
              <dd className="mt-1 font-bold">
                {formatPrice(plan.proposedYearlyPrice, plan.currency)}
              </dd>
            </div>
          </dl>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className={card}>
          <h3 className="text-base font-black">Included features</h3>
          {plan.features?.length ? (
            <ul className="mt-4 flex flex-wrap gap-2">
              {plan.features.map((feature) => (
                <li
                  key={feature}
                  className="inline-flex items-center gap-1.5 rounded-full bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-400"
                >
                  <Check size={13} aria-hidden="true" /> {feature}
                </li>
              ))}
            </ul>
          ) : (
            <p className={`mt-3 text-sm ${mutedClass(darkMode)}`}>No included features configured.</p>
          )}
        </section>
        <section className={card}>
          <h3 className="text-base font-black">Usage limits</h3>
          <dl className="mt-4 space-y-3">
            {usage.map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-4">
                <dt className={`text-sm ${mutedClass(darkMode)}`}>{label}</dt>
                <dd className="text-sm font-bold">
                  {limitValue(value, plan.limitsStatus)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <section className={card}>
        <h3 className="text-base font-black">Plan records</h3>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Billing currency", plan.currency],
            ["Pricing approval", plan.isOfficial ? "Code-managed" : plan.pricingStatus || "Pending"],
            ["Usage limits approval", plan.isOfficial ? "Code-managed" : plan.limitsStatus || "Pending"],
            ["Created", formatDate(plan.createdAt)],
            ["Last updated", formatDate(plan.updatedAt)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className={`text-xs ${mutedClass(darkMode)}`}>{label}</dt>
              <dd className="mt-1 break-words text-sm font-semibold">{value || "—"}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

export default function PlatformAdminPlans({ darkMode, admin }) {
  const canManage = canManagePlans(admin);
  const [plans, setPlans] = useState([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [billingCycle, setBillingCycle] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [formMode, setFormMode] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingAction, setPendingAction] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const planRequestId = useRef(0);

  const loadPlans = useCallback(async (showLoading = false) => {
    const requestId = ++planRequestId.current;
    if (showLoading) setLoading(true);
    try {
      const response = await getPlatformSubscriptionPlans({
        search,
        status,
        billingCycle,
      });
      if (requestId !== planRequestId.current) return;
      setPlans(response.plans || []);
      setListError("");
    } catch (error) {
      if (requestId !== planRequestId.current) return;
      setListError(error.message || "Unable to load subscription plans.");
    } finally {
      if (requestId === planRequestId.current) setLoading(false);
    }
  }, [search, status, billingCycle]);

  const loadPlan = useCallback(async (planId) => {
    setSelectedId(planId);
    setFormMode("");
    setDetailLoading(true);
    setDetailError("");
    try {
      const response = await getPlatformSubscriptionPlan(planId);
      setSelectedPlan(response.plan || null);
    } catch (error) {
      setSelectedPlan(null);
      setDetailError(error.message || "Unable to load plan details.");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    const requestId = ++planRequestId.current;
    getPlatformSubscriptionPlans({ search, status, billingCycle })
      .then((response) => {
        if (requestId !== planRequestId.current) return;
        setPlans(response.plans || []);
        setListError("");
      })
      .catch((error) => {
        if (requestId !== planRequestId.current) return;
        setListError(error.message || "Unable to load subscription plans.");
      })
      .finally(() => {
        if (requestId === planRequestId.current) setLoading(false);
      });
    return () => {
      planRequestId.current += 1;
    };
  }, [search, status, billingCycle]);

  const returnToList = () => {
    setSelectedId("");
    setSelectedPlan(null);
    setDetailError("");
    setFormMode("");
  };

  const savePlan = async (payload) => {
    setSaving(true);
    try {
      const response = formMode === "create"
        ? await createPlatformSubscriptionPlan(payload)
        : await updatePlatformSubscriptionPlan(selectedId, payload);
      setNotice(response.message || "Plan saved.");
      await loadPlans();
      if (response.plan?.id) await loadPlan(response.plan.id);
      else if (selectedId) await loadPlan(selectedId);
    } finally {
      setSaving(false);
    }
  };

  const confirmAction = async () => {
    if (!selectedPlan || !pendingAction) return;
    setActionBusy(true);
    try {
      let response;
      if (pendingAction === "approve") {
        response = await approvePlatformSubscriptionPlan(selectedPlan.id, {
          pricing: selectedPlan.pricingProposalStatus === "PENDING_APPROVAL",
          limits: selectedPlan.limitsProposalStatus === "PENDING_APPROVAL",
        });
      } else {
        response = await setPlatformSubscriptionPlanStatus(
          selectedPlan.id,
          pendingAction === "activate",
        );
      }
      setNotice(response.message || "Plan updated.");
      setPendingAction("");
      await loadPlans();
      await loadPlan(selectedPlan.id);
    } catch (error) {
      setNotice("");
      setDetailError(error.message || "Unable to update the plan.");
      setPendingAction("");
    } finally {
      setActionBusy(false);
    }
  };

  if (selectedId && detailLoading) {
    return (
      <section className={`rounded-2xl border p-5 sm:p-6 ${cardClass(darkMode)}`} aria-label="Loading plan details">
        <div className="h-6 w-48 animate-pulse rounded bg-slate-500/20" />
        <div className="mt-5 h-28 animate-pulse rounded-xl bg-slate-500/10" />
        <p className={`mt-4 text-sm ${mutedClass(darkMode)}`} role="status">
          Loading plan details…
        </p>
      </section>
    );
  }

  if (formMode) {
    return (
      <PlanForm
        key={`${formMode}-${selectedPlan?.id || "new"}`}
        darkMode={darkMode}
        initialPlan={formMode === "edit" ? selectedPlan : null}
        onCancel={() => setFormMode("")}
        onSave={savePlan}
        saving={saving}
      />
    );
  }

  if (selectedId && detailError && !selectedPlan) {
    return (
      <section className={`rounded-2xl border p-5 sm:p-6 ${cardClass(darkMode)}`}>
        <button
          type="button"
          onClick={returnToList}
          className="mb-5 inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-red-400"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to plans
        </button>
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
          {detailError}
        </p>
      </section>
    );
  }

  if (selectedPlan) {
    return (
      <>
        {notice && (
          <p className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-500" role="status">
            {notice}
          </p>
        )}
        {detailError && (
          <p className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400" role="alert">
            {detailError}
          </p>
        )}
        <PlanDetails
          plan={selectedPlan}
          darkMode={darkMode}
          canManage={canManage}
          onBack={returnToList}
          onEdit={() => setFormMode("edit")}
          onAction={setPendingAction}
        />
        <ConfirmationDialog
          action={pendingAction}
          darkMode={darkMode}
          busy={actionBusy}
          onCancel={() => setPendingAction("")}
          onConfirm={confirmAction}
        />
      </>
    );
  }

  return (
    <section
      className={`rounded-2xl border ${cardClass(darkMode)} overflow-hidden`}
      aria-label="Subscription Plans Management"
    >
      <div className="border-b border-white/10 p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#E50914]">
              Platform module
            </p>
            <h2 className="mt-1 text-2xl font-black">Subscription Plans</h2>
            <p className={`mt-2 max-w-2xl text-sm leading-6 ${mutedClass(darkMode)}`}>
              Review official pricing and manage custom plan proposals without changing existing subscriptions.
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setSelectedPlan(null);
                setSelectedId("");
                setFormMode("create");
              }}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white"
            >
              <Plus size={16} aria-hidden="true" /> Create plan
            </button>
          )}
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(18rem,1fr)_12rem_12rem_auto]">
          <label className="relative">
            <span className="sr-only">Search plans</span>
            <Search
              size={16}
              className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${mutedClass(darkMode)}`}
              aria-hidden="true"
            />
            <input
              className={`${fieldClass(darkMode)} pl-9`}
              placeholder="Search name, code, or feature"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              maxLength={120}
            />
          </label>
          <label>
            <span className="sr-only">Filter by status</span>
            <select className={fieldClass(darkMode)} value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </label>
          <label>
            <span className="sr-only">Filter by billing cycle</span>
            <select className={fieldClass(darkMode)} value={billingCycle} onChange={(event) => setBillingCycle(event.target.value)}>
              <option value="ALL">All billing cycles</option>
              <option value="MONTHLY">Monthly</option>
              <option value="YEARLY">Annual</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => loadPlans(true)}
            disabled={loading}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold disabled:opacity-50 ${mutedClass(darkMode)}`}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {notice && (
        <p className="mx-5 mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-500 sm:mx-6" role="status">
          {notice}
        </p>
      )}
      {listError && (
        <div className="p-5 sm:p-6">
          <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
            {listError}
          </p>
          <button type="button" onClick={() => loadPlans(true)} className="mt-3 text-sm font-bold text-red-400">
            Retry
          </button>
        </div>
      )}
      {loading && !listError ? (
        <div className="space-y-3 p-5 sm:p-6" aria-label="Loading subscription plans">
          {[1, 2, 3].map((item) => (
            <div key={item} className="h-16 animate-pulse rounded-xl bg-slate-500/10" />
          ))}
          <p className={`text-sm ${mutedClass(darkMode)}`} role="status">Loading subscription plans…</p>
        </div>
      ) : !listError && plans.length === 0 ? (
        <div className="flex min-h-56 flex-col items-center justify-center px-5 text-center" role="status">
          <CircleDollarSign className="mb-3 text-red-400" size={24} aria-hidden="true" />
          <h3 className="font-bold">No subscription plans found</h3>
          <p className={`mt-1 max-w-md text-sm ${mutedClass(darkMode)}`}>
            No plans match these filters. Clear the search or create a custom plan proposal.
          </p>
        </div>
      ) : !listError ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1280px] text-left text-sm">
            <thead className={`border-b border-white/10 text-xs uppercase tracking-wide ${mutedClass(darkMode)}`}>
              <tr>
                <th scope="col" className="px-5 py-3 font-semibold">Plan</th>
                <th scope="col" className="px-4 py-3 font-semibold">Price</th>
                <th scope="col" className="px-4 py-3 font-semibold">Billing</th>
                <th scope="col" className="px-4 py-3 font-semibold">Included features</th>
                <th scope="col" className="px-4 py-3 font-semibold">Usage limits</th>
                <th scope="col" className="px-4 py-3 font-semibold">Organisations</th>
                <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                <th scope="col" className="px-4 py-3 font-semibold">Created / updated</th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">Details</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((plan) => (
                <tr key={plan.id} className="border-b border-white/5 last:border-0">
                  <td className="px-5 py-4">
                    <p className="font-bold">{plan.name}</p>
                    <p className={`mt-1 font-mono text-xs ${mutedClass(darkMode)}`}>{plan.code}</p>
                    <p className={`mt-1 max-w-xs text-xs leading-5 ${mutedClass(darkMode)}`}>
                      {plan.description || "No description"}
                    </p>
                    {plan.isOfficial && (
                      <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-blue-400">
                        Official · code managed
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-semibold">{formatPrice(plan.monthlyPrice, plan.currency)} / month</p>
                    {plan.yearlyPrice != null && (
                      <p className={`mt-1 text-xs ${mutedClass(darkMode)}`}>
                        {formatPrice(plan.yearlyPrice, plan.currency)} / year
                      </p>
                    )}
                    {!plan.isOfficial && plan.pricingProposalStatus === "PENDING_APPROVAL" && (
                      <p className="mt-1 text-xs text-amber-500">Pricing proposal pending</p>
                    )}
                    {plan.isOfficial && plan.code === "ENTERPRISE" && (
                      <p className="mt-1 text-xs text-blue-400">Custom pricing · Contact sales</p>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    {plan.yearlyPrice != null ? "Monthly + annual" : plan.monthlyPrice != null ? "Monthly" : "Custom"}
                  </td>
                  <td className="px-4 py-4">
                    {plan.features?.length ? (
                      <ul className={`space-y-1 text-xs ${mutedClass(darkMode)}`}>
                        {plan.features.slice(0, 2).map((feature) => (
                          <li key={feature} className="max-w-[13rem] truncate">{feature}</li>
                        ))}
                        {plan.features.length > 2 && (
                          <li className="font-semibold text-red-400">
                            +{plan.features.length - 2} more
                          </li>
                        )}
                      </ul>
                    ) : (
                      <span className={`text-xs ${mutedClass(darkMode)}`}>None configured</span>
                    )}
                  </td>
                  <td className={`max-w-[16rem] px-4 py-4 text-xs leading-5 ${mutedClass(darkMode)}`}>
                    {usageSummary(plan)}
                  </td>
                  <td className="px-4 py-4 font-semibold">
                    {new Intl.NumberFormat("en-IN").format(plan.activeOrganisationCount || 0)}
                  </td>
                  <td className="px-4 py-4">
                    <StatusBadge active={plan.isActive} official={plan.isOfficial} />
                  </td>
                  <td className={`px-4 py-4 text-xs ${mutedClass(darkMode)}`}>
                    <p>Created {formatDate(plan.createdAt)}</p>
                    <p className="mt-1">Updated {formatDate(plan.updatedAt)}</p>
                  </td>
                  <td className="px-5 py-4 text-right">
                    <button
                      type="button"
                      onClick={() => loadPlan(plan.id)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-red-400 hover:bg-red-500/10"
                    >
                      View <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <ConfirmationDialog
        action={pendingAction}
        darkMode={darkMode}
        busy={actionBusy}
        onCancel={() => setPendingAction("")}
        onConfirm={confirmAction}
      />
    </section>
  );
}
