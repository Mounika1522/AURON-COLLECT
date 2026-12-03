import React, { useEffect, useState } from "react";
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  CreditCard,
  RefreshCw,
  Receipt,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  getBusinessCollection,
  getBusinessCollections,
  getPlatformFinanceFilterOptions,
  getPlatformPayment,
  getPlatformPaymentReconciliation,
  getPlatformPaymentSummary,
  getPlatformPayments,
  getPlatformRevenueAnalytics,
} from "../services/platform-admin-finance";

const PAGE_SIZE = 25;
const EMPTY_FILTERS = {
  search: "",
  organisationId: "",
  planId: "",
  status: "",
  gateway: "",
  currency: "",
  dateFrom: "",
  dateTo: "",
  sortBy: "createdAt",
  sortDirection: "desc",
};

const themeClass = (darkMode) =>
  darkMode
    ? "border-white/10 bg-[#102139] text-slate-100"
    : "border-slate-200 bg-white text-slate-900 shadow-sm";

const mutedClass = (darkMode) =>
  darkMode ? "text-slate-400" : "text-slate-500";

const inputClass = (darkMode) =>
  `min-h-10 w-full rounded-xl border px-3 text-sm outline-none focus:border-red-500 ${
    darkMode
      ? "border-white/10 bg-[#0B1729] text-slate-100"
      : "border-slate-300 bg-white text-slate-900"
  }`;

const formatCurrency = (amount, currency) => {
  const value = Number(amount);
  if (!Number.isFinite(value)) return "—";
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
};

const formatDate = (value, includeTime = false) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    ...(includeTime ? { timeStyle: "short" } : {}),
  }).format(date);
};

const titleCase = (value) =>
  String(value || "Unknown")
    .toLowerCase()
    .split(/[_\s]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const amountByCurrency = (rows = []) =>
  rows.length
    ? rows.map((row) => `${formatCurrency(row.amount, row.currency)} ${row.currency}`).join(" · ")
    : "—";

function SummaryCard({ label, value, icon: Icon, darkMode }) {
  return (
    <article className={`rounded-2xl border p-4 ${themeClass(darkMode)}`}>
      <div className="flex items-start justify-between gap-3">
        <p className={`text-xs font-semibold ${mutedClass(darkMode)}`}>{label}</p>
        <span className="rounded-lg bg-red-500/10 p-2 text-red-400">
          <Icon size={16} aria-hidden="true" />
        </span>
      </div>
      <p className="mt-3 break-words text-lg font-black">{value}</p>
    </article>
  );
}

function Pagination({ pagination, onPageChange, darkMode, label }) {
  if (!pagination) return null;
  const page = pagination.page || 1;
  const totalPages = Math.max(1, pagination.totalPages || 0);
  return (
    <nav
      aria-label={label}
      className={`flex flex-col gap-3 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
        darkMode ? "border-white/10" : "border-slate-200"
      }`}
    >
      <p className={`text-xs ${mutedClass(darkMode)}`}>
        {pagination.total === 0
          ? "0 records"
          : `Page ${page} of ${totalPages} · ${pagination.total} records`}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-400/30 px-3 text-xs font-semibold disabled:opacity-40"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft size={14} aria-hidden="true" /> Previous
        </button>
        <button
          type="button"
          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-400/30 px-3 text-xs font-semibold disabled:opacity-40"
          disabled={pagination.totalPages === 0 || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}

function TrendBars({ rows, darkMode, label }) {
  const grouped = new Map();
  for (const row of rows || []) {
    const list = grouped.get(row.currency) || [];
    list.push(row);
    grouped.set(row.currency, list);
  }
  if (!grouped.size) {
    return (
      <p className={`rounded-xl border border-dashed p-6 text-center text-sm ${mutedClass(darkMode)}`} role="status">
        No captured records in this date range.
      </p>
    );
  }
  return (
    <div className="space-y-5">
      {[...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, values]) => {
        const visible = values.slice(-30);
        const maximum = Math.max(...visible.map((row) => Number(row.amount)), 0);
        return (
          <section key={currency} aria-label={`${label} in ${currency}`}>
            <h4 className="mb-3 text-sm font-bold">{label} · {currency}</h4>
            <div className="space-y-2">
              {visible.map((row) => {
                const width = maximum > 0 ? Math.max(2, (Number(row.amount) / maximum) * 100) : 0;
                return (
                  <div key={`${row.period}-${currency}`} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3 text-xs">
                    <span className={mutedClass(darkMode)}>{formatDate(row.period)}</span>
                    <div className={`h-3 overflow-hidden rounded-full ${darkMode ? "bg-white/10" : "bg-slate-100"}`}>
                      <div className="h-full rounded-full bg-[#E50914]" style={{ width: `${width}%` }} />
                    </div>
                    <span className="min-w-24 text-right font-semibold">{formatCurrency(row.amount, currency)}</span>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function DetailDialog({ detail, kind, loading, error, onClose, darkMode }) {
  if (!detail && !loading && !error) return null;
  const payment = detail?.payment;
  const collection = detail?.collection;
  const record = payment || collection;
  const lines = record
    ? [
        ["Reference", record.id],
        ["Organisation", record.organisation?.name],
        ["Organisation ID", record.organisation?.id],
        ["Status", titleCase(record.status)],
        ["Amount", formatCurrency(record.amount, record.currency)],
        ["Currency", record.currency],
        ["Payment method", record.paymentMethod || "—"],
        ["Created", formatDate(record.createdAt, true)],
        ["Paid / received", formatDate(payment?.paidAt || collection?.receiptDate, true)],
        ...(payment
          ? [
              ["Gateway", payment.gateway],
              ["Gateway order reference", payment.gatewayOrderReference || "—"],
              ["Gateway transaction reference", payment.gatewayTransactionReference || "—"],
              ["Subscription", payment.subscription?.id || "—"],
              ["Plan", payment.plan?.name || "—"],
              ["Invoice", payment.invoiceNumber || "—"],
            ]
          : [
              ["Receipt number", collection.receiptNumber],
              ["Customer reference", collection.customerReference || "—"],
              ["Invoice references", collection.invoiceReferences?.join(", ") || "—"],
              ["Allocation status", titleCase(collection.allocationStatus)],
              ["Allocated amount", formatCurrency(collection.allocatedAmount, collection.currency)],
              ["Reversed allocation amount", formatCurrency(collection.reversedAllocationAmount, collection.currency)],
              ["Transaction reference", collection.transactionReference || "—"],
            ]),
      ]
    : [];
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/70 p-0 sm:items-center sm:p-5">
      <section
        aria-label="Financial record details"
        aria-modal="true"
        className={`max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl border p-5 shadow-2xl sm:rounded-2xl sm:p-6 ${themeClass(darkMode)}`}
        role="dialog"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">
              {payment || kind === "payment" ? "Platform subscription payment" : "Business customer receipt"}
            </p>
            <h2 className="mt-1 break-all text-xl font-black">
              {record?.id || (loading ? "Loading details" : "Details unavailable")}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close details" className="rounded-lg p-2 hover:bg-white/10">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {loading ? (
          <div className="mt-5 space-y-3" role="status" aria-label="Loading financial details">
            {[1, 2, 3].map((item) => <div key={item} className="h-10 animate-pulse rounded-lg bg-slate-500/15" />)}
            <p className="sr-only">Loading details…</p>
          </div>
        ) : error ? (
          <p className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
            {error}
          </p>
        ) : (
          <>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {lines.map(([label, value]) => (
                <div key={label}>
                  <dt className={`text-xs ${mutedClass(darkMode)}`}>{label}</dt>
                  <dd className="mt-1 break-words text-sm font-semibold">{value || "—"}</dd>
                </div>
              ))}
            </dl>
            {payment && (
              <section className="mt-6">
                <h3 className="font-bold">Gateway event history</h3>
                {detail.reconciliationHistory?.length ? (
                  <ul className="mt-3 space-y-2">
                    {detail.reconciliationHistory.map((event) => (
                      <li key={event.id} className={`rounded-xl border p-3 text-sm ${darkMode ? "border-white/10" : "border-slate-200"}`}>
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="font-semibold">{titleCase(event.eventType)} · {titleCase(event.status)}</span>
                          <time className={mutedClass(darkMode)}>{formatDate(event.receivedAt, true)}</time>
                        </div>
                        {event.errorCode && <p className="mt-1 text-xs text-amber-500">{event.errorCode}</p>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={`mt-2 text-sm ${mutedClass(darkMode)}`}>No webhook events are linked to this payment.</p>
                )}
              </section>
            )}
            {collection && (
              <section className="mt-6">
                <h3 className="font-bold">Allocation history</h3>
                {detail.allocationHistory?.length ? (
                  <ul className="mt-3 space-y-2">
                    {detail.allocationHistory.map((allocation, index) => (
                      <li key={`${allocation.invoiceNumber}-${index}`} className={`flex flex-wrap justify-between gap-2 rounded-xl border p-3 text-sm ${darkMode ? "border-white/10" : "border-slate-200"}`}>
                        <span className="font-semibold">{allocation.invoiceNumber} · {titleCase(allocation.status)}</span>
                        <span>{formatCurrency(allocation.amount, collection.currency)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={`mt-2 text-sm ${mutedClass(darkMode)}`}>No allocation records are available.</p>
                )}
              </section>
            )}
            <section className="mt-6">
              <h3 className="font-bold">Audit history</h3>
              {detail.auditHistory?.length ? (
                <ul className="mt-3 space-y-2">
                  {detail.auditHistory.map((event, index) => (
                    <li key={`${event.action}-${index}`} className={`flex flex-wrap justify-between gap-2 rounded-xl border p-3 text-sm ${darkMode ? "border-white/10" : "border-slate-200"}`}>
                      <span className="font-semibold">{titleCase(event.action)}</span>
                      <time className={mutedClass(darkMode)}>{formatDate(event.createdAt, true)}</time>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={`mt-2 text-sm ${mutedClass(darkMode)}`}>No audit entries are recorded for this item.</p>
              )}
            </section>
          </>
        )}
      </section>
    </div>
  );
}

export default function PlatformAdminFinance({ darkMode }) {
  const [activeTab, setActiveTab] = useState("payments");
  const [summary, setSummary] = useState(null);
  const [filterOptions, setFilterOptions] = useState({
    organisations: [],
    plans: [],
    paymentStatuses: [],
    receiptStatuses: [],
    currencies: [],
    gateways: [],
  });
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState("");
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [listResult, setListResult] = useState(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState("");
  const [analyticsDraft, setAnalyticsDraft] = useState({ dateFrom: "", dateTo: "" });
  const [analyticsFilters, setAnalyticsFilters] = useState({ dateFrom: "", dateTo: "" });
  const [trendSource, setTrendSource] = useState("platform");
  const [trendPeriod, setTrendPeriod] = useState("monthly");
  const [reconciliation, setReconciliation] = useState(null);
  const [reconciliationLoading, setReconciliationLoading] = useState(true);
  const [reconciliationError, setReconciliationError] = useState("");
  const [detailSelection, setDetailSelection] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([getPlatformPaymentSummary(), getPlatformFinanceFilterOptions()])
      .then(([summaryResponse, filterResponse]) => {
        if (!active) return;
        setSummary(summaryResponse.summary || null);
        setFilterOptions(filterResponse.filterOptions || {});
      })
      .catch((error) => {
        if (active) setOverviewError(error.message || "Unable to load payment summary.");
      })
      .finally(() => {
        if (active) setOverviewLoading(false);
      });
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    let active = true;
    getPlatformRevenueAnalytics(analyticsFilters)
      .then((response) => {
        if (active) setAnalytics(response.analytics || null);
      })
      .catch((error) => {
        if (active) setAnalyticsError(error.message || "Unable to load revenue analytics.");
      })
      .finally(() => {
        if (active) setAnalyticsLoading(false);
      });
    return () => { active = false; };
  }, [analyticsFilters, retry]);

  useEffect(() => {
    let active = true;
    getPlatformPaymentReconciliation()
      .then((response) => {
        if (active) setReconciliation(response.reconciliation || null);
      })
      .catch((error) => {
        if (active) setReconciliationError(error.message || "Unable to load reconciliation information.");
      })
      .finally(() => {
        if (active) setReconciliationLoading(false);
      });
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    if (activeTab !== "payments" && activeTab !== "collections") return undefined;
    let active = true;
    const request = activeTab === "payments"
      ? getPlatformPayments({ ...filters, page, pageSize: PAGE_SIZE, dateField: "createdAt" })
      : getBusinessCollections({
          search: filters.search,
          organisationId: filters.organisationId,
          status: filters.status,
          currency: filters.currency,
          dateFrom: filters.dateFrom,
          dateTo: filters.dateTo,
          sortBy: ["receiptDate", "createdAt", "amount", "status", "organisationName", "receiptNumber"].includes(filters.sortBy)
            ? filters.sortBy
            : "receiptDate",
          sortDirection: filters.sortDirection,
          page,
          pageSize: PAGE_SIZE,
        });
    request
      .then((response) => {
        if (active) setListResult(response);
      })
      .catch((error) => {
        if (active) setListError(error.message || "Unable to load financial records.");
      })
      .finally(() => {
        if (active) setListLoading(false);
      });
    return () => { active = false; };
  }, [activeTab, filters, page, retry]);

  useEffect(() => {
    if (!detailSelection) return undefined;
    let active = true;
    const request = detailSelection.kind === "payment"
      ? getPlatformPayment(detailSelection.id)
      : getBusinessCollection(detailSelection.id);
    request
      .then((response) => {
        if (active) setDetail(response);
      })
      .catch((error) => {
        if (active) setDetailError(error.message || "Unable to load financial details.");
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => { active = false; };
  }, [detailSelection]);

  const refresh = () => {
    setOverviewLoading(true);
    setOverviewError("");
    setAnalyticsLoading(true);
    setAnalyticsError("");
    setReconciliationLoading(true);
    setReconciliationError("");
    setListLoading(true);
    setListError("");
    setRetry((value) => value + 1);
  };

  const updateDraft = (field, value) =>
    setDraft((current) => ({ ...current, [field]: value }));

  const applyFilters = (event) => {
    event.preventDefault();
    setFilters({ ...draft, search: draft.search.trim() });
    setPage(1);
    setListLoading(true);
    setListError("");
  };

  const changeTab = (nextTab) => {
    setActiveTab(nextTab);
    setPage(1);
    setListResult(null);
    setListError("");
    if (nextTab === "payments" || nextTab === "collections") {
      const sortBy = nextTab === "collections" ? "receiptDate" : "createdAt";
      const resetViewSpecificFilters = (current) => ({
        ...current,
        planId: "",
        gateway: "",
        status: "",
        sortBy,
        sortDirection: "desc",
      });
      setDraft(resetViewSpecificFilters);
      setFilters(resetViewSpecificFilters);
    }
    if (nextTab === "payments" || nextTab === "collections") {
      setListLoading(true);
    }
  };

  const applyAnalyticsRange = (event) => {
    event.preventDefault();
    setAnalyticsFilters({ ...analyticsDraft });
    setAnalyticsLoading(true);
    setAnalyticsError("");
  };

  const clearFilters = () => {
    const cleared = { ...EMPTY_FILTERS };
    setDraft(cleared);
    setFilters(cleared);
    setPage(1);
    setListLoading(true);
    setListError("");
  };

  const changePage = (nextPage) => {
    setPage(nextPage);
    setListLoading(true);
    setListError("");
  };

  const openDetails = (kind, id) => {
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    setDetailSelection({ kind, id });
  };

  const records = activeTab === "payments"
    ? listResult?.payments || []
    : listResult?.collections || [];
  const pagination = listResult?.pagination;
  const currencyOptions = filterOptions.currencies || [];
  const summaryCards = [
    ["Total Platform Payments", summary ? String(summary.totalPlatformPayments) : "—", CreditCard],
    ["Successful Platform Payments", summary ? String(summary.successfulPlatformPayments) : "—", ShieldCheck],
    ["Pending Platform Payments", summary ? String(summary.pendingPlatformPayments) : "—", Clock3],
    ["Failed Platform Payments", summary ? String(summary.failedPlatformPayments) : "—", X],
    ["Refunded Payments", summary?.refundsSupported ? String(summary.refundedPayments) : "Not tracked", Receipt],
    ["Total Platform Revenue", amountByCurrency(summary?.totalPlatformRevenue), CircleDollarSign],
    ["Business Collections", amountByCurrency(summary?.businessCollections), Receipt],
    ["Outstanding Payment Amount", summary?.outstandingPaymentAmountAvailable ? amountByCurrency(summary.outstandingPaymentAmount) : "Not calculated", BarChart3],
  ];

  const tabs = [
    ["payments", "Platform Payments"],
    ["collections", "Business Collections"],
    ["analytics", "Revenue Analytics"],
    ["reconciliation", "Reconciliation"],
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#E50914]">Platform module</p>
          <h2 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Payments &amp; Revenue</h2>
          <p className={`mt-2 max-w-3xl text-sm leading-6 ${mutedClass(darkMode)}`}>
            SaaS subscription revenue and business customer collections are reported separately from their canonical records.
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={overviewLoading || listLoading || analyticsLoading || reconciliationLoading}
          className="inline-flex min-h-10 items-center gap-2 self-start rounded-xl border border-slate-300/30 px-3 py-2 text-xs font-semibold disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw size={15} aria-hidden="true" className={overviewLoading ? "animate-spin" : ""} /> Refresh
        </button>
      </header>

      {overviewError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
          {overviewError}
          <button type="button" onClick={refresh} className="ml-3 font-bold underline">Retry</button>
        </div>
      )}

      <section aria-label="Payments overview" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {summaryCards.map(([label, value, icon]) => (
          <SummaryCard key={label} label={label} value={overviewLoading ? "Loading…" : value} icon={icon} darkMode={darkMode} />
        ))}
      </section>
      <p className={`-mt-3 text-xs ${mutedClass(darkMode)}`}>
        Platform revenue counts captured BillingPayment records only. Business collections count POSTED CRM receipts. Currency totals are never combined.
      </p>

      <div className={`flex flex-wrap gap-2 border-b pb-3 ${darkMode ? "border-white/10" : "border-slate-200"}`} role="tablist" aria-label="Financial views">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            id={`finance-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            aria-controls={`finance-panel-${id}`}
            onClick={() => changeTab(id)}
            className={`min-h-10 rounded-xl px-4 text-xs font-bold ${activeTab === id ? "bg-[#E50914] text-white" : "border border-slate-300/30"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {(activeTab === "payments" || activeTab === "collections") && (
        <section id={`finance-panel-${activeTab}`} role="tabpanel" aria-labelledby={`finance-tab-${activeTab}`} className="space-y-4">
          <form onSubmit={applyFilters} className={`grid gap-3 rounded-2xl border p-4 sm:grid-cols-2 xl:grid-cols-4 ${themeClass(darkMode)}`}>
            <label className="text-xs font-semibold">
              Search
              <input aria-label="Search financial records" value={draft.search} onChange={(event) => updateDraft("search", event.target.value)} className={`${inputClass(darkMode)} mt-1`} placeholder={activeTab === "payments" ? "Payment or gateway reference" : "Receipt or customer reference"} />
            </label>
            <label className="text-xs font-semibold">
              Organisation
              <select aria-label="Financial organisation" value={draft.organisationId} onChange={(event) => updateDraft("organisationId", event.target.value)} className={`${inputClass(darkMode)} mt-1`}>
                <option value="">All organisations</option>
                {(filterOptions.organisations || []).map((organisation) => <option key={organisation.id} value={organisation.id}>{organisation.name}</option>)}
              </select>
            </label>
            {activeTab === "payments" && (
              <>
                <label className="text-xs font-semibold">
                  Subscription plan
                  <select aria-label="Financial plan" value={draft.planId} onChange={(event) => updateDraft("planId", event.target.value)} className={`${inputClass(darkMode)} mt-1`}>
                    <option value="">All plans</option>
                    {(filterOptions.plans || []).map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {plan.code}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold">
                  Payment status
                  <select aria-label="Platform payment status" value={draft.status} onChange={(event) => updateDraft("status", event.target.value)} className={`${inputClass(darkMode)} mt-1`}>
                    <option value="">All statuses</option>
                    {(filterOptions.paymentStatuses || []).map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold">
                  Payment gateway
                  <select aria-label="Payment gateway" value={draft.gateway} onChange={(event) => updateDraft("gateway", event.target.value)} className={`${inputClass(darkMode)} mt-1`}>
                    <option value="">All gateways</option>
                    {(filterOptions.gateways || []).map((gateway) => <option key={gateway} value={gateway}>{titleCase(gateway)}</option>)}
                  </select>
                </label>
              </>
            )}
            {activeTab === "collections" && (
              <label className="text-xs font-semibold">
                Receipt status
                <select aria-label="Receipt status" value={draft.status} onChange={(event) => updateDraft("status", event.target.value)} className={`${inputClass(darkMode)} mt-1`}>
                  <option value="">All statuses</option>
                  {(filterOptions.receiptStatuses || []).map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
                </select>
              </label>
            )}
            <label className="text-xs font-semibold">
              Currency
              <select aria-label="Financial currency" value={draft.currency} onChange={(event) => updateDraft("currency", event.target.value)} className={`${inputClass(darkMode)} mt-1`}>
                <option value="">All currencies</option>
                {currencyOptions.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold">
              Date from
              <input aria-label="Financial date from" type="date" value={draft.dateFrom} onChange={(event) => updateDraft("dateFrom", event.target.value)} className={`${inputClass(darkMode)} mt-1`} />
            </label>
            <label className="text-xs font-semibold">
              Date to
              <input aria-label="Financial date to" type="date" value={draft.dateTo} onChange={(event) => updateDraft("dateTo", event.target.value)} className={`${inputClass(darkMode)} mt-1`} />
            </label>
            <label className="text-xs font-semibold">
              Sort
              <select
                aria-label="Financial sort"
                value={`${draft.sortBy}:${draft.sortDirection}`}
                onChange={(event) => {
                  const [sortBy, sortDirection] = event.target.value.split(":");
                  setDraft((current) => ({ ...current, sortBy, sortDirection }));
                }}
                className={`${inputClass(darkMode)} mt-1`}
              >
                {activeTab === "payments" ? (
                  <>
                    <option value="createdAt:desc">Created · newest</option>
                    <option value="createdAt:asc">Created · oldest</option>
                    <option value="paidAt:desc">Paid · newest</option>
                    <option value="amount:desc">Amount · highest</option>
                    <option value="organisationName:asc">Organisation · A–Z</option>
                  </>
                ) : (
                  <>
                    <option value="receiptDate:desc">Receipt date · newest</option>
                    <option value="receiptDate:asc">Receipt date · oldest</option>
                    <option value="amount:desc">Amount · highest</option>
                    <option value="organisationName:asc">Organisation · A–Z</option>
                    <option value="receiptNumber:asc">Receipt number · A–Z</option>
                  </>
                )}
              </select>
            </label>
            <div className="flex items-end gap-2 sm:col-span-2 xl:col-span-4">
              <button type="submit" className="min-h-10 rounded-xl bg-[#E50914] px-4 text-xs font-bold text-white">Apply filters</button>
              <button type="button" onClick={clearFilters} className="min-h-10 rounded-xl border border-slate-300/30 px-4 text-xs font-semibold">Clear</button>
            </div>
          </form>

          <section className={`overflow-hidden rounded-2xl border ${themeClass(darkMode)}`}>
            {listError ? (
              <div className="p-6 text-center">
                <p className="text-sm text-red-400" role="alert">{listError}</p>
                <button type="button" onClick={refresh} className="mt-3 min-h-9 rounded-lg border border-red-500/30 px-3 text-xs font-bold text-red-400">Try again</button>
              </div>
            ) : listLoading ? (
              <div className="space-y-3 p-5" role="status" aria-label="Loading financial records">
                {[1, 2, 3, 4].map((item) => <div key={item} className="h-10 animate-pulse rounded-lg bg-slate-500/15" />)}
                <p className="sr-only">Loading financial records…</p>
              </div>
            ) : records.length === 0 ? (
              <div className="px-5 py-12 text-center" role="status">
                <Receipt size={24} className={`mx-auto ${mutedClass(darkMode)}`} aria-hidden="true" />
                <p className="mt-3 font-semibold">{activeTab === "payments" ? "No platform payments found" : "No business collections found"}</p>
                <p className={`mt-1 text-sm ${mutedClass(darkMode)}`}>No matching database records exist for the selected filters.</p>
              </div>
            ) : activeTab === "payments" ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1100px] text-left text-sm">
                  <thead className={darkMode ? "bg-white/[0.03]" : "bg-slate-50"}>
                    <tr className={`border-b text-xs uppercase tracking-wide ${darkMode ? "border-white/10 text-slate-400" : "border-slate-200 text-slate-500"}`}>
                      <th scope="col" className="px-4 py-3">Payment reference</th>
                      <th scope="col" className="px-4 py-3">Organisation / plan</th>
                      <th scope="col" className="px-4 py-3">Gateway reference</th>
                      <th scope="col" className="px-4 py-3">Amount</th>
                      <th scope="col" className="px-4 py-3">Status</th>
                      <th scope="col" className="px-4 py-3">Created / paid</th>
                      <th scope="col" className="px-4 py-3">Method</th>
                      <th scope="col" className="px-4 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${darkMode ? "divide-white/10" : "divide-slate-100"}`}>
                    {records.map((payment) => (
                      <tr key={payment.id}>
                        <td className="px-4 py-3 font-mono text-xs">{payment.id}</td>
                        <td className="px-4 py-3">
                          <p className="font-semibold">{payment.organisation?.name || "—"}</p>
                          <p className={`text-xs ${mutedClass(darkMode)}`}>{payment.plan?.name || "—"} · {titleCase(payment.billingCycle)}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p>{payment.gatewayTransactionReference || "Not captured"}</p>
                          <p className={mutedClass(darkMode)}>{payment.gatewayOrderReference || "—"}</p>
                        </td>
                        <td className="px-4 py-3 font-semibold">{formatCurrency(payment.amount, payment.currency)} <span className={`text-xs ${mutedClass(darkMode)}`}>{payment.currency}</span></td>
                        <td className="px-4 py-3">{titleCase(payment.status)}</td>
                        <td className="px-4 py-3 text-xs">
                          <p>{formatDate(payment.createdAt, true)}</p>
                          <p className={mutedClass(darkMode)}>{formatDate(payment.paidAt, true)}</p>
                        </td>
                        <td className="px-4 py-3">{payment.paymentMethod || "—"}</td>
                        <td className="px-4 py-3">
                          <button type="button" onClick={() => openDetails("payment", payment.id)} className="min-h-9 rounded-lg border border-slate-300/30 px-3 text-xs font-bold text-red-400">View</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1100px] text-left text-sm">
                  <thead className={darkMode ? "bg-white/[0.03]" : "bg-slate-50"}>
                    <tr className={`border-b text-xs uppercase tracking-wide ${darkMode ? "border-white/10 text-slate-400" : "border-slate-200 text-slate-500"}`}>
                      <th scope="col" className="px-4 py-3">Receipt</th>
                      <th scope="col" className="px-4 py-3">Organisation</th>
                      <th scope="col" className="px-4 py-3">Customer reference</th>
                      <th scope="col" className="px-4 py-3">Invoice reference</th>
                      <th scope="col" className="px-4 py-3">Amount</th>
                      <th scope="col" className="px-4 py-3">Date / status</th>
                      <th scope="col" className="px-4 py-3">Method / allocation</th>
                      <th scope="col" className="px-4 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${darkMode ? "divide-white/10" : "divide-slate-100"}`}>
                    {records.map((receipt) => (
                      <tr key={receipt.id}>
                        <td className="px-4 py-3 font-semibold">{receipt.receiptNumber}</td>
                        <td className="px-4 py-3">{receipt.organisation?.name || "—"}</td>
                        <td className="px-4 py-3">{receipt.customerReference || "—"}</td>
                        <td className="px-4 py-3">{receipt.invoiceReferences?.join(", ") || "—"}</td>
                        <td className="px-4 py-3 font-semibold">{formatCurrency(receipt.amount, receipt.currency)} <span className={`text-xs ${mutedClass(darkMode)}`}>{receipt.currency}</span></td>
                        <td className="px-4 py-3 text-xs">
                          <p>{formatDate(receipt.receiptDate)}</p>
                          <p className={mutedClass(darkMode)}>{titleCase(receipt.status)}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p>{receipt.paymentMethod || "—"}</p>
                          <p className={mutedClass(darkMode)}>{titleCase(receipt.allocationStatus)}</p>
                        </td>
                        <td className="px-4 py-3">
                          <button type="button" onClick={() => openDetails("collection", receipt.id)} className="min-h-9 rounded-lg border border-slate-300/30 px-3 text-xs font-bold text-red-400">View</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!listLoading && !listError && records.length > 0 && (
              <Pagination pagination={pagination} onPageChange={changePage} darkMode={darkMode} label={activeTab === "payments" ? "Platform payment pages" : "Business collection pages"} />
            )}
          </section>
        </section>
      )}

      {activeTab === "analytics" && (
        <section id="finance-panel-analytics" role="tabpanel" aria-labelledby="finance-tab-analytics" className="space-y-5">
          <form onSubmit={applyAnalyticsRange} className={`grid gap-3 rounded-2xl border p-4 sm:grid-cols-3 ${themeClass(darkMode)}`}>
            <label className="text-xs font-semibold">Date from<input aria-label="Analytics date from" type="date" value={analyticsDraft.dateFrom} onChange={(event) => setAnalyticsDraft((current) => ({ ...current, dateFrom: event.target.value }))} className={`${inputClass(darkMode)} mt-1`} /></label>
            <label className="text-xs font-semibold">Date to<input aria-label="Analytics date to" type="date" value={analyticsDraft.dateTo} onChange={(event) => setAnalyticsDraft((current) => ({ ...current, dateTo: event.target.value }))} className={`${inputClass(darkMode)} mt-1`} /></label>
            <div className="flex items-end"><button type="submit" className="min-h-10 rounded-xl bg-[#E50914] px-4 text-xs font-bold text-white">Update analytics</button></div>
          </form>
          {analyticsError ? (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">{analyticsError}<button type="button" onClick={refresh} className="ml-3 font-bold underline">Retry</button></div>
          ) : analyticsLoading ? (
            <div className={`space-y-3 rounded-2xl border p-5 ${themeClass(darkMode)}`} role="status" aria-label="Loading revenue analytics">
              {[1, 2, 3].map((item) => <div key={item} className="h-10 animate-pulse rounded-lg bg-slate-500/15" />)}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <label className="text-xs font-semibold">Trend source
                  <select aria-label="Trend source" value={trendSource} onChange={(event) => setTrendSource(event.target.value)} className={`${inputClass(darkMode)} mt-1 min-w-48`}>
                    <option value="platform">Platform revenue</option>
                    <option value="collections">Business collections</option>
                  </select>
                </label>
                <label className="text-xs font-semibold">Aggregation
                  <select aria-label="Trend aggregation" value={trendPeriod} onChange={(event) => setTrendPeriod(event.target.value)} className={`${inputClass(darkMode)} mt-1 min-w-40`}>
                    <option value="daily">Daily</option>
                    <option value="monthly">Monthly</option>
                    <option value="annual">Annual</option>
                  </select>
                </label>
              </div>
              <section className={`rounded-2xl border p-5 ${themeClass(darkMode)}`}>
                <h3 className="mb-4 font-black">{trendSource === "platform" ? "Alpha Auron platform revenue" : "Business customer collections"}</h3>
                <TrendBars
                  rows={trendSource === "platform"
                    ? analytics?.platformRevenue?.[trendPeriod] || []
                    : analytics?.businessCollections?.[trendPeriod] || []}
                  darkMode={darkMode}
                  label={`${titleCase(trendPeriod)} totals`}
                />
              </section>
              {trendSource === "platform" && (
                <div className="grid gap-4 xl:grid-cols-3">
                  <section className={`rounded-2xl border p-5 ${themeClass(darkMode)}`}>
                    <h3 className="mb-3 font-black">Revenue by subscription plan</h3>
                    <MetricRows rows={analytics?.platformRevenue?.byPlan || []} darkMode={darkMode} label={(row) => `${row.plan?.name || "Unknown plan"} · ${row.currency}`} value={(row) => formatCurrency(row.amount, row.currency)} />
                  </section>
                  <section className={`rounded-2xl border p-5 ${themeClass(darkMode)}`}>
                    <h3 className="mb-3 font-black">Payment status breakdown</h3>
                    <MetricRows rows={analytics?.platformRevenue?.byStatus || []} darkMode={darkMode} label={(row) => `${titleCase(row.status)} · ${row.currency} (${row.paymentCount} attempts; ${row.capturedPaymentCount} captured)`} value={(row) => `Captured ${formatCurrency(row.capturedRevenue, row.currency)} · attempt value ${formatCurrency(row.recordedAttemptAmount, row.currency)}`} />
                  </section>
                  <section className={`rounded-2xl border p-5 ${themeClass(darkMode)}`}>
                    <h3 className="mb-3 font-black">Revenue by gateway</h3>
                    <MetricRows rows={analytics?.platformRevenue?.byGateway || []} darkMode={darkMode} label={(row) => `${titleCase(row.gateway)} · ${row.currency}`} value={(row) => formatCurrency(row.amount, row.currency)} />
                  </section>
                </div>
              )}
              <p className={`text-xs ${mutedClass(darkMode)}`}>
                Captured revenue is grouped by BillingPayment.paidAt and PAID status. Collections use POSTED Receipt.receiptDate. Attempt values are not counted as revenue.
              </p>
            </>
          )}
        </section>
      )}

      {activeTab === "reconciliation" && (
        <section id="finance-panel-reconciliation" role="tabpanel" aria-labelledby="finance-tab-reconciliation" className="space-y-5">
          {reconciliationError ? (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">{reconciliationError}<button type="button" onClick={refresh} className="ml-3 font-bold underline">Retry</button></div>
          ) : reconciliationLoading ? (
            <div className={`space-y-3 rounded-2xl border p-5 ${themeClass(darkMode)}`} role="status" aria-label="Loading reconciliation">
              {[1, 2, 3].map((item) => <div key={item} className="h-10 animate-pulse rounded-lg bg-slate-500/15" />)}
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <SummaryCard label="Verified captured payments" value={String(reconciliation?.verifiedPayments ?? 0)} icon={ShieldCheck} darkMode={darkMode} />
                <SummaryCard label="Awaiting verification / capture" value={String(reconciliation?.unverifiedPayments ?? 0)} icon={Clock3} darkMode={darkMode} />
                <SummaryCard label="Rejected reference-mismatch events" value={String(reconciliation?.rejectedMismatchEvents ?? 0)} icon={X} darkMode={darkMode} />
                <SummaryCard label="Duplicate event count" value={reconciliation?.duplicateEventTrackingAvailable ? String(reconciliation.duplicateEvents) : "Not tracked"} icon={Receipt} darkMode={darkMode} />
              </div>
              <p className={`text-xs ${mutedClass(darkMode)}`}>
                Signature failures are not persisted by the current webhook flow, so no count is available. Duplicate provider events are acknowledged but not stored as separate records. Rejected mismatch events below are persisted webhook records.
              </p>
              <section className={`overflow-hidden rounded-2xl border ${themeClass(darkMode)}`}>
                <div className="border-b border-slate-400/20 px-4 py-3"><h3 className="font-black">Recorded rejected payment events</h3></div>
                {reconciliation?.recentMismatches?.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[850px] text-left text-sm">
                      <thead><tr className="text-xs uppercase"><th className="px-4 py-3">Event</th><th className="px-4 py-3">Payment</th><th className="px-4 py-3">Organisation</th><th className="px-4 py-3">Gateway reference</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Received</th></tr></thead>
                      <tbody className="divide-y divide-slate-400/15">
                        {reconciliation.recentMismatches.map((event) => (
                          <tr key={event.id}>
                            <td className="px-4 py-3">{titleCase(event.eventType)} · {event.errorCode}</td>
                            <td className="px-4 py-3 font-mono text-xs">{event.payment?.id || "—"}</td>
                            <td className="px-4 py-3">{event.payment?.organisation?.name || "—"}</td>
                            <td className="px-4 py-3 text-xs">{event.payment?.gatewayTransactionReference || event.payment?.gatewayOrderReference || "—"}</td>
                            <td className="px-4 py-3">{event.payment ? formatCurrency(event.payment.amount, event.payment.currency) : "—"}</td>
                            <td className="px-4 py-3">{formatDate(event.receivedAt, true)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className={`p-8 text-center text-sm ${mutedClass(darkMode)}`} role="status">No recorded rejected mismatch events in this period.</p>
                )}
              </section>
            </>
          )}
        </section>
      )}

      <DetailDialog
        detail={detail}
        kind={detailSelection?.kind}
        loading={detailLoading}
        error={detailError}
        onClose={() => {
          setDetailSelection(null);
          setDetail(null);
          setDetailError("");
        }}
        darkMode={darkMode}
      />
    </div>
  );
}

function MetricRows({ rows, darkMode, label, value }) {
  if (!rows.length) {
    return <p className={`text-sm ${mutedClass(darkMode)}`} role="status">No records in this date range.</p>;
  }
  return (
    <ul className="space-y-3">
      {rows.map((row, index) => (
        <li key={`${label(row)}-${index}`} className="flex flex-col gap-1 border-b border-slate-400/15 pb-2 text-sm last:border-0">
          <span className="font-semibold">{label(row)}</span>
          <span className={`text-xs ${mutedClass(darkMode)}`}>{value(row)}</span>
        </li>
      ))}
    </ul>
  );
}
