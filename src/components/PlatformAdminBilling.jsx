import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  downloadPlatformInvoicePdf,
  getBusinessInvoice,
  getBusinessInvoices,
  getPlatformBillingAnalytics,
  getPlatformBillingFilterOptions,
  getPlatformBillingSummary,
  getPlatformInvoice,
  getPlatformInvoices,
} from "../services/platform-admin-billing";

const PAGE_SIZE = 25;
const INITIAL_FILTERS = {
  search: "",
  organisationId: "",
  planName: "",
  status: "",
  currency: "",
  dateFrom: "",
  dateTo: "",
  dueDateFrom: "",
  dueDateTo: "",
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

const formatTotals = (rows, available = true) => {
  if (!available) return "Not supported by the current billing model";
  if (!rows?.length) return "—";
  return rows
    .map(({ amount, currency }) => formatCurrency(amount, currency))
    .join(" · ");
};

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(date);
};

const titleCase = (value) =>
  String(value || "Not recorded")
    .toLowerCase()
    .split(/[_\s]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

function SummaryCard({ label, value, note, darkMode }) {
  return (
    <article className={`rounded-2xl border p-4 ${themeClass(darkMode)}`}>
      <p className={`text-xs font-semibold ${mutedClass(darkMode)}`}>{label}</p>
      <p className="mt-3 break-words text-base font-black">{value}</p>
      {note && <p className={`mt-2 text-[11px] leading-5 ${mutedClass(darkMode)}`}>{note}</p>}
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
          ? "0 invoices"
          : `Page ${page} of ${totalPages} · ${pagination.total} invoices`}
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
          disabled={!pagination.totalPages || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}

function InvoiceDetails({ detail, loading, error, onClose, darkMode, onPdf }) {
  if (!detail && !loading && !error) return null;
  const invoice = detail?.invoice;
  const platformInvoice = invoice?.billingPeriod;
  const lines = invoice
    ? [
        ["Invoice number", invoice.invoiceNumber],
        ["Invoice ID", invoice.id],
        ["Issuing organisation", invoice.organisation?.name],
        ["Organisation ID", invoice.organisation?.id],
        ["Recipient", invoice.billedRecipient || invoice.customerReference],
        ["Plan", invoice.planName],
        ["Billing cycle", titleCase(invoice.billingCycle)],
        ["Invoice date", formatDate(invoice.invoiceDate)],
        ["Due date", invoice.dueDate ? formatDate(invoice.dueDate) : "Not recorded"],
        [
          "Billing period",
          platformInvoice
            ? `${formatDate(platformInvoice.start)} – ${formatDate(platformInvoice.end)}`
            : "—",
        ],
        ["Recorded status", titleCase(invoice.status)],
        ...(invoice.balanceStatus
          ? [["Balance status", titleCase(invoice.balanceStatus)]]
          : []),
        ["Subtotal", invoice.subtotal === null ? "Not recorded" : formatCurrency(invoice.subtotal, invoice.currency)],
        ["Tax", invoice.taxAvailable === false ? "Not recorded" : formatCurrency(invoice.tax, invoice.currency)],
        ["Discount", invoice.discount === undefined ? "Not recorded" : formatCurrency(invoice.discount, invoice.currency)],
        ["Total", formatCurrency(invoice.amount ?? invoice.total, invoice.currency)],
        ["Paid", formatCurrency(invoice.paidAmount ?? invoice.paymentAmount, invoice.currency)],
        ["Approved credits", invoice.approvedCredits === undefined ? "Not applicable" : formatCurrency(invoice.approvedCredits, invoice.currency)],
        ["Outstanding", formatCurrency(invoice.outstandingAmount, invoice.currency)],
      ]
    : [];
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/70 p-0 sm:items-center sm:p-5">
      <section
        aria-label="Invoice details"
        aria-modal="true"
        className={`max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-2xl border p-5 shadow-2xl sm:rounded-2xl sm:p-6 ${themeClass(darkMode)}`}
        role="dialog"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">
              {invoice?.billingPeriod ? "Alpha Auron SaaS invoice" : "Business customer invoice"}
            </p>
            <h2 className="mt-1 break-all text-xl font-black">
              {invoice?.invoiceNumber || (loading ? "Loading invoice" : "Invoice details")}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close invoice details" className="rounded-lg p-2 hover:bg-white/10">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {loading ? (
          <div className="mt-5 space-y-3" role="status" aria-label="Loading invoice details">
            {[1, 2, 3].map((item) => <div key={item} className="h-10 animate-pulse rounded-lg bg-slate-500/15" />)}
            <p className="sr-only">Loading invoice details…</p>
          </div>
        ) : error ? (
          <p className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
            {error}
          </p>
        ) : invoice ? (
          <>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {lines.map(([label, value]) => (
                <div key={label}>
                  <dt className={`text-xs ${mutedClass(darkMode)}`}>{label}</dt>
                  <dd className="mt-1 break-words text-sm font-semibold">{value || "—"}</dd>
                </div>
              ))}
            </dl>
            {invoice.lineItemsAvailable === false && (
              <p className={`mt-4 text-xs ${mutedClass(darkMode)}`}>
                Line items are not stored in the current invoice model.
              </p>
            )}
            {invoice.billingPeriod && (
              <div className="mt-5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onPdf(invoice.id, true)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-400/30 px-3 text-xs font-semibold hover:border-red-500/40"
                >
                  <FileText size={15} aria-hidden="true" /> Preview PDF
                </button>
                <button
                  type="button"
                  onClick={() => onPdf(invoice.id, false)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#E50914] px-3 text-xs font-semibold text-white hover:bg-red-700"
                >
                  <Download size={15} aria-hidden="true" /> Download PDF
                </button>
              </div>
            )}
            <section className="mt-6">
              <h3 className="font-bold">Payment history</h3>
              {!invoice.paymentHistory?.length ? (
                <p className={`mt-2 rounded-xl border border-dashed p-4 text-sm ${mutedClass(darkMode)}`} role="status">
                  No payment history is recorded for this invoice.
                </p>
              ) : (
                <div className="mt-3 overflow-x-auto rounded-xl border border-slate-400/20">
                  <table className="w-full min-w-[600px] text-left text-xs">
                    <thead className="bg-slate-500/10">
                      <tr>
                        <th className="p-3">Reference</th>
                        <th className="p-3">Date</th>
                        <th className="p-3">Method</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoice.paymentHistory.map((payment) => (
                        <tr key={payment.paymentId || payment.id} className="border-t border-slate-400/10">
                          <td className="p-3 font-semibold">{payment.paymentReference || "—"}</td>
                          <td className="p-3">{formatDate(payment.paymentDate)}</td>
                          <td className="p-3">{titleCase(payment.paymentMethod)}</td>
                          <td className="p-3">{titleCase(payment.status || payment.paymentStatus)}</td>
                          <td className="p-3 text-right">{formatCurrency(payment.amount, payment.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <section className="mt-6">
              <h3 className="font-bold">Audit history</h3>
              {!detail.auditHistory?.length ? (
                <p className={`mt-2 text-sm ${mutedClass(darkMode)}`}>No relevant audit events are recorded.</p>
              ) : (
                <ul className="mt-2 space-y-2 text-xs">
                  {detail.auditHistory.map((event, index) => (
                    <li key={`${event.entityType}-${event.action}-${event.createdAt}-${index}`} className="flex flex-wrap justify-between gap-2">
                      <span>{titleCase(event.action)}</span>
                      <span className={mutedClass(darkMode)}>{formatDate(event.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}
      </section>
    </div>
  );
}

function InvoiceFilters({
  tab,
  draft,
  onChange,
  onApply,
  onClear,
  options,
  darkMode,
}) {
  const isPlatform = tab === "platform";
  return (
    <form
      className="grid gap-3 rounded-2xl border border-slate-400/20 p-4 sm:grid-cols-2 xl:grid-cols-4"
      onSubmit={(event) => {
        event.preventDefault();
        onApply();
      }}
    >
      <label className="text-xs font-semibold">
        Search invoices
        <span className="relative mt-1 block">
          <Search className="absolute left-3 top-3 text-slate-400" size={15} aria-hidden="true" />
          <input
            className={`${inputClass(darkMode)} pl-9`}
            value={draft.search}
            onChange={(event) => onChange("search", event.target.value)}
            placeholder="Invoice number, organisation, customer code"
          />
        </span>
      </label>
      <label className="text-xs font-semibold">
        Organisation
        <select className={`${inputClass(darkMode)} mt-1`} value={draft.organisationId} onChange={(event) => onChange("organisationId", event.target.value)}>
          <option value="">All organisations</option>
          {(options.organisations || []).map((organisation) => (
            <option key={organisation.id} value={organisation.id}>{organisation.name}</option>
          ))}
        </select>
      </label>
      {isPlatform && (
        <label className="text-xs font-semibold">
          Subscription plan
          <select className={`${inputClass(darkMode)} mt-1`} value={draft.planName} onChange={(event) => onChange("planName", event.target.value)}>
            <option value="">All plans</option>
            {(options.platformPlans || []).map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      )}
      <label className="text-xs font-semibold">
        {isPlatform ? "Payment status" : "Recorded invoice status"}
        <select className={`${inputClass(darkMode)} mt-1`} value={draft.status} onChange={(event) => onChange("status", event.target.value)}>
          <option value="">All statuses</option>
          {((isPlatform ? options.platformPaymentStatuses : options.businessInvoiceStatuses) || []).map((status) => (
            <option key={status} value={status}>{titleCase(status)}</option>
          ))}
        </select>
      </label>
      <label className="text-xs font-semibold">
        Currency
        <select className={`${inputClass(darkMode)} mt-1`} value={draft.currency} onChange={(event) => onChange("currency", event.target.value)}>
          <option value="">All currencies</option>
          {(options.currencies || []).map((currency) => <option key={currency} value={currency}>{currency}</option>)}
        </select>
      </label>
      <label className="text-xs font-semibold">
        {isPlatform ? "Invoice date from" : "Issue date from"}
        <input type="date" className={`${inputClass(darkMode)} mt-1`} value={draft.dateFrom} onChange={(event) => onChange("dateFrom", event.target.value)} />
      </label>
      <label className="text-xs font-semibold">
        {isPlatform ? "Invoice date to" : "Issue date to"}
        <input type="date" className={`${inputClass(darkMode)} mt-1`} value={draft.dateTo} onChange={(event) => onChange("dateTo", event.target.value)} />
      </label>
      {!isPlatform && (
        <>
          <label className="text-xs font-semibold">
            Due date from
            <input type="date" className={`${inputClass(darkMode)} mt-1`} value={draft.dueDateFrom} onChange={(event) => onChange("dueDateFrom", event.target.value)} />
          </label>
          <label className="text-xs font-semibold">
            Due date to
            <input type="date" className={`${inputClass(darkMode)} mt-1`} value={draft.dueDateTo} onChange={(event) => onChange("dueDateTo", event.target.value)} />
          </label>
        </>
      )}
      <label className="text-xs font-semibold">
        Sort by
        <select className={`${inputClass(darkMode)} mt-1`} value={draft.sortBy} onChange={(event) => onChange("sortBy", event.target.value)}>
          {(isPlatform
            ? [["createdAt", "Invoice date"], ["invoiceNumber", "Invoice number"], ["planName", "Plan"], ["amount", "Amount"], ["organisationName", "Organisation"]]
            : [["createdAt", "Created date"], ["invoiceDate", "Invoice date"], ["dueDate", "Due date"], ["invoiceNumber", "Invoice number"], ["total", "Amount"], ["organisationName", "Organisation"]]
          ).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="text-xs font-semibold">
        Sort direction
        <select className={`${inputClass(darkMode)} mt-1`} value={draft.sortDirection} onChange={(event) => onChange("sortDirection", event.target.value)}>
          <option value="desc">Newest / highest first</option>
          <option value="asc">Oldest / lowest first</option>
        </select>
      </label>
      <div className="flex items-end gap-2 sm:col-span-2 xl:col-span-4">
        <button type="submit" className="min-h-10 rounded-xl bg-[#E50914] px-4 text-xs font-bold text-white hover:bg-red-700">
          Apply filters
        </button>
        <button type="button" onClick={onClear} className="min-h-10 rounded-xl border border-slate-400/30 px-4 text-xs font-semibold">
          Clear
        </button>
      </div>
    </form>
  );
}

function PeriodTable({ title, rows, darkMode }) {
  const groups = useMemo(() => {
    const map = new Map();
    for (const row of rows || []) {
      const list = map.get(row.currency) || [];
      list.push(row);
      map.set(row.currency, list);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [rows]);
  return (
    <section className={`rounded-2xl border p-4 ${themeClass(darkMode)}`}>
      <h3 className="font-bold">{title}</h3>
      {!groups.length ? (
        <p className={`mt-3 text-sm ${mutedClass(darkMode)}`} role="status">No invoice activity in this period.</p>
      ) : (
        <div className="mt-3 space-y-4">
          {groups.map(([currency, values]) => (
            <div key={currency}>
              <h4 className={`mb-2 text-xs font-bold ${mutedClass(darkMode)}`}>{currency}</h4>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[320px] text-left text-xs">
                  <thead><tr className="border-b border-slate-400/15"><th className="py-2">Period</th><th className="py-2 text-right">Amount</th><th className="py-2 text-right">Count</th></tr></thead>
                  <tbody>{values.map((row) => (
                    <tr key={`${row.period}-${currency}`} className="border-b border-slate-400/10 last:border-0">
                      <td className="py-2">{row.period}</td>
                      <td className="py-2 text-right">{formatCurrency(row.amount, currency)}</td>
                      <td className="py-2 text-right">{row.count}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default function PlatformAdminBilling({ darkMode = true }) {
  const [tab, setTab] = useState("platform");
  const [summary, setSummary] = useState(null);
  const [options, setOptions] = useState({});
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState("");
  const [draft, setDraft] = useState(INITIAL_FILTERS);
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [listState, setListState] = useState({ invoices: [], pagination: null, loading: true, error: "" });
  const [analytics, setAnalytics] = useState(null);
  const [analyticsState, setAnalyticsState] = useState({ loading: false, error: "" });
  const [detailState, setDetailState] = useState({ invoice: null, loading: false, error: "", auditHistory: [] });
  const [pdfError, setPdfError] = useState("");

  const loadOverview = useCallback(() => {
    Promise.all([getPlatformBillingSummary(), getPlatformBillingFilterOptions()])
      .then(([summaryResponse, filterResponse]) => {
        if (!summaryResponse?.success || !filterResponse?.success) {
          throw new Error("The billing overview response was invalid.");
        }
        setSummary(summaryResponse.summary);
        setOptions(filterResponse.filterOptions || {});
      })
      .catch((error) => {
        setSummaryError(error?.message || "Unable to load billing overview.");
      })
      .finally(() => setSummaryLoading(false));
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, reloadKey]);

  useEffect(() => {
    if (tab === "analytics") {
      getPlatformBillingAnalytics(filters)
        .then((response) => {
          if (!response?.success || !response.analytics) throw new Error("The analytics response was invalid.");
          setAnalytics(response.analytics);
          setAnalyticsState({ loading: false, error: "" });
        })
        .catch((error) => setAnalyticsState({ loading: false, error: error?.message || "Unable to load billing analytics." }));
      return;
    }
    let active = true;
    const platformFilters = { ...filters };
    delete platformFilters.dueDateFrom;
    delete platformFilters.dueDateTo;
    const request = tab === "platform"
      ? getPlatformInvoices({ ...platformFilters, page, pageSize: PAGE_SIZE })
      : getBusinessInvoices({ ...filters, page, pageSize: PAGE_SIZE });
    request
      .then((response) => {
        if (!response?.success || !Array.isArray(response.invoices)) throw new Error("The invoice list response was invalid.");
        if (active) setListState({ invoices: response.invoices, pagination: response.pagination, loading: false, error: "" });
      })
      .catch((error) => {
        if (active) setListState((current) => ({ ...current, loading: false, error: error?.message || "Unable to load invoices." }));
      });
    return () => { active = false; };
  }, [filters, page, reloadKey, tab]);

  const tabs = [
    { id: "platform", label: "Platform Billing" },
    { id: "business", label: "Business Invoices" },
    { id: "analytics", label: "Billing Analytics" },
  ];

  const updateDraft = (key, value) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const applyFilters = () => {
    if (tab === "analytics") {
      setAnalyticsState({ loading: true, error: "" });
    } else {
      setListState((current) => ({ ...current, loading: true, error: "" }));
    }
    setFilters({ ...draft });
    setPage(1);
  };

  const clearFilters = () => {
    if (tab === "analytics") {
      setAnalyticsState({ loading: true, error: "" });
    } else {
      setListState((current) => ({ ...current, loading: true, error: "" }));
    }
    setDraft(INITIAL_FILTERS);
    setFilters(INITIAL_FILTERS);
    setPage(1);
  };

  const changePage = (nextPage) => {
    setListState((current) => ({ ...current, loading: true, error: "" }));
    setPage(nextPage);
  };

  const refreshModule = () => {
    setSummaryLoading(true);
    setSummaryError("");
    setListState((current) => ({ ...current, loading: true, error: "" }));
    setAnalyticsState({ loading: true, error: "" });
    setReloadKey((key) => key + 1);
  };

  const openDetails = async (invoiceId) => {
    setDetailState({ invoice: null, loading: true, error: "", auditHistory: [] });
    setPdfError("");
    try {
      const response = tab === "platform"
        ? await getPlatformInvoice(invoiceId)
        : await getBusinessInvoice(invoiceId);
      if (!response?.success || !response.invoice) throw new Error("Invoice details were not available.");
      setDetailState({
        invoice: response.invoice,
        loading: false,
        error: "",
        auditHistory: response.auditHistory || [],
      });
    } catch (error) {
      setDetailState({ invoice: null, loading: false, error: error?.message || "Unable to load invoice details.", auditHistory: [] });
    }
  };

  const openPdf = async (invoiceId, preview) => {
    setPdfError("");
    const previewWindow = preview ? window.open("about:blank", "_blank") : null;
    if (previewWindow) previewWindow.opener = null;
    try {
      const blob = await downloadPlatformInvoicePdf(invoiceId, preview);
      const url = URL.createObjectURL(blob);
      if (preview) {
        if (!previewWindow) {
          URL.revokeObjectURL(url);
          throw new Error("Allow pop-ups to preview this invoice PDF.");
        }
        previewWindow.location.href = url;
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `${detailState.invoice?.invoiceNumber || "platform-invoice"}.pdf`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      previewWindow?.close();
      setPdfError(error?.message || "Unable to open the invoice PDF.");
    }
  };

  const platformSummaryCards = [
    ["Total Platform Invoices", summary?.platform?.totalInvoices ?? "—"],
    ["Paid Invoices", summary?.platform?.paidInvoices ?? "—"],
    ["Pending Invoices", "Not supported", "Platform invoices are created after verified payment."],
    ["Overdue Invoices", "Not supported", "The platform invoice model has no due date."],
    ["Partially Paid Invoices", "Not supported", "Platform invoices have no partial payment lifecycle."],
    ["Cancelled Invoices", "Not supported", "Platform invoices have no cancellation status."],
    ["Total Billed Amount", formatTotals(summary?.platform?.totalBilledByCurrency)],
    ["Total Paid Amount", formatTotals(summary?.platform?.totalPaidByCurrency)],
    ["Outstanding Amount", formatTotals(summary?.platform?.outstandingByCurrency, summary?.platform?.outstandingAvailable !== false)],
  ];
  const businessSummaryCards = [
    ["Total Business Invoices", summary?.business?.totalInvoices ?? "—"],
    ["Paid Invoices", summary?.business?.paidInvoices ?? "—"],
    ["Open Invoices", summary?.business?.pendingInvoices ?? "—", "Unpaid, not overdue, using the existing customer portal balance rules."],
    ["Overdue Invoices", summary?.business?.overdueInvoices ?? "—"],
    ["Partially Paid", summary?.business?.partiallyPaidInvoices ?? "—"],
    ["Cancelled Invoices", summary?.business?.cancelledInvoices ?? "—"],
    ["Total Billed Amount", formatTotals(summary?.business?.totalBilledByCurrency)],
    ["Total Paid Amount", formatTotals(summary?.business?.totalPaidByCurrency)],
    ["Outstanding Amount", formatTotals(summary?.business?.outstandingByCurrency)],
  ];

  const platform = tab === "platform";
  const emptyLabel = platform ? "No platform subscription invoices match these filters." : "No business invoices match these filters.";

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#E50914]">Platform finance</p>
          <h2 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Billing &amp; Invoices</h2>
          <p className={`mt-2 max-w-3xl text-sm leading-6 ${mutedClass(darkMode)}`}>
            SaaS subscription invoices and business customer invoices are shown separately and never combined.
          </p>
        </div>
        <button
          type="button"
          onClick={refreshModule}
          disabled={summaryLoading}
          className="inline-flex min-h-10 w-fit items-center gap-2 rounded-xl border border-slate-400/30 px-3 text-xs font-semibold disabled:opacity-60"
        >
          <RefreshCw size={15} className={summaryLoading ? "animate-spin" : ""} aria-hidden="true" />
          Refresh
        </button>
      </header>

      {summaryError && (
        <div className="flex flex-col gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400 sm:flex-row sm:items-center sm:justify-between" role="alert">
          <span>{summaryError}</span>
          <button type="button" onClick={() => { setSummaryLoading(true); setSummaryError(""); loadOverview(); }} className="min-h-9 rounded-lg border border-red-500/30 px-3 font-semibold">Retry overview</button>
        </div>
      )}

      {(tab === "platform" || tab === "analytics") && (
        <section aria-label="Platform billing overview" className="space-y-3">
          {tab === "analytics" && <h3 className="text-sm font-bold uppercase tracking-wide text-red-400">Alpha Auron Platform Billing</h3>}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {platformSummaryCards.map(([label, value, note]) => (
              <SummaryCard key={label} label={label} value={summaryLoading && !summary ? "Loading…" : value} note={note} darkMode={darkMode} />
            ))}
          </div>
        </section>
      )}
      {(tab === "business" || tab === "analytics") && (
        <section aria-label="Business invoice overview" className="space-y-3">
          {tab === "analytics" && <h3 className="text-sm font-bold uppercase tracking-wide text-red-400">Business Customer Invoices</h3>}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {businessSummaryCards.map(([label, value, note]) => (
              <SummaryCard key={label} label={label} value={summaryLoading && !summary ? "Loading…" : value} note={note} darkMode={darkMode} />
            ))}
          </div>
        </section>
      )}

      <div role="tablist" aria-label="Billing views" className="flex flex-wrap gap-2 border-b border-slate-400/20 pb-3">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => {
              setTab(item.id);
              setPage(1);
              if (item.id !== "analytics") {
                setFilters((current) => ({ ...current, planName: "", status: "" }));
                setDraft((current) => ({ ...current, planName: "", status: "" }));
              }
              if (item.id === "analytics") {
                setAnalyticsState({ loading: true, error: "" });
              } else {
                setListState((current) => ({ ...current, loading: true, error: "" }));
              }
            }}
            className={`min-h-10 rounded-xl px-4 text-xs font-bold ${tab === item.id ? "bg-[#E50914] text-white" : "border border-slate-400/20 hover:border-red-500/40"}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "analytics" ? (
        <section className="space-y-4" role="tabpanel" aria-label="Billing Analytics">
          <p className={`text-sm ${mutedClass(darkMode)}`}>
            Daily, monthly, and annual invoice and payment totals use invoice issue dates and canonical paid records, grouped by currency.
          </p>
          <form
            className="grid gap-3 rounded-2xl border border-slate-400/20 p-4 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              setAnalyticsState({ loading: true, error: "" });
              setFilters({ ...filters, dateFrom: draft.dateFrom, dateTo: draft.dateTo });
            }}
          >
            <label className="text-xs font-semibold">
              Date from
              <input type="date" className={`${inputClass(darkMode)} mt-1`} value={draft.dateFrom} onChange={(event) => updateDraft("dateFrom", event.target.value)} />
            </label>
            <label className="text-xs font-semibold">
              Date to
              <input type="date" className={`${inputClass(darkMode)} mt-1`} value={draft.dateTo} onChange={(event) => updateDraft("dateTo", event.target.value)} />
            </label>
            <button type="submit" className="min-h-10 self-end rounded-xl bg-[#E50914] px-4 text-xs font-bold text-white hover:bg-red-700">
              Apply date range
            </button>
          </form>
          {analyticsState.loading ? (
            <div className="grid gap-4 md:grid-cols-2" role="status" aria-label="Loading billing analytics">
              {[1, 2, 3, 4].map((item) => <div key={item} className="h-48 animate-pulse rounded-2xl bg-slate-400/10" />)}
            </div>
          ) : analyticsState.error ? (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
              {analyticsState.error}
              <button type="button" onClick={() => { setAnalyticsState({ loading: true, error: "" }); setReloadKey((key) => key + 1); }} className="ml-3 underline">Retry</button>
            </div>
          ) : analytics ? (
            <>
              <div className="grid gap-4 md:grid-cols-2">
                <PeriodTable title="Platform invoices · daily" rows={analytics.platform.billed.daily} darkMode={darkMode} />
                <PeriodTable title="Platform payments · daily" rows={analytics.platform.paid.daily} darkMode={darkMode} />
                <PeriodTable title="Business invoices · daily" rows={analytics.business.billed.daily} darkMode={darkMode} />
                <PeriodTable title="Business allocations · daily" rows={analytics.business.paid.daily} darkMode={darkMode} />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <PeriodTable title="Platform invoices · monthly" rows={analytics.platform.billed.monthly} darkMode={darkMode} />
                <PeriodTable title="Platform payments · monthly" rows={analytics.platform.paid.monthly} darkMode={darkMode} />
                <PeriodTable title="Business invoices · monthly" rows={analytics.business.billed.monthly} darkMode={darkMode} />
                <PeriodTable title="Business allocations · monthly" rows={analytics.business.paid.monthly} darkMode={darkMode} />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <PeriodTable title="Platform invoices · annual" rows={analytics.platform.billed.annual} darkMode={darkMode} />
                <PeriodTable title="Platform payments · annual" rows={analytics.platform.paid.annual} darkMode={darkMode} />
                <PeriodTable title="Business invoices · annual" rows={analytics.business.billed.annual} darkMode={darkMode} />
                <PeriodTable title="Business allocations · annual" rows={analytics.business.paid.annual} darkMode={darkMode} />
              </div>
            </>
          ) : null}
        </section>
      ) : (
        <section className="space-y-4" role="tabpanel" aria-label={platform ? "Platform Billing" : "Business Invoices"}>
          <InvoiceFilters
            tab={tab}
            draft={draft}
            onChange={updateDraft}
            onApply={applyFilters}
            onClear={clearFilters}
            options={options}
            darkMode={darkMode}
          />
          {listState.error && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
              <span>{listState.error}</span>
              <button type="button" onClick={() => { setListState((current) => ({ ...current, loading: true, error: "" })); setReloadKey((key) => key + 1); }} className="underline">Retry</button>
            </div>
          )}
          {pdfError && <p className="text-sm text-red-400" role="alert">{pdfError}</p>}
          <section className={`overflow-hidden rounded-2xl border ${themeClass(darkMode)}`}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-left text-xs">
                <thead className="bg-slate-500/10">
                  <tr>
                    <th className="p-3">Invoice</th>
                    <th className="p-3">Organisation</th>
                    <th className="p-3">{platform ? "Plan" : "Customer reference"}</th>
                    <th className="p-3">{platform ? "Period" : "Invoice / due date"}</th>
                    <th className="p-3">{platform ? "Payment status" : "Status"}</th>
                    <th className="p-3 text-right">Amount</th>
                    {!platform && <th className="p-3 text-right">Paid / outstanding</th>}
                    <th className="p-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {listState.loading ? (
                    Array.from({ length: 5 }, (_, index) => (
                      <tr key={index} className="border-t border-slate-400/10">
                        <td colSpan={platform ? 7 : 8} className="p-3">
                          <div className="h-5 animate-pulse rounded bg-slate-400/15" />
                        </td>
                      </tr>
                    ))
                  ) : listState.invoices.length ? listState.invoices.map((invoice) => (
                    <tr key={invoice.id} className="border-t border-slate-400/10 hover:bg-slate-500/[0.04]">
                      <td className="p-3">
                        <span className="block font-bold">{invoice.invoiceNumber}</span>
                        <span className={`mt-1 block text-[10px] ${mutedClass(darkMode)}`}>{invoice.id}</span>
                      </td>
                      <td className="p-3">
                        <span className="block font-semibold">{invoice.organisation?.name || "—"}</span>
                        <span className={`mt-1 block text-[10px] ${mutedClass(darkMode)}`}>{invoice.organisation?.id || ""}</span>
                      </td>
                      <td className="p-3">{platform ? invoice.planName : invoice.customerReference || "—"}</td>
                      <td className="p-3">
                        {platform
                          ? <>
                              <span className="block">{formatDate(invoice.billingPeriod?.start)} – {formatDate(invoice.billingPeriod?.end)}</span>
                              <span className={`mt-1 block ${mutedClass(darkMode)}`}>Issued {formatDate(invoice.invoiceDate)} · Paid {formatDate(invoice.paidAt)}</span>
                              <span className={`mt-1 block ${mutedClass(darkMode)}`}>Reference {invoice.paymentReference || "—"}</span>
                            </>
                          : <>{formatDate(invoice.invoiceDate)}<span className={`mt-1 block ${mutedClass(darkMode)}`}>Due {formatDate(invoice.dueDate)}</span></>}
                      </td>
                      <td className="p-3">
                        <span>{titleCase(invoice.status)}</span>
                        {!platform && invoice.balanceStatus !== invoice.status && (
                          <span className={`mt-1 block ${mutedClass(darkMode)}`}>Balance: {titleCase(invoice.balanceStatus)}</span>
                        )}
                      </td>
                      <td className="p-3 text-right font-semibold">{formatCurrency(platform ? invoice.amount : invoice.total, invoice.currency)}</td>
                      {!platform && (
                        <td className="p-3 text-right">
                          <span className="block">{formatCurrency(invoice.paidAmount, invoice.currency)}</span>
                          <span className={`mt-1 block ${mutedClass(darkMode)}`}>{formatCurrency(invoice.outstandingAmount, invoice.currency)} due</span>
                        </td>
                      )}
                      <td className="p-3 text-right">
                        <button type="button" onClick={() => openDetails(invoice.id)} className="rounded-lg border border-slate-400/30 px-3 py-2 font-semibold hover:border-red-500/40">
                          View
                        </button>
                      </td>
                    </tr>
                  )) : (
                    <tr><td colSpan={platform ? 7 : 8} className={`p-8 text-center ${mutedClass(darkMode)}`} role="status">{emptyLabel}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              pagination={listState.pagination}
              onPageChange={changePage}
              darkMode={darkMode}
              label={platform ? "Platform invoice pagination" : "Business invoice pagination"}
            />
          </section>
          {!platform && (
            <p className={`text-xs leading-5 ${mutedClass(darkMode)}`}>
              Business invoice status is the recorded CRM status. Balance status is calculated from posted same-currency receipt allocations and approved credits; customer names, email addresses, and phone numbers are not shown.
            </p>
          )}
        </section>
      )}

      <InvoiceDetails
        detail={detailState.invoice ? { invoice: detailState.invoice, auditHistory: detailState.auditHistory } : null}
        loading={detailState.loading}
        error={detailState.error}
        onClose={() => setDetailState({ invoice: null, loading: false, error: "", auditHistory: [] })}
        darkMode={darkMode}
        onPdf={openPdf}
      />
    </div>
  );
}
