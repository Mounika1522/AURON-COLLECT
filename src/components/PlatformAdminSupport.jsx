import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock3,
  LifeBuoy,
  MessageSquareText,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Users,
} from "lucide-react";
import { apiRequest } from "../services/api";

const CATEGORY_OPTIONS = [
  ["TECHNICAL_SUPPORT", "Technical Support"],
  ["BILLING_SUBSCRIPTION", "Billing & Subscription"],
  ["PAYMENT_ISSUES", "Payment Issues"],
  ["INVOICE_ISSUES", "Invoice Issues"],
  ["ACCOUNT_ACCESS", "Account Access"],
  ["FEATURE_REQUEST", "Feature Requests"],
  ["OTHER", "Other"],
];
const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"];
const STATUSES = ["OPEN", "IN_PROGRESS", "WAITING_FOR_BUSINESS", "RESOLVED", "CLOSED"];
const STATUS_LABELS = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  WAITING_FOR_BUSINESS: "Waiting for business",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};
const TRANSITIONS = {
  OPEN: ["IN_PROGRESS", "WAITING_FOR_BUSINESS", "RESOLVED", "CLOSED"],
  IN_PROGRESS: ["OPEN", "WAITING_FOR_BUSINESS", "RESOLVED", "CLOSED"],
  WAITING_FOR_BUSINESS: ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"],
  RESOLVED: ["OPEN", "IN_PROGRESS", "CLOSED"],
  CLOSED: [],
};
const VIEWS = [
  ["overview", "Support Overview"],
  ["all", "All Tickets"],
  ["unassigned", "Unassigned"],
  ["high-priority", "High Priority"],
  ["assigned-to-me", "Assigned to Me"],
  ["resolved", "Resolved"],
];
const EMPTY_FILTERS = {
  search: "",
  organisationId: "",
  requesterId: "",
  category: "",
  priority: "",
  status: "",
  assignedAdminId: "",
  createdFrom: "",
  createdTo: "",
  updatedFrom: "",
  updatedTo: "",
};

const queryString = (values) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== "") query.set(key, value);
  }
  const encoded = query.toString();
  return encoded ? `?${encoded}` : "";
};

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      }).format(date);
};

const titleCase = (value) =>
  String(value || "")
    .toLowerCase()
    .split(/[_\s]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const activityDescription = (activity) => {
  const metadata = activity.metadata || {};
  if (activity.action === "STATUS_CHANGED") {
    return `Status: ${titleCase(metadata.from)} → ${titleCase(metadata.to)}`;
  }
  if (activity.action === "ASSIGNMENT_CHANGED") {
    return `Assignment: ${metadata.fromName || "Unassigned"} → ${metadata.toName || "Unassigned"}`;
  }
  if (activity.action === "PRIORITY_CHANGED") {
    return `Priority: ${titleCase(metadata.from)} → ${titleCase(metadata.to)}`;
  }
  const labels = {
    TICKET_CREATED: "Ticket created",
    BUSINESS_REPLIED: "Business reply added",
    ADMIN_REPLIED: "Public reply sent",
    INTERNAL_NOTE_ADDED: "Internal note added",
  };
  return labels[activity.action] || titleCase(activity.action);
};

const metricCards = [
  ["total", "Total tickets", LifeBuoy],
  ["open", "Open", Clock3],
  ["inProgress", "In progress", RefreshCw],
  ["waitingForBusiness", "Waiting for business", MessageSquareText],
  ["unassigned", "Unassigned", Users],
  ["highPriority", "High / urgent", ShieldAlert],
  ["resolved", "Resolved", CheckCircle2],
  ["closed", "Closed", Building2],
];
export default function PlatformAdminSupport({ darkMode, admin }) {
  const [activeView, setActiveView] = useState("overview");
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [analytics, setAnalytics] = useState(null);
  const [tickets, setTickets] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 0 });
  const [selectedId, setSelectedId] = useState("");
  const [ticket, setTicket] = useState(null);
  const [assignees, setAssignees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState("");
  const [internalNote, setInternalNote] = useState(false);

  const canManage =
    String(admin?.role || "").toUpperCase() === "PLATFORM_ADMIN" ||
    (Array.isArray(admin?.permissions) && admin.permissions.includes("support.manage"));
  const dark = Boolean(darkMode);
  const cardClass = dark
    ? "border-white/10 bg-[#102139] text-slate-100"
    : "border-slate-200 bg-white text-slate-900 shadow-sm";
  const surfaceClass = dark
    ? "border-white/10 bg-[#0B1729] text-slate-100"
    : "border-slate-200 bg-slate-50 text-slate-900";
  const mutedClass = dark ? "text-slate-400" : "text-slate-500";
  const inputClass = `min-h-10 rounded-xl border px-3 text-sm outline-none focus:border-red-500 ${surfaceClass}`;

  const loadAnalytics = useCallback(async () => {
    const payload = await apiRequest("/api/platform-admin/support/analytics");
    setAnalytics(payload);
  }, []);

  const loadTickets = useCallback(async (nextPage = 1) => {
    setLoading(true);
    setError("");
    try {
      const payload = await apiRequest(
        `/api/platform-admin/support/tickets${queryString({
          ...appliedFilters,
          view: activeView === "overview" ? "" : activeView,
          page: nextPage,
          pageSize: 20,
          sortBy: "updatedAt",
          sortDirection: "desc",
        })}`,
      );
      setTickets(payload.tickets || []);
      setPagination(payload.pagination || { total: 0, totalPages: 0 });
      setPage(nextPage);
    } catch (requestError) {
      setError(requestError.message || "Unable to load support tickets.");
    } finally {
      setLoading(false);
    }
  }, [activeView, appliedFilters]);

  const loadTicket = async (id) => {
    setSelectedId(id);
    setTicket(null);
    setDetailLoading(true);
    setError("");
    try {
      const payload = await apiRequest(
        `/api/platform-admin/support/tickets/${encodeURIComponent(id)}`,
      );
      setTicket(payload.ticket);
    } catch (requestError) {
      setError(requestError.message || "Unable to load ticket details.");
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    loadAnalytics().catch((requestError) => {
      if (active) setError(requestError.message || "Unable to load support overview.");
    });
    apiRequest("/api/platform-admin/support/assignees").then((payload) => {
      if (active) setAssignees(payload.assignees || []);
    }).catch((requestError) => {
      if (canManage && active) {
        setError(requestError.message || "Unable to load eligible assignees.");
      }
    });
    return () => { active = false; };
  }, [canManage, loadAnalytics]);

  useEffect(() => {
    void loadTickets(1);
  }, [loadTickets]);

  const refresh = async (keepTicket = true) => {
    setNotice("");
    try {
      await Promise.all([loadAnalytics(), loadTickets(page)]);
      if (keepTicket && selectedId) await loadTicket(selectedId);
    } catch (requestError) {
      setError(requestError.message || "Unable to refresh support data.");
    }
  };

  const applyFilters = (event) => {
    event.preventDefault();
    setAppliedFilters({ ...filters });
    setPage(1);
    setSelectedId("");
    setTicket(null);
  };

  const updateTicket = async (endpoint, body, successMessage, method = "PATCH") => {
    if (!ticket) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(
        `/api/platform-admin/support/tickets/${encodeURIComponent(ticket.id)}${endpoint}`,
        { method, body: JSON.stringify(body) },
      );
      setNotice(successMessage);
      await refresh(true);
    } catch (requestError) {
      setError(requestError.message || "Unable to update the support ticket.");
    } finally {
      setBusy(false);
    }
  };

  const sendReply = async (event) => {
    event.preventDefault();
    if (!ticket || !reply.trim()) return;
    const endpoint = internalNote ? "/notes" : "/replies";
    await updateTicket(endpoint, { message: reply }, internalNote ? "Internal note added." : "Public reply sent.", "POST");
    setReply("");
  };

  const sortedActivity = useMemo(
    () => [...(ticket?.activities || [])].reverse(),
    [ticket?.activities],
  );

  const applyAction = (action, message) => {
    if (typeof window !== "undefined" && !window.confirm(message)) return;
    void action();
  };

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <LifeBuoy className="h-5 w-5 text-[#E50914]" aria-hidden="true" />
            <h1 className="text-xl font-bold">Support Management</h1>
          </div>
          <p className={`mt-1 text-sm ${mutedClass}`}>Manage business support tickets, assignments, replies, and lifecycle.</p>
        </div>
        <button type="button" className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${surfaceClass}`} onClick={() => void refresh()}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Refresh
        </button>
      </header>

      {notice && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-500" role="status">{notice}</p>}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="ml-auto font-bold underline" onClick={() => void refresh(false)}>Retry</button>
        </div>
      )}

      {activeView === "overview" && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {metricCards.map(([key, label, Icon]) => (
              <article key={key} className={`rounded-2xl border p-4 ${cardClass}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className={`text-xs font-semibold ${mutedClass}`}>{label}</p>
                  <Icon className="h-4 w-4 text-[#E50914]" aria-hidden="true" />
                </div>
                <p className="mt-3 text-2xl font-bold">{analytics?.metrics?.[key] ?? "—"}</p>
              </article>
            ))}
          </div>
          <section className={`rounded-2xl border p-4 ${cardClass}`}>
            <h2 className="font-bold">Recent support activity</h2>
            {analytics?.recentActivity?.length ? (
              <ul className="mt-3 divide-y divide-slate-500/10">
                {analytics.recentActivity.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <button type="button" className="text-left font-semibold hover:text-[#E50914]" onClick={() => { setActiveView("all"); void loadTicket(item.ticket.id); }}>
                      {item.ticket.ticketNumber} · {item.ticket.subject}
                    </button>
                    <span className={mutedClass}>{titleCase(item.action)} · {formatDate(item.createdAt)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className={`mt-3 text-sm ${mutedClass}`}>No support activity recorded yet.</p>}
          </section>
        </>
      )}

      <nav className="flex flex-wrap gap-2" aria-label="Support ticket views">
        {VIEWS.map(([key, label]) => (
          <button
            type="button"
            key={key}
            role="tab"
            aria-selected={activeView === key}
            className={`rounded-xl border px-3 py-2 text-xs font-bold ${activeView === key ? "border-[#E50914] bg-[#E50914] text-white" : surfaceClass}`}
            onClick={() => {
              setActiveView(key);
              setPage(1);
              setSelectedId("");
              setTicket(null);
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      {activeView !== "overview" && (
        <>
          <form onSubmit={applyFilters} className={`grid gap-3 rounded-2xl border p-4 sm:grid-cols-2 xl:grid-cols-4 ${cardClass}`}>
            <label className="space-y-1 text-xs">
              <span>Search ticket, subject, organisation, requester</span>
              <div className={`flex min-h-10 items-center gap-2 rounded-xl border px-3 ${surfaceClass}`}>
                <Search className="h-4 w-4 shrink-0 text-[#E50914]" aria-hidden="true" />
                <input aria-label="Search support tickets" value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} className="w-full bg-transparent text-sm outline-none" />
              </div>
            </label>
            <label className="space-y-1 text-xs">
              <span>Organisation ID</span>
              <input aria-label="Filter by organisation" value={filters.organisationId} onChange={(event) => setFilters({ ...filters, organisationId: event.target.value })} className={inputClass} />
            </label>
            <label className="space-y-1 text-xs">
              <span>Requester ID</span>
              <input aria-label="Filter by requester" value={filters.requesterId} onChange={(event) => setFilters({ ...filters, requesterId: event.target.value })} className={inputClass} />
            </label>
            <label className="space-y-1 text-xs">
              <span>Category</span>
              <select aria-label="Filter by category" value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })} className={`w-full ${inputClass}`}>
                <option value="">All categories</option>
                {CATEGORY_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span>Priority</span>
              <select aria-label="Filter by priority" value={filters.priority} onChange={(event) => setFilters({ ...filters, priority: event.target.value })} className={`w-full ${inputClass}`}>
                <option value="">All priorities</option>
                {PRIORITIES.map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span>Status</span>
              <select aria-label="Filter by status" value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })} className={`w-full ${inputClass}`}>
                <option value="">All statuses</option>
                {STATUSES.map((value) => <option key={value} value={value}>{STATUS_LABELS[value]}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span>Assigned admin ID</span>
              <input aria-label="Filter by assigned administrator" value={filters.assignedAdminId} onChange={(event) => setFilters({ ...filters, assignedAdminId: event.target.value })} placeholder="ID, me, or unassigned" className={inputClass} />
            </label>
            <label className="space-y-1 text-xs">
              <span>Created from</span>
              <input aria-label="Filter created from" type="date" value={filters.createdFrom} onChange={(event) => setFilters({ ...filters, createdFrom: event.target.value })} className={inputClass} />
            </label>
            <label className="space-y-1 text-xs">
              <span>Created to</span>
              <input aria-label="Filter created to" type="date" value={filters.createdTo} onChange={(event) => setFilters({ ...filters, createdTo: event.target.value })} className={inputClass} />
            </label>
            <label className="space-y-1 text-xs">
              <span>Updated from</span>
              <input aria-label="Filter updated from" type="date" value={filters.updatedFrom} onChange={(event) => setFilters({ ...filters, updatedFrom: event.target.value })} className={inputClass} />
            </label>
            <label className="space-y-1 text-xs">
              <span>Updated to</span>
              <input aria-label="Filter updated to" type="date" value={filters.updatedTo} onChange={(event) => setFilters({ ...filters, updatedTo: event.target.value })} className={inputClass} />
            </label>
            <div className="flex items-end gap-2">
              <button type="submit" className="min-h-10 rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white">Apply filters</button>
              <button type="button" className={`min-h-10 rounded-xl border px-4 text-sm font-semibold ${surfaceClass}`} onClick={() => { setFilters(EMPTY_FILTERS); setAppliedFilters(EMPTY_FILTERS); setPage(1); }}>Clear</button>
            </div>
          </form>

          <div className="grid gap-5 2xl:grid-cols-[minmax(0,1.1fr)_minmax(420px,0.9fr)]">
            <section className={`overflow-hidden rounded-2xl border ${cardClass}`}>
              <div className="flex items-center justify-between gap-2 border-b border-slate-500/10 p-4">
                <div>
                  <h2 className="font-bold">{VIEWS.find(([key]) => key === activeView)?.[1]}</h2>
                  <p className={`mt-1 text-xs ${mutedClass}`}>{pagination.total || 0} matching tickets</p>
                </div>
                {loading && <RefreshCw className="h-4 w-4 animate-spin text-[#E50914]" aria-label="Loading tickets" />}
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-[850px] w-full text-left text-xs">
                  <thead className={dark ? "bg-[#0B1729] text-slate-400" : "bg-slate-50 text-slate-500"}>
                    <tr>
                      {["Ticket", "Organisation", "Requester", "Priority", "Status", "Assignee", "Updated"].map((heading) => <th key={heading} className="px-3 py-3 font-semibold">{heading}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-500/10">
                    {loading && Array.from({ length: 5 }, (_, index) => (
                      <tr key={`loading-${index}`} aria-hidden="true">
                        {Array.from({ length: 7 }, (_, cell) => (
                          <td key={`loading-${index}-${cell}`} className="px-3 py-4">
                            <span className={`block h-3 animate-pulse rounded ${surfaceClass}`} />
                          </td>
                        ))}
                      </tr>
                    ))}
                    {!loading && tickets.map((item) => (
                      <tr key={item.id} className={selectedId === item.id ? "bg-[#E50914]/10" : ""}>
                        <td className="px-3 py-3">
                          <button type="button" className="max-w-52 text-left font-bold hover:text-[#E50914]" onClick={() => void loadTicket(item.id)}>
                            <span className="block text-[#E50914]">{item.ticketNumber}</span>
                            <span className="mt-1 block truncate">{item.subject}</span>
                          </button>
                        </td>
                        <td className="px-3 py-3">{item.organisation?.name || "—"}</td>
                        <td className="px-3 py-3">{item.requester?.name || "—"}</td>
                        <td className="px-3 py-3">{titleCase(item.priority)}</td>
                        <td className="px-3 py-3">{STATUS_LABELS[item.status] || item.status}</td>
                        <td className="px-3 py-3">{item.assignedAdmin?.displayName || item.assignedAdmin?.email || "Unassigned"}</td>
                        <td className="px-3 py-3">{formatDate(item.updatedAt)}</td>
                      </tr>
                    ))}
                    {!loading && tickets.length === 0 && (
                      <tr><td colSpan="7" className={`px-4 py-10 text-center ${mutedClass}`}>No tickets match these filters.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between border-t border-slate-500/10 p-3 text-xs">
                <button type="button" disabled={loading || page <= 1} className="rounded-lg border px-3 py-2 disabled:opacity-40" onClick={() => void loadTickets(page - 1)}>Previous</button>
                <span className={mutedClass}>Page {page} of {pagination.totalPages || 1}</span>
                <button type="button" disabled={loading || page >= pagination.totalPages} className="rounded-lg border px-3 py-2 disabled:opacity-40" onClick={() => void loadTickets(page + 1)}>Next</button>
              </div>
            </section>

            <section className={`min-h-[520px] rounded-2xl border p-4 ${cardClass}`}>
              {detailLoading ? (
                <div className="space-y-3" role="status" aria-label="Loading ticket details">
                  <div className={`h-8 w-2/3 animate-pulse rounded ${surfaceClass}`} />
                  <div className={`h-28 animate-pulse rounded-xl ${surfaceClass}`} />
                  <div className={`h-36 animate-pulse rounded-xl ${surfaceClass}`} />
                </div>
              ) : ticket ? (
                <div className="space-y-4">
                  <header className="border-b border-slate-500/10 pb-3">
                    <p className="text-xs font-bold text-[#E50914]">{ticket.ticketNumber}</p>
                    <h2 className="mt-1 text-lg font-bold">{ticket.subject}</h2>
                    <p className={`mt-1 text-xs ${mutedClass}`}>
                      {ticket.organisation?.name} · {ticket.requester?.name} ({ticket.requester?.email})
                    </p>
                    <p className={`mt-1 text-xs ${mutedClass}`}>
                      {titleCase(ticket.category)} · Created {formatDate(ticket.createdAt)} · Updated {formatDate(ticket.updatedAt)}
                      {ticket.resolvedAt ? ` · Resolved ${formatDate(ticket.resolvedAt)}` : ""}
                      {ticket.closedAt ? ` · Closed ${formatDate(ticket.closedAt)}` : ""}
                    </p>
                  </header>
                  <div className={`rounded-xl border p-3 text-sm ${surfaceClass}`}>
                    <p className="whitespace-pre-wrap">{ticket.description}</p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="space-y-1 text-xs">
                      <span>Priority</span>
                      <select aria-label="Ticket priority" disabled={!canManage || busy || ticket.status === "CLOSED"} value={ticket.priority} onChange={(event) => applyAction(() => void updateTicket("/priority", { priority: event.target.value }, "Priority updated."), "Change this ticket's priority?")} className={`w-full ${inputClass}`}>
                        {PRIORITIES.map((value) => <option key={value} value={value}>{titleCase(value)}</option>)}
                      </select>
                    </label>
                    <label className="space-y-1 text-xs">
                      <span>Status</span>
                      <select aria-label="Ticket status" disabled={!canManage || busy || !TRANSITIONS[ticket.status]?.length} value={ticket.status} onChange={(event) => applyAction(() => void updateTicket("/status", { status: event.target.value }, "Ticket status updated."), `Change ticket status to ${STATUS_LABELS[event.target.value]}?`)} className={`w-full ${inputClass}`}>
                        <option value={ticket.status}>{STATUS_LABELS[ticket.status] || ticket.status}</option>
                        {(TRANSITIONS[ticket.status] || []).map((value) => <option key={value} value={value}>{STATUS_LABELS[value]}</option>)}
                      </select>
                    </label>
                    <label className="space-y-1 text-xs sm:col-span-2">
                      <span>Assigned administrator</span>
                      <select aria-label="Assigned administrator" disabled={!canManage || busy} value={ticket.assignedAdminId || ""} onChange={(event) => applyAction(() => void updateTicket("/assignment", { platformAdminId: event.target.value || null }, "Ticket assignment updated."), "Update the ticket assignment?")} className={`w-full ${inputClass}`}>
                        <option value="">Unassigned</option>
                        {assignees.map((item) => <option key={item.id} value={item.id}>{item.displayName || item.email}</option>)}
                      </select>
                    </label>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-sm font-bold">Conversation</h3>
                    <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                      {(ticket.messages || []).map((message) => (
                        <article key={message.id} className={`rounded-xl border p-3 ${message.isInternal ? "border-amber-500/40 bg-amber-500/10" : surfaceClass}`}>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-bold">
                              {message.isInternal ? "Internal note · " : ""}
                              {message.businessAuthor?.name || message.adminAuthor?.displayName || message.adminAuthor?.email || "Support"}
                            </span>
                            <time className={mutedClass}>{formatDate(message.createdAt)}</time>
                          </div>
                          <p className="mt-2 whitespace-pre-wrap text-sm">{message.body}</p>
                        </article>
                      ))}
                    </div>
                  </div>

                  <form onSubmit={sendReply} className="space-y-2 border-t border-slate-500/10 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-sm font-bold" htmlFor="support-admin-reply">{internalNote ? "Internal note" : "Public reply"}</label>
                      {canManage && (
                        <label className="flex items-center gap-2 text-xs">
                          <input type="checkbox" checked={internalNote} onChange={(event) => setInternalNote(event.target.checked)} />
                          Internal note
                        </label>
                      )}
                    </div>
                    <textarea id="support-admin-reply" required disabled={!canManage || busy || (!internalNote && ticket.status === "CLOSED")} maxLength={5000} rows={4} value={reply} onChange={(event) => setReply(event.target.value)} className={`w-full ${inputClass} py-2`} />
                    <button type="submit" disabled={!canManage || busy || !reply.trim() || (!internalNote && ticket.status === "CLOSED")} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white disabled:opacity-50">
                      <Send className="h-4 w-4" aria-hidden="true" />
                      {busy ? "Saving…" : internalNote ? "Add internal note" : "Send public reply"}
                    </button>
                  </form>

                  <details className="rounded-xl border p-3">
                    <summary className="cursor-pointer text-sm font-semibold">Ticket activity &amp; notifications</summary>
                    <ul className="mt-3 space-y-2">
                      {sortedActivity.map((activity) => (
                        <li key={activity.id} className={`text-xs ${mutedClass}`}>
                          {activityDescription(activity)} · {activity.adminActor?.displayName || activity.businessActor?.name || "System"} · {formatDate(activity.createdAt)}
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 border-t border-slate-500/10 pt-3">
                      <p className="text-xs font-semibold">Email notification outcomes</p>
                      {(ticket.emailAttempts || []).length ? ticket.emailAttempts.map((attempt) => (
                        <p key={attempt.id} className={`mt-1 text-xs ${mutedClass}`}>
                          {titleCase(attempt.eventType)} → {titleCase(attempt.recipientType)}: {titleCase(attempt.status)}
                          {attempt.errorCode ? ` (${titleCase(attempt.errorCode)})` : ""}
                        </p>
                      )) : <p className={`mt-1 text-xs ${mutedClass}`}>No notification attempts recorded.</p>}
                    </div>
                  </details>
                </div>
              ) : (
                <div className={`grid min-h-[480px] place-items-center text-center ${mutedClass}`}>
                  <div>
                    <MessageSquareText className="mx-auto h-8 w-8 opacity-40" aria-hidden="true" />
                    <p className="mt-3 text-sm font-semibold">Select a ticket to manage</p>
                    <p className="mt-1 text-xs">Ticket conversations and internal notes are restricted to Platform Admins.</p>
                  </div>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  );
}
