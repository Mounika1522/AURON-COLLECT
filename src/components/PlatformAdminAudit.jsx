import React, { useEffect, useState } from "react";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Eye,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  getPlatformAuditEvent,
  getPlatformAuditEvents,
  getPlatformAuditFilterOptions,
  getPlatformAuditSummary,
} from "../services/platform-admin-audit";

const PAGE_SIZE = 25;
const EMPTY_FILTERS = {
  search: "",
  actor: "",
  action: "",
  entityReference: "",
  entityType: "",
  organisationId: "",
  actorRole: "",
  category: "",
  outcome: "",
  dateFrom: "",
  dateTo: "",
};

const classNames = (...values) => values.filter(Boolean).join(" ");

const formatDate = (value) => {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Not recorded"
    : new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
};

const inputClass = (darkMode) => classNames(
  "min-h-10 w-full rounded-xl border px-3 text-sm outline-none focus:border-red-500",
  darkMode
    ? "border-white/10 bg-[#0B1729] text-slate-100 placeholder:text-slate-500"
    : "border-slate-300 bg-white text-slate-900 placeholder:text-slate-400",
);

const surfaceClass = (darkMode) => darkMode
  ? "border-white/10 bg-[#102139]"
  : "border-slate-200 bg-white shadow-sm";

const mutedClass = (darkMode) => darkMode ? "text-slate-400" : "text-slate-500";

function SummaryCard({ label, value, icon: Icon, darkMode }) {
  return (
    <article className={`rounded-2xl border p-4 sm:p-5 ${surfaceClass(darkMode)}`}>
      <div className="flex items-center justify-between gap-3">
        <p className={`text-sm font-medium ${mutedClass(darkMode)}`}>{label}</p>
        <span className="rounded-xl bg-red-500/10 p-2 text-red-400">
          <Icon aria-hidden="true" size={17} />
        </span>
      </div>
      <p className="mt-3 text-2xl font-black">{value ?? "—"}</p>
    </article>
  );
}

function OutcomeBadge({ outcome }) {
  const style = outcome === "FAILURE"
    ? "bg-red-500/10 text-red-400"
    : outcome === "SUCCESS"
      ? "bg-emerald-500/10 text-emerald-500"
      : "bg-slate-500/10 text-slate-400";
  const label = outcome === "NOT_RECORDED"
    ? "Not recorded"
    : outcome === "FAILURE"
      ? "Failure (from action)"
      : "Success (from action)";
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${style}`}>
      {label}
    </span>
  );
}

function AuditDetails({ event, loading, error, onRetry, onClose, darkMode }) {
  if (!event && !loading && !error) return null;
  const details = event?.event;
  const metadata = details?.metadata || {};
  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-slate-950/60" role="presentation">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="audit-detail-title"
        className={`flex h-full w-full max-w-2xl flex-col overflow-y-auto border-l p-5 shadow-2xl sm:p-7 ${surfaceClass(darkMode)}`}
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">Read-only event</p>
            <h2 id="audit-detail-title" className="mt-2 text-xl font-black">Audit event details</h2>
          </div>
          <button
            type="button"
            className="rounded-lg border border-white/10 p-2"
            onClick={onClose}
            aria-label="Close audit event details"
          >
            <X size={17} aria-hidden="true" />
          </button>
        </header>

        {loading ? (
          <div className="mt-6 space-y-3" role="status" aria-label="Loading audit event details">
            {[1, 2, 3, 4].map((item) => (
              <div key={item} className="h-12 animate-pulse rounded-xl bg-slate-500/10" />
            ))}
          </div>
        ) : error ? (
          <div className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4" role="alert">
            <p className="text-sm">{error}</p>
            <button type="button" className="mt-3 text-sm font-bold text-red-400" onClick={onRetry}>
              Retry
            </button>
          </div>
        ) : details ? (
          <div className="mt-6 space-y-5">
            <div className={`rounded-xl border p-4 ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
              <p className={`text-xs ${mutedClass(darkMode)}`}>Event ID</p>
              <p className="mt-1 break-all font-mono text-xs">{details.id}</p>
            </div>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Detail label="Timestamp" value={formatDate(details.createdAt)} darkMode={darkMode} />
              <Detail label="Source / module" value={details.sourceLabel} darkMode={darkMode} />
              <Detail label="Actor" value={details.actorName} darkMode={darkMode} />
              <Detail label="Actor email" value={details.actorEmail || "Not recorded"} darkMode={darkMode} />
              <Detail
                label="Actor role"
                value={`${details.actorRole || "Not recorded"}${details.actorRoleIsCurrent ? " (current profile)" : ""}`}
                darkMode={darkMode}
              />
              <Detail label="Organisation" value={details.organisation?.name || "Not applicable / not recorded"} darkMode={darkMode} />
              <Detail label="Action" value={details.action} darkMode={darkMode} />
              <Detail label="Outcome" value={<OutcomeBadge outcome={details.outcome} />} darkMode={darkMode} />
              <Detail label="Entity type" value={details.entityType} darkMode={darkMode} />
              <Detail label="Entity reference" value={details.entityReference || "Not recorded"} darkMode={darkMode} />
            </dl>
            <section>
              <h3 className="text-sm font-bold">Safe metadata</h3>
              {Object.keys(metadata).length ? (
                <dl className={`mt-3 divide-y rounded-xl border px-4 ${darkMode ? "divide-white/10 border-white/10" : "divide-slate-200 border-slate-200"}`}>
                  {Object.entries(metadata).map(([key, value]) => (
                    <div key={key} className="flex flex-col gap-1 py-3 sm:flex-row sm:justify-between sm:gap-4">
                      <dt className={`text-xs font-semibold ${mutedClass(darkMode)}`}>{key}</dt>
                      <dd className="break-all text-sm">
                        {Array.isArray(value) ? value.join(", ") : String(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className={`mt-2 text-sm ${mutedClass(darkMode)}`}>No safe metadata is recorded for this event.</p>
              )}
            </section>
            <section className={`rounded-xl border p-4 ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
              <h3 className="text-sm font-bold">Request context</h3>
              <p className={`mt-1 text-sm ${mutedClass(darkMode)}`}>
                IP address, user agent, and request identifiers are not stored in these audit records.
              </p>
            </section>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function Detail({ label, value, darkMode }) {
  return (
    <div className={`min-w-0 rounded-xl border p-3 ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
      <dt className={`text-xs ${mutedClass(darkMode)}`}>{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium">{value}</dd>
    </div>
  );
}

export default function PlatformAdminAudit({ darkMode = true }) {
  const [summary, setSummary] = useState(null);
  const [filterOptions, setFilterOptions] = useState(null);
  const [events, setEvents] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [summaryError, setSummaryError] = useState("");
  const [optionsError, setOptionsError] = useState("");
  const [listError, setListError] = useState("");
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState("");
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailRetry, setDetailRetry] = useState(0);

  useEffect(() => {
    let active = true;
    getPlatformAuditSummary()
      .then((response) => {
        if (!active) return;
        if (response.success) {
          setSummary(response.summary);
        } else {
          setSummary(null);
          setSummaryError("The audit service returned an invalid summary.");
        }
      })
      .catch((error) => {
        if (active) {
          setSummary(null);
          setSummaryError(error.message || "Unable to load audit summary.");
        }
      })
      .finally(() => {
        if (active) setLoadingSummary(false);
      });
    return () => { active = false; };
  }, [refreshKey]);

  useEffect(() => {
    let active = true;
    getPlatformAuditFilterOptions()
      .then((response) => {
        if (!active) return;
        if (response.success) {
          setFilterOptions(response.filterOptions);
        } else {
          setFilterOptions(null);
          setOptionsError("The audit service returned invalid filter options.");
        }
      })
      .catch((error) => {
        if (active) {
          setFilterOptions(null);
          setOptionsError(error.message || "Unable to load audit filters.");
        }
      })
      .finally(() => {
        if (active) setLoadingOptions(false);
      });
    return () => { active = false; };
  }, [refreshKey]);

  useEffect(() => {
    let active = true;
    getPlatformAuditEvents({ ...filters, page, pageSize: PAGE_SIZE })
      .then((response) => {
        if (!active) return;
        if (response.success) {
          setEvents(response.events || []);
          setPagination(response.pagination || null);
        } else {
          setEvents([]);
          setPagination(null);
          setListError("The audit service returned an invalid response.");
        }
      })
      .catch((error) => {
        if (active) {
          setEvents([]);
          setPagination(null);
          setListError(error.message || "Unable to load audit events.");
        }
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });
    return () => { active = false; };
  }, [filters, page, refreshKey]);

  useEffect(() => {
    if (!selectedId) return undefined;
    let active = true;
    getPlatformAuditEvent(selectedId)
      .then((response) => {
        if (!active) return;
        if (response.success) {
          setDetail(response);
        } else {
          setDetailError("The audit service returned an invalid event.");
        }
      })
      .catch((error) => {
        if (active) setDetailError(error.message || "Unable to load audit event details.");
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => { active = false; };
  }, [selectedId, detailRetry]);

  const applyFilters = (event) => {
    event.preventDefault();
    setLoadingList(true);
    setListError("");
    setPage(1);
    setFilters(Object.fromEntries(
      Object.entries(draft).map(([key, value]) => [key, value.trim()]),
    ));
  };

  const clearFilters = () => {
    setLoadingList(true);
    setListError("");
    setDraft(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const updateDraft = (key) => (event) => {
    setDraft((current) => ({ ...current, [key]: event.target.value }));
  };

  const refreshAll = () => {
    setLoadingSummary(true);
    setLoadingOptions(true);
    setLoadingList(true);
    setSummaryError("");
    setOptionsError("");
    setListError("");
    setRefreshKey((current) => current + 1);
  };
  const openDetails = (eventId) => {
    setLoadingDetail(true);
    setDetailError("");
    setDetail(null);
    setSelectedId(eventId);
  };
  const retryDetail = () => {
    setLoadingDetail(true);
    setDetailError("");
    setDetailRetry((current) => current + 1);
  };
  const summaryValue = (value) => loadingSummary ? "…" : summary?.[value] ?? "—";

  return (
    <div className={classNames("space-y-6", darkMode ? "text-slate-100" : "text-slate-900")}>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-red-400">Platform monitoring</p>
          <h2 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Global Audit Logs</h2>
          <p className={`mt-2 max-w-3xl text-sm ${mutedClass(darkMode)}`}>
            Read-only view of persisted Platform Admin and organisation audit events. Historical records cannot be changed here.
          </p>
        </div>
        <button
          type="button"
          className={`inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-xl border px-3 text-sm font-semibold hover:bg-white/5 sm:self-auto ${darkMode ? "border-white/10" : "border-slate-300"}`}
          onClick={refreshAll}
          aria-label="Refresh audit logs"
        >
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </button>
      </header>

      {summaryError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm" role="alert">
          {summaryError}
          <button type="button" className="ml-3 font-bold text-red-400" onClick={refreshAll}>Retry</button>
        </div>
      )}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Audit activity summary">
        <SummaryCard label="Total persisted events" value={summaryValue("totalEvents")} icon={ShieldCheck} darkMode={darkMode} />
        <SummaryCard label="Platform Admin events" value={summaryValue("platformAdminEvents")} icon={Activity} darkMode={darkMode} />
        <SummaryCard label="Organisation events" value={summaryValue("organisationEvents")} icon={Eye} darkMode={darkMode} />
        <SummaryCard label="Events in last 24 hours" value={summaryValue("last24Hours")} icon={Clock3} darkMode={darkMode} />
      </section>

      {optionsError && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm" role="alert">
          {optionsError}
          <button type="button" className="ml-3 font-bold" onClick={refreshAll}>Retry filters</button>
        </div>
      )}
      <form className={`grid gap-3 rounded-2xl border p-4 sm:grid-cols-2 xl:grid-cols-4 ${surfaceClass(darkMode)}`} onSubmit={applyFilters}>
        <label className="sm:col-span-2">
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Search actor, action, or entity reference</span>
          <span className="relative block">
            <Search size={15} className={`absolute left-3 top-1/2 -translate-y-1/2 ${mutedClass(darkMode)}`} aria-hidden="true" />
            <input className={`${inputClass(darkMode)} pl-9`} value={draft.search} onChange={updateDraft("search")} maxLength={120} />
          </span>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Actor</span>
          <input className={inputClass(darkMode)} value={draft.actor} onChange={updateDraft("actor")} maxLength={120} />
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Action</span>
          <input className={inputClass(darkMode)} value={draft.action} onChange={updateDraft("action")} maxLength={120} />
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Entity reference</span>
          <input className={inputClass(darkMode)} value={draft.entityReference} onChange={updateDraft("entityReference")} maxLength={128} />
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Organisation</span>
          <select className={inputClass(darkMode)} value={draft.organisationId} onChange={updateDraft("organisationId")} disabled={loadingOptions}>
            <option value="">All organisations</option>
            {(filterOptions?.organisations || []).map((organisation) => (
              <option key={organisation.id} value={organisation.id}>{organisation.name}</option>
            ))}
          </select>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Actor role (current)</span>
          <select className={inputClass(darkMode)} value={draft.actorRole} onChange={updateDraft("actorRole")} disabled={loadingOptions}>
            <option value="">All roles</option>
            {(filterOptions?.actorRoles || []).map((role) => <option key={role} value={role}>{role}</option>)}
            <option value="SYSTEM">SYSTEM</option>
          </select>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Event category</span>
          <select className={inputClass(darkMode)} value={draft.category} onChange={updateDraft("category")} disabled={loadingOptions}>
            <option value="">All recorded categories</option>
            {(filterOptions?.categories || []).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Outcome</span>
          <select className={inputClass(darkMode)} value={draft.outcome} onChange={updateDraft("outcome")} disabled={loadingOptions}>
            <option value="">All outcomes</option>
            {(filterOptions?.outcomes || []).map((outcome) => <option key={outcome} value={outcome}>{outcome.replaceAll("_", " ")}</option>)}
          </select>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Entity type</span>
          <select className={inputClass(darkMode)} value={draft.entityType} onChange={updateDraft("entityType")} disabled={loadingOptions}>
            <option value="">All entity types</option>
            {(filterOptions?.entityTypes || []).map((entityType) => <option key={entityType} value={entityType}>{entityType}</option>)}
          </select>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>From date</span>
          <input type="date" className={inputClass(darkMode)} value={draft.dateFrom} onChange={updateDraft("dateFrom")} />
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>To date</span>
          <input type="date" className={inputClass(darkMode)} value={draft.dateTo} onChange={updateDraft("dateTo")} />
        </label>
        <div className="flex flex-wrap items-end gap-2 xl:col-span-4">
          <button type="submit" className="min-h-10 rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white hover:bg-red-600">Apply filters</button>
          <button type="button" className={`min-h-10 rounded-xl border px-4 text-sm font-semibold ${darkMode ? "border-white/10" : "border-slate-300"}`} onClick={clearFilters}>Clear</button>
        </div>
      </form>

      {listError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm" role="alert">
          {listError}
          <button type="button" className="ml-3 font-bold text-red-400" onClick={refreshAll}>Retry</button>
        </div>
      )}
      <section className={`overflow-hidden rounded-2xl border ${surfaceClass(darkMode)}`} aria-label="Global audit events">
        {loadingList ? (
          <div className="space-y-3 p-5" role="status" aria-label="Loading audit events">
            {[1, 2, 3, 4, 5].map((row) => <div key={row} className="h-12 animate-pulse rounded-lg bg-slate-500/10" />)}
          </div>
        ) : events.length === 0 ? (
          <p className={`p-8 text-center text-sm ${mutedClass(darkMode)}`} role="status">
            {listError ? "Audit events could not be loaded." : "No persisted audit events match these filters."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] border-collapse text-left text-sm">
              <thead className={darkMode ? "bg-[#0B1729] text-slate-400" : "bg-slate-50 text-slate-500"}>
                <tr>
                  {["Timestamp", "Actor", "Role", "Organisation", "Action / category", "Entity", "Outcome", "Source"].map((heading) => (
                    <th key={heading} scope="col" className="px-4 py-3 text-xs font-bold uppercase tracking-wide">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody className={darkMode ? "divide-y divide-white/5" : "divide-y divide-slate-100"}>
                {events.map((event) => (
                  <tr key={event.id} className={darkMode ? "hover:bg-white/[0.03]" : "hover:bg-slate-50"}>
                    <td className="whitespace-nowrap px-4 py-3 text-xs">{formatDate(event.createdAt)}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{event.actorName || "Unavailable"}</p>
                      {event.actorEmail && <p className={`mt-1 text-xs ${mutedClass(darkMode)}`}>{event.actorEmail}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {event.actorRole || "Not recorded"}
                      {event.actorRoleIsCurrent && <span className={`mt-1 block ${mutedClass(darkMode)}`}>Current profile</span>}
                    </td>
                    <td className="px-4 py-3">{event.organisation?.name || "—"}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{event.action}</p>
                      <p className={`mt-1 text-xs ${mutedClass(darkMode)}`}>{event.categoryLabel}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p>{event.entityType}</p>
                      <p className={`mt-1 max-w-36 truncate font-mono text-xs ${mutedClass(darkMode)}`} title={event.entityReference || ""}>{event.entityReference || "—"}</p>
                    </td>
                    <td className="px-4 py-3"><OutcomeBadge outcome={event.outcome} /></td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        className="text-left font-semibold text-red-400 hover:underline"
                        onClick={() => openDetails(event.id)}
                        aria-label={`View audit event ${event.id}`}
                      >
                        {event.sourceLabel}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pagination && pagination.total > 0 && (
          <nav className={`flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 ${darkMode ? "border-white/10" : "border-slate-200"}`} aria-label="Audit log pagination">
            <p className={`text-xs ${mutedClass(darkMode)}`}>
              Page {pagination.page} of {pagination.totalPages} · {pagination.total} events
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/10 px-3 text-xs font-semibold disabled:opacity-40"
                disabled={page <= 1 || loadingList}
                onClick={() => {
                  setLoadingList(true);
                  setListError("");
                  setPage((value) => Math.max(1, value - 1));
                }}
              >
                <ChevronLeft size={14} aria-hidden="true" /> Previous
              </button>
              <button
                type="button"
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/10 px-3 text-xs font-semibold disabled:opacity-40"
                disabled={page >= pagination.totalPages || loadingList}
                onClick={() => {
                  setLoadingList(true);
                  setListError("");
                  setPage((value) => value + 1);
                }}
              >
                Next <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
          </nav>
        )}
      </section>

      <AuditDetails
        event={detail}
        loading={loadingDetail}
        error={detailError}
        onRetry={retryDetail}
        onClose={() => {
          setSelectedId("");
          setDetail(null);
          setDetailError("");
        }}
        darkMode={darkMode}
      />
    </div>
  );
}
