import React, { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Download,
  RefreshCw,
  BarChart3,
  CircleDollarSign,
  Users,
} from "lucide-react";
import {
  exportPlatformAdminReport,
  getPlatformAdminReport,
  getPlatformAdminReportFilterOptions,
} from "../services/platform-admin-reports.js";

const PAGE_SIZE = 25;
const CATEGORY_OPTIONS = [
  ["organisations", "Organisation Reports"],
  ["business-users", "Business User Reports"],
  ["subscriptions", "Subscription Reports"],
  ["platform-revenue", "Platform Revenue Reports"],
  ["business-collections", "Business Collection Reports"],
  ["billing", "Billing Reports"],
  ["growth", "Growth Reports"],
];
const CHART_COLORS = ["#E50914", "#1D4ED8", "#0F766E", "#D97706", "#7C3AED", "#64748B"];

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

const EMPTY_FILTERS = {
  dateFrom: "",
  dateTo: "",
  organisationId: "",
  planId: "",
  status: "",
  currency: "",
  billingCycle: "",
};

const titleCase = (value) =>
  String(value || "")
    .toLowerCase()
    .split(/[_\s]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(date);
};

const chartValueKey = (data) =>
  data?.[0]?.count !== undefined
    ? "count"
    : data?.[0]?.value !== undefined
      ? "value"
      : "amount";

function SummaryCard({ item, darkMode }) {
  const Icon = /revenue|collection|billed|paid|outstanding/i.test(item.label)
    ? CircleDollarSign
    : /user|account/i.test(item.label)
      ? Users
      : BarChart3;
  return (
    <article className={`rounded-2xl border p-4 ${themeClass(darkMode)}`}>
      <div className="flex items-start justify-between gap-3">
        <p className={`text-xs font-semibold ${mutedClass(darkMode)}`}>{item.label}</p>
        <span className="rounded-lg bg-red-500/10 p-2 text-red-400">
          <Icon size={16} aria-hidden="true" />
        </span>
      </div>
      <p className="mt-3 break-words text-xl font-black">{item.value ?? "—"}</p>
      {item.currency && (
        <p className={`mt-1 text-[11px] ${mutedClass(darkMode)}`}>{item.currency}</p>
      )}
    </article>
  );
}

function ChartCard({ chart, darkMode }) {
  const data = chart.data || [];
  const valueKey = chartValueKey(data);
  const foreground = darkMode ? "#CBD5E1" : "#475569";
  const grid = darkMode ? "#334155" : "#E2E8F0";
  return (
    <section className={`min-w-0 rounded-2xl border p-4 sm:p-5 ${themeClass(darkMode)}`}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <h3 className="text-sm font-bold">{chart.title}</h3>
        {chart.currency && (
          <span className="rounded-full bg-red-500/10 px-2.5 py-1 text-[10px] font-bold text-red-500">
            {chart.currency}
          </span>
        )}
      </div>
      {!data.length ? (
        <p className={`grid min-h-48 place-items-center text-center text-sm ${mutedClass(darkMode)}`} role="status">
          No records are available for this chart in the selected range.
        </p>
      ) : chart.type === "donut" ? (
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Tooltip />
              <Legend />
              <Pie data={data} dataKey="value" nameKey="label" innerRadius={48} outerRadius={78} paddingAngle={3}>
                {data.map((item, index) => (
                  <Cell key={`${item.label}-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
        </div>
      ) : chart.type === "line" ? (
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
              <CartesianGrid stroke={grid} strokeDasharray="3 3" />
              <XAxis dataKey="period" stroke={foreground} tick={{ fontSize: 10 }} />
              <YAxis stroke={foreground} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Line type="monotone" dataKey={valueKey} stroke="#E50914" strokeWidth={2.5} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 12, bottom: 34, left: 0 }}>
              <CartesianGrid stroke={grid} strokeDasharray="3 3" />
              <XAxis dataKey="label" stroke={foreground} tick={{ fontSize: 9 }} interval={0} angle={-18} textAnchor="end" />
              <YAxis stroke={foreground} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Bar dataKey={valueKey} fill="#E50914" radius={[5, 5, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

function ReportTable({ table, darkMode, onPageChange, loading }) {
  const pagination = table.pagination;
  return (
    <section className={`overflow-hidden rounded-2xl border ${themeClass(darkMode)}`}>
      <div className="border-b border-slate-400/20 px-4 py-4">
        <h3 className="font-bold">{table.title}</h3>
        <p className={`mt-1 text-xs ${mutedClass(darkMode)}`}>
          {pagination?.total ?? table.rows.length} records · values reflect persisted records only
        </p>
      </div>
      {loading ? (
        <div className="space-y-3 p-4" aria-label="Loading report records">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className={`h-9 animate-pulse rounded-lg ${darkMode ? "bg-white/5" : "bg-slate-100"}`} />
          ))}
        </div>
      ) : table.rows.length ? (
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-xs">
            <thead className={darkMode ? "bg-white/[0.04] text-slate-300" : "bg-slate-50 text-slate-600"}>
              <tr>
                {table.columns.map((item) => (
                  <th key={item.key} scope="col" className="whitespace-nowrap px-4 py-3 font-bold">{item.label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/10">
              {table.rows.map((row, index) => (
                <tr key={`${table.key}-${index}`} className={darkMode ? "hover:bg-white/[0.03]" : "hover:bg-slate-50"}>
                  {table.columns.map((item) => {
                    const value = row[item.key];
                    const cell = item.key.toLowerCase().includes("date") ||
                      item.key.toLowerCase().includes("renewal") ||
                      item.key.toLowerCase() === "createdat"
                      ? formatDate(value)
                      : value === null || value === undefined || value === ""
                        ? "—"
                        : item.key === "status" || item.key === "balanceStatus" || item.key === "billingCycle"
                          ? titleCase(value)
                          : String(value);
                    return (
                      <td key={item.key} className="max-w-72 px-4 py-3 align-top">
                        <span className="block truncate" title={cell}>{cell}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={`p-8 text-center text-sm ${mutedClass(darkMode)}`} role="status">
          No report records match the selected filters.
        </p>
      )}
      {pagination && pagination.totalPages > 1 && (
        <nav className="flex items-center justify-between border-t border-slate-400/20 px-4 py-3" aria-label={`${table.title} pagination`}>
          <p className={`text-xs ${mutedClass(darkMode)}`}>
            Page {pagination.page} of {pagination.totalPages}
          </p>
          <div className="flex gap-2">
            <button type="button" className="rounded-lg border border-slate-400/30 px-3 py-2 text-xs disabled:opacity-40" disabled={pagination.page <= 1} onClick={() => onPageChange(pagination.page - 1)}>
              Previous
            </button>
            <button type="button" className="rounded-lg border border-slate-400/30 px-3 py-2 text-xs disabled:opacity-40" disabled={pagination.page >= pagination.totalPages} onClick={() => onPageChange(pagination.page + 1)}>
              Next
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}

export default function PlatformAdminReports({ darkMode = true }) {
  const [category, setCategory] = useState("organisations");
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [filterOptions, setFilterOptions] = useState(null);
  const [report, setReport] = useState(null);
  const [page, setPage] = useState(1);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState("");
  const [reportLoading, setReportLoading] = useState(true);
  const [reportError, setReportError] = useState("");
  const [exportLoading, setExportLoading] = useState(false);
  const [exportError, setExportError] = useState("");
  const [exportSuccess, setExportSuccess] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    getPlatformAdminReportFilterOptions()
      .then((response) => {
        if (active) setFilterOptions(response.filterOptions || null);
      })
      .catch((error) => {
        if (active) setOptionsError(error.message || "Unable to load report filters.");
      })
      .finally(() => {
        if (active) setOptionsLoading(false);
      });
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    let active = true;
    getPlatformAdminReport({
      category,
      ...filters,
      page,
      pageSize: PAGE_SIZE,
    })
      .then((response) => {
        if (active) setReport(response.report || null);
      })
      .catch((error) => {
        if (active) setReportError(error.message || "Unable to load this report.");
      })
      .finally(() => {
        if (active) setReportLoading(false);
      });
    return () => { active = false; };
  }, [category, filters, page, retry]);

  const updateDraft = (field, value) =>
    setDraft((current) => ({ ...current, [field]: value }));

  const applyFilters = (event) => {
    event.preventDefault();
    setFilters({ ...draft });
    setPage(1);
    setReportLoading(true);
    setReportError("");
    setExportError("");
    setExportSuccess("");
  };

  const changeCategory = (nextCategory) => {
    setCategory(nextCategory);
    const resetCategoryFilters = {
      ...draft,
      status: "",
      planId: "",
      currency: "",
      billingCycle: "",
    };
    setDraft(resetCategoryFilters);
    setFilters(resetCategoryFilters);
    setPage(1);
    setReportLoading(true);
    setReportError("");
    setExportError("");
    setExportSuccess("");
  };

  const refresh = () => {
    setReportLoading(true);
    setReportError("");
    setOptionsError("");
    setOptionsLoading(true);
    setRetry((value) => value + 1);
  };

  const downloadCsv = async () => {
    setExportLoading(true);
    setExportError("");
    setExportSuccess("");
    try {
      const result = await exportPlatformAdminReport({ category, ...filters });
      const blob = new Blob([result.csv || ""], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.filename || `platform-${category}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setExportSuccess("Filtered report CSV downloaded.");
    } catch (error) {
      setExportError(error.message || "Unable to export this report.");
    } finally {
      setExportLoading(false);
    }
  };

  const applyPage = (nextPage) => {
    setPage(nextPage);
    setReportLoading(true);
    setReportError("");
  };

  const activeStatuses = filterOptions?.statuses?.[category] || [];
  const showPlan = ["subscriptions", "platform-revenue", "billing"].includes(category);
  const showCurrency = ["subscriptions", "platform-revenue", "business-collections", "billing"].includes(category);
  const showBillingCycle = ["subscriptions", "platform-revenue", "billing"].includes(category);
  const showOrganisation = true;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#E50914]">Platform module</p>
          <h2 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Platform Reports &amp; Analytics</h2>
          <p className={`mt-2 max-w-3xl text-sm leading-6 ${mutedClass(darkMode)}`}>
            Reports are generated from persisted platform and business records. SaaS revenue and CRM collections remain separate, with currencies never combined.
          </p>
        </div>
        <button type="button" onClick={refresh} disabled={reportLoading || optionsLoading} className="inline-flex min-h-10 items-center gap-2 self-start rounded-xl border border-slate-300/30 px-3 py-2 text-xs font-semibold disabled:opacity-50 sm:self-auto">
          <RefreshCw size={15} aria-hidden="true" className={reportLoading ? "animate-spin" : ""} /> Refresh
        </button>
      </header>

      <div className="flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Report categories">
        {CATEGORY_OPTIONS.map(([id, label]) => (
          <button key={id} id={`report-tab-${id}`} type="button" role="tab" aria-selected={category === id} aria-controls="platform-report-panel" onClick={() => changeCategory(id)} className={`min-h-10 shrink-0 rounded-xl px-4 text-xs font-bold ${category === id ? "bg-[#E50914] text-white" : "border border-slate-300/30"}`}>
            {label}
          </button>
        ))}
      </div>

      <form onSubmit={applyFilters} className={`grid gap-3 rounded-2xl border p-4 sm:grid-cols-2 xl:grid-cols-4 ${themeClass(darkMode)}`}>
        <label className="text-xs font-semibold">
          Date from
          <input aria-label="Report date from" type="date" value={draft.dateFrom} onChange={(event) => updateDraft("dateFrom", event.target.value)} className={`${inputClass(darkMode)} mt-1`} />
        </label>
        <label className="text-xs font-semibold">
          Date to
          <input aria-label="Report date to" type="date" value={draft.dateTo} onChange={(event) => updateDraft("dateTo", event.target.value)} className={`${inputClass(darkMode)} mt-1`} />
        </label>
        {showOrganisation && (
          <label className="text-xs font-semibold">
            Organisation
            <select aria-label="Report organisation" value={draft.organisationId} onChange={(event) => updateDraft("organisationId", event.target.value)} className={`${inputClass(darkMode)} mt-1`}>
              <option value="">All organisations</option>
              {(filterOptions?.organisations || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        )}
        {showPlan && (
          <label className="text-xs font-semibold">
            Subscription plan
            <select aria-label="Report plan" value={draft.planId} onChange={(event) => updateDraft("planId", event.target.value)} className={`${inputClass(darkMode)} mt-1`}>
              <option value="">All plans</option>
              {(filterOptions?.plans || []).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.code}</option>)}
            </select>
          </label>
        )}
        {activeStatuses.length > 0 && (
          <label className="text-xs font-semibold">
            Account / record status
            <select aria-label="Report status" value={draft.status} onChange={(event) => updateDraft("status", event.target.value)} className={`${inputClass(darkMode)} mt-1`}>
              <option value="">All statuses</option>
              {activeStatuses.map((status) => <option key={status} value={status}>{titleCase(status)}</option>)}
            </select>
          </label>
        )}
        {showCurrency && (
          <label className="text-xs font-semibold">
            Currency
            <select aria-label="Report currency" value={draft.currency} onChange={(event) => updateDraft("currency", event.target.value)} className={`${inputClass(darkMode)} mt-1`}>
              <option value="">All currencies</option>
              {(filterOptions?.currencies || []).map((currency) => <option key={currency} value={currency}>{currency}</option>)}
            </select>
          </label>
        )}
        {showBillingCycle && (
          <label className="text-xs font-semibold">
            Billing cycle
            <select aria-label="Report billing cycle" value={draft.billingCycle} onChange={(event) => updateDraft("billingCycle", event.target.value)} className={`${inputClass(darkMode)} mt-1`}>
              <option value="">All billing cycles</option>
              {(filterOptions?.billingCycles || []).map((cycle) => <option key={cycle} value={cycle}>{titleCase(cycle)}</option>)}
            </select>
          </label>
        )}
        <div className="flex items-end gap-2">
          <button type="submit" className="min-h-10 rounded-xl bg-[#E50914] px-4 text-xs font-bold text-white">Apply filters</button>
          <button type="button" className="min-h-10 rounded-xl border border-slate-400/30 px-4 text-xs font-semibold" onClick={() => {
            setDraft(EMPTY_FILTERS);
            setFilters(EMPTY_FILTERS);
            setPage(1);
            setReportLoading(true);
            setReportError("");
          }}>Clear</button>
        </div>
      </form>

      {category === "billing" && (
        <p className={`text-xs ${mutedClass(darkMode)}`}>
          Plan and billing-cycle filters apply to SaaS invoices. CRM invoices are not plan-based.
        </p>
      )}

      {optionsError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
          {optionsError}
          <button type="button" onClick={refresh} className="ml-3 font-bold underline">Retry</button>
        </div>
      )}
      {reportError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
          {reportError}
          <button type="button" onClick={refresh} className="ml-3 font-bold underline">Retry</button>
        </div>
      )}
      {exportError && <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400" role="alert">{exportError}</p>}
      {exportSuccess && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-500" role="status">{exportSuccess}</p>}

      <section id="platform-report-panel" role="tabpanel" aria-labelledby={`report-tab-${category}`} className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-black">{report?.title || CATEGORY_OPTIONS.find(([id]) => id === category)?.[1]}</h3>
            {report?.generatedAt && (
              <p className={`mt-1 text-xs ${mutedClass(darkMode)}`}>Generated {formatDate(report.generatedAt)}</p>
            )}
          </div>
          <button type="button" onClick={downloadCsv} disabled={reportLoading || exportLoading || !report} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-300/30 px-4 text-xs font-bold disabled:opacity-50">
            <Download size={15} aria-hidden="true" /> {exportLoading ? "Preparing CSV…" : "Export filtered CSV"}
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {reportLoading && !report
            ? Array.from({ length: 4 }, (_, index) => <div key={index} className={`h-28 animate-pulse rounded-2xl border ${darkMode ? "border-white/10 bg-[#102139]" : "border-slate-200 bg-white"}`} aria-label="Loading report summary" />)
            : (report?.summary || []).map((item) => <SummaryCard key={`${item.label}-${item.currency || ""}`} item={item} darkMode={darkMode} />)}
        </div>

        {reportLoading && !report ? (
          <div className={`grid gap-4 xl:grid-cols-2 ${themeClass(darkMode)}`} aria-label="Loading report charts">
            <div className={`h-72 animate-pulse rounded-2xl border ${darkMode ? "border-white/10 bg-[#102139]" : "border-slate-200 bg-white"}`} />
            <div className={`h-72 animate-pulse rounded-2xl border ${darkMode ? "border-white/10 bg-[#102139]" : "border-slate-200 bg-white"}`} />
          </div>
        ) : report?.charts?.length ? (
          <div className="grid gap-4 xl:grid-cols-2">
            {report.charts.map((chart) => <ChartCard key={chart.key} chart={chart} darkMode={darkMode} />)}
          </div>
        ) : !reportLoading && report && (
          <p className={`rounded-2xl border border-dashed p-8 text-center text-sm ${mutedClass(darkMode)}`} role="status">
            No chartable records are available for this report and filter selection.
          </p>
        )}

        <div className="space-y-4">
          {(report?.tables || []).map((table) => (
            <ReportTable key={table.key} table={table} darkMode={darkMode} onPageChange={applyPage} loading={reportLoading} />
          ))}
        </div>
      </section>
    </div>
  );
}
