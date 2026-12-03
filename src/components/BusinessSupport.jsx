import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, LifeBuoy, Plus, RefreshCw, Send } from "lucide-react";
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

const STATUS_OPTIONS = [
  ["OPEN", "Open"],
  ["IN_PROGRESS", "In Progress"],
  ["WAITING_FOR_BUSINESS", "Waiting for your response"],
  ["RESOLVED", "Resolved"],
  ["CLOSED", "Closed"],
];

const statusLabel = (status) =>
  STATUS_OPTIONS.find(([value]) => value === status)?.[1] || status;

const activityLabel = (activity) => {
  const metadata = activity.metadata || {};
  if (activity.action === "STATUS_CHANGED") {
    return `Status changed: ${statusLabel(metadata.from)} → ${statusLabel(metadata.to)}`;
  }
  if (activity.action === "TICKET_CREATED") return "Ticket created";
  if (activity.action === "BUSINESS_REPLIED") return "Reply added";
  return String(activity.action || "").replaceAll("_", " ").toLowerCase();
};

const dateLabel = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(date);
};

const queryString = (values) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, value);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
};

export default function BusinessSupport({ bgCard, bgSurface, textMuted }) {
  const [tickets, setTickets] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 0 });
  const [filterStatus, setFilterStatus] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [ticket, setTicket] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("TECHNICAL_SUPPORT");
  const [reply, setReply] = useState("");

  const loadTickets = useCallback(async (page = 1) => {
    setLoading(true);
    setError("");
    try {
      const payload = await apiRequest(
        `/api/support/tickets${queryString({ status: filterStatus, page, pageSize: 10 })}`,
      );
      setTickets(payload.tickets || []);
      setPagination(payload.pagination || { page: 1, totalPages: 0 });
    } catch (requestError) {
      setError(requestError.message || "Unable to load support tickets.");
    } finally {
      setLoading(false);
    }
  }, [filterStatus]);

  useEffect(() => {
    void loadTickets(1);
  }, [loadTickets]);

  const loadTicket = async (id) => {
    setSelectedId(id);
    setTicket(null);
    setDetailLoading(true);
    setError("");
    try {
      const payload = await apiRequest(`/api/support/tickets/${encodeURIComponent(id)}`);
      setTicket(payload.ticket);
    } catch (requestError) {
      setError(requestError.message || "Unable to load ticket details.");
    } finally {
      setDetailLoading(false);
    }
  };

  const createTicket = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload = await apiRequest("/api/support/tickets", {
        method: "POST",
        body: JSON.stringify({ subject, description, category }),
      });
      setShowCreate(false);
      setSubject("");
      setDescription("");
      setCategory("TECHNICAL_SUPPORT");
      setNotice(`Ticket ${payload.ticket.ticketNumber} was created.`);
      await loadTickets(1);
      await loadTicket(payload.ticket.id);
    } catch (requestError) {
      setError(requestError.message || "Unable to create the support ticket.");
    } finally {
      setSaving(false);
    }
  };

  const submitReply = async (event) => {
    event.preventDefault();
    if (!ticket || !reply.trim()) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/support/tickets/${encodeURIComponent(ticket.id)}/replies`, {
        method: "POST",
        body: JSON.stringify({ message: reply }),
      });
      setReply("");
      setNotice("Your reply was added.");
      await loadTicket(ticket.id);
      await loadTickets(pagination.page || 1);
    } catch (requestError) {
      setError(requestError.message || "Unable to send your reply.");
    } finally {
      setSaving(false);
    }
  };

  const reopenTicket = async () => {
    if (!ticket) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await apiRequest(`/api/support/tickets/${encodeURIComponent(ticket.id)}/reopen`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setNotice("The ticket was reopened.");
      await loadTicket(ticket.id);
      await loadTickets(pagination.page || 1);
    } catch (requestError) {
      setError(requestError.message || "Unable to reopen the ticket.");
    } finally {
      setSaving(false);
    }
  };

  const inputClass = `min-h-10 w-full rounded-xl border px-3 text-sm outline-none focus:border-red-500 ${bgSurface}`;
  const buttonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#E50914] px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <LifeBuoy className="h-5 w-5 text-[#E50914]" aria-hidden="true" />
            <h1 className="text-xl font-bold">Business Support</h1>
          </div>
          <p className={`mt-1 text-sm ${textMuted}`}>
            Create a support request and follow its status and conversation.
          </p>
        </div>
        <button type="button" className={buttonClass} onClick={() => setShowCreate((value) => !value)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {showCreate ? "Close form" : "Raise a ticket"}
        </button>
      </header>

      {notice && (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-500" role="status">
          {notice}
        </p>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="ml-auto font-bold underline" onClick={() => void loadTickets(pagination.page || 1)}>
            Retry
          </button>
        </div>
      )}

      {showCreate && (
        <form onSubmit={createTicket} className={`space-y-3 rounded-2xl border p-4 sm:p-5 ${bgCard}`}>
          <h2 className="font-bold">Create a support ticket</h2>
          <label className="block space-y-1 text-sm">
            <span>Subject</span>
            <input required maxLength={180} value={subject} onChange={(event) => setSubject(event.target.value)} className={inputClass} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Category</span>
            <select value={category} onChange={(event) => setCategory(event.target.value)} className={inputClass}>
              {CATEGORY_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="block space-y-1 text-sm">
            <span>Description</span>
            <textarea required maxLength={5000} rows={5} value={description} onChange={(event) => setDescription(event.target.value)} className={`${inputClass} py-2`} />
          </label>
          <button type="submit" className={buttonClass} disabled={saving}>
            {saving ? "Submitting…" : "Submit ticket"}
          </button>
        </form>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.5fr)]">
        <section className={`rounded-2xl border p-4 ${bgCard}`}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">My support tickets</h2>
            <select aria-label="Filter tickets by status" value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)} className={`min-h-9 rounded-lg border px-2 text-xs ${bgSurface}`}>
              <option value="">All statuses</option>
              {STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {loading ? (
            <div className="space-y-3" role="status" aria-label="Loading support tickets">
              {[1, 2, 3].map((item) => <div key={item} className={`h-16 animate-pulse rounded-xl ${bgSurface}`} />)}
            </div>
          ) : tickets.length ? (
            <div className="space-y-2">
              {tickets.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => void loadTicket(item.id)}
                  aria-current={selectedId === item.id ? "true" : undefined}
                  className={`w-full rounded-xl border p-3 text-left transition-colors ${selectedId === item.id ? "border-[#E50914] bg-[#E50914]/10" : bgSurface}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-bold">{item.ticketNumber}</span>
                    <span className="rounded-full bg-slate-500/10 px-2 py-1 text-[10px] font-semibold">{statusLabel(item.status)}</span>
                  </div>
                  <p className="mt-1 truncate text-sm font-semibold">{item.subject}</p>
                  <p className={`mt-1 text-xs ${textMuted}`}>{dateLabel(item.updatedAt)} · {item.priority}</p>
                </button>
              ))}
            </div>
          ) : (
            <div className={`rounded-xl border border-dashed p-6 text-center ${textMuted}`}>
              <p className="text-sm font-semibold">No support tickets yet</p>
              <p className="mt-1 text-xs">Raise a ticket when you need help from Alpha Auron.</p>
            </div>
          )}
          <div className="mt-4 flex items-center justify-between text-xs">
            <button type="button" disabled={loading || pagination.page <= 1} className="rounded-lg border px-3 py-2 disabled:opacity-40" onClick={() => void loadTickets(pagination.page - 1)}>Previous</button>
            <span className={textMuted}>Page {pagination.page || 1} of {pagination.totalPages || 1}</span>
            <button type="button" disabled={loading || pagination.page >= pagination.totalPages} className="rounded-lg border px-3 py-2 disabled:opacity-40" onClick={() => void loadTickets(pagination.page + 1)}>Next</button>
          </div>
        </section>

        <section className={`min-h-[360px] rounded-2xl border p-4 sm:p-5 ${bgCard}`}>
          {detailLoading ? (
            <div className="space-y-4" role="status" aria-label="Loading ticket details">
              <div className={`h-8 w-2/3 animate-pulse rounded-lg ${bgSurface}`} />
              <div className={`h-24 animate-pulse rounded-xl ${bgSurface}`} />
              <div className={`h-32 animate-pulse rounded-xl ${bgSurface}`} />
            </div>
          ) : ticket ? (
            <div className="space-y-5">
              <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-500/20 pb-4">
                <div>
                  <p className={`text-xs font-bold text-[#E50914]`}>{ticket.ticketNumber}</p>
                  <h2 className="mt-1 text-lg font-bold">{ticket.subject}</h2>
                  <p className={`mt-1 text-xs ${textMuted}`}>
                    {ticket.category.replaceAll("_", " ")} · {ticket.priority} · Created {dateLabel(ticket.createdAt)}
                  </p>
                </div>
                <span className="rounded-full bg-slate-500/10 px-3 py-1.5 text-xs font-semibold">{statusLabel(ticket.status)}</span>
              </header>
              <div className={`rounded-xl border p-4 ${bgSurface}`}>
                <p className="whitespace-pre-wrap text-sm">{ticket.description}</p>
              </div>
              <div className="space-y-3" aria-label="Ticket conversation">
                <h3 className="text-sm font-bold">Conversation</h3>
                {ticket.messages?.length ? ticket.messages.map((message) => (
                  <article key={message.id} className={`rounded-xl border p-3 ${bgSurface}`}>
                    <div className="flex justify-between gap-3 text-xs">
                      <span className="font-bold">{message.businessAuthor?.name || message.adminAuthor?.displayName || "Support"}</span>
                      <time className={textMuted}>{dateLabel(message.createdAt)}</time>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm">{message.body}</p>
                  </article>
                )) : <p className={`text-sm ${textMuted}`}>No replies yet.</p>}
              </div>
              {ticket.activities?.length > 0 && (
                <details className="rounded-xl border p-3">
                  <summary className="cursor-pointer text-sm font-semibold">Ticket activity</summary>
                  <ul className="mt-3 space-y-2">
                    {ticket.activities.map((activity) => (
                      <li key={activity.id} className={`text-xs ${textMuted}`}>
                        {activityLabel(activity)} · {dateLabel(activity.createdAt)}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {ticket.status === "RESOLVED" && (
                <button type="button" className="rounded-xl border border-[#E50914] px-4 py-2 text-sm font-bold text-[#E50914] disabled:opacity-50" onClick={() => void reopenTicket()} disabled={saving}>
                  Reopen ticket
                </button>
              )}
              {ticket.status !== "CLOSED" && (
                <form onSubmit={submitReply} className="space-y-2 border-t border-slate-500/20 pt-4">
                  <label htmlFor="support-ticket-reply" className="text-sm font-bold">Reply to support</label>
                  <textarea id="support-ticket-reply" required maxLength={5000} rows={4} value={reply} onChange={(event) => setReply(event.target.value)} className={`${inputClass} py-2`} />
                  <button type="submit" className={buttonClass} disabled={saving || !reply.trim()}>
                    <Send className="h-4 w-4" aria-hidden="true" />
                    {saving ? "Sending…" : "Send reply"}
                  </button>
                </form>
              )}
              {ticket.status === "CLOSED" && <p className={`text-sm ${textMuted}`}>This ticket is closed and cannot receive replies.</p>}
            </div>
          ) : (
            <div className={`grid min-h-[320px] place-items-center text-center ${textMuted}`}>
              <div>
                <RefreshCw className="mx-auto h-8 w-8 opacity-40" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold">Select a ticket to view its conversation</p>
                <p className="mt-1 text-xs">Only tickets belonging to your organisation are shown.</p>
              </div>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
