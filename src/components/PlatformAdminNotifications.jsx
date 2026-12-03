import React, { useEffect, useState } from "react";
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  getPlatformEmailTemplate,
  getPlatformEmailTemplates,
  getPlatformNotification,
  getPlatformNotificationFilterOptions,
  getPlatformNotificationPreferences,
  getPlatformNotificationSummary,
  getPlatformNotifications,
} from "../services/platform-admin-notifications";

const PAGE_SIZE = 25;
const TABS = [
  { id: "overview", label: "Notification Overview" },
  { id: "history", label: "Notification History" },
  { id: "templates", label: "Email Templates" },
  { id: "delivery", label: "Email Delivery" },
  { id: "preferences", label: "Notification Preferences" },
];
const EMPTY_FILTERS = {
  search: "",
  type: "",
  status: "",
  recipientCategory: "",
  organisationId: "",
  dateFrom: "",
  dateTo: "",
};

const classes = (...values) => values.filter(Boolean).join(" ");
const surface = (darkMode) => darkMode
  ? "border-white/10 bg-[#102139]"
  : "border-slate-200 bg-white shadow-sm";
const muted = (darkMode) => darkMode ? "text-slate-400" : "text-slate-500";
const input = (darkMode) => classes(
  "min-h-10 w-full rounded-xl border px-3 text-sm outline-none focus:border-red-500",
  darkMode
    ? "border-white/10 bg-[#0B1729] text-slate-100 placeholder:text-slate-500"
    : "border-slate-300 bg-white text-slate-900 placeholder:text-slate-400",
);

const formatDate = (value) => {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

const statusLabel = (status) => {
  const labels = {
    SMTP_ACCEPTED: "SMTP accepted · not confirmed delivered",
    SENT: "SMTP accepted · delivery not confirmed",
    RETRY_SCHEDULED: "Retry scheduled",
    DELIVERY_UNKNOWN: "Outcome unknown",
    WAITING_FOR_VERIFIED_EMAIL: "Skipped · no verified email",
    NO_VERIFIED_EMAIL: "Skipped · no verified email",
    DISABLED: "Disabled",
    SKIPPED: "Skipped",
    SENDING: "Sending",
    PROCESSING: "Processing",
  };
  return labels[status] || String(status || "Not recorded").replaceAll("_", " ");
};

function StatusBadge({ status }) {
  const style = status === "FAILED"
    ? "bg-red-500/10 text-red-400"
    : status === "SMTP_ACCEPTED" || status === "SENT"
      ? "bg-emerald-500/10 text-emerald-500"
      : status === "DELIVERY_UNKNOWN"
        ? "bg-amber-500/10 text-amber-400"
        : "bg-slate-500/10 text-slate-400";
  return (
    <span className={`inline-flex max-w-64 rounded-full px-2.5 py-1 text-[11px] font-bold ${style}`}>
      {statusLabel(status)}
    </span>
  );
}

function SummaryCard({ label, value, note, icon: Icon, darkMode }) {
  return (
    <article className={`rounded-2xl border p-4 sm:p-5 ${surface(darkMode)}`}>
      <div className="flex items-center justify-between gap-3">
        <p className={`text-sm font-medium ${muted(darkMode)}`}>{label}</p>
        <span className="rounded-xl bg-red-500/10 p-2 text-red-400">
          <Icon aria-hidden="true" size={17} />
        </span>
      </div>
      <p className="mt-3 text-2xl font-black">{value ?? "—"}</p>
      {note && <p className={`mt-1 text-xs ${muted(darkMode)}`}>{note}</p>}
    </article>
  );
}

function NotificationDetails({ notification, loading, error, onRetry, onClose, darkMode }) {
  if (!notification && !loading && !error) return null;
  const record = notification?.notification;
  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-slate-950/60" role="presentation">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="notification-detail-title"
        className={`flex h-full w-full max-w-2xl flex-col overflow-y-auto border-l p-5 shadow-2xl sm:p-7 ${surface(darkMode)}`}
      >
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">Read-only email record</p>
            <h2 id="notification-detail-title" className="mt-2 text-xl font-black">Notification details</h2>
          </div>
          <button type="button" className="rounded-lg border border-white/10 p-2" onClick={onClose} aria-label="Close notification details">
            <X size={17} aria-hidden="true" />
          </button>
        </header>
        {loading ? (
          <div className="mt-6 space-y-3" role="status" aria-label="Loading notification details">
            {[1, 2, 3, 4].map((item) => <div key={item} className="h-12 animate-pulse rounded-xl bg-slate-500/10" />)}
          </div>
        ) : error ? (
          <div className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4" role="alert">
            <p className="text-sm">{error}</p>
            <button type="button" className="mt-3 text-sm font-bold text-red-400" onClick={onRetry}>Retry</button>
          </div>
        ) : record ? (
          <div className="mt-6 space-y-5">
            <div className={`rounded-xl border p-4 ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
              <p className={`text-xs ${muted(darkMode)}`}>Notification ID</p>
              <p className="mt-1 break-all font-mono text-xs">{record.id}</p>
            </div>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Detail label="Type" value={record.type} darkMode={darkMode} />
              <Detail label="Delivery status" value={<StatusBadge status={record.status} />} darkMode={darkMode} />
              <Detail label="Recipient category" value={record.recipientCategory} darkMode={darkMode} />
              <Detail label="Recipient reference" value={record.recipientReference || "Not recorded"} darkMode={darkMode} />
              <Detail label="Organisation" value={record.organisation?.name || "Not recorded"} darkMode={darkMode} />
              <Detail label="Stored subject" value={record.subject || "Not recorded"} darkMode={darkMode} />
              <Detail label="Created" value={formatDate(record.createdAt)} darkMode={darkMode} />
              <Detail label="Attempted" value={formatDate(record.attemptedAt)} darkMode={darkMode} />
              <Detail label="SMTP accepted" value={formatDate(record.acceptedAt)} darkMode={darkMode} />
              <Detail label="Provider-confirmed delivery" value="Not tracked by the configured email provider" darkMode={darkMode} />
              <Detail label="Attempt count" value={record.attemptCount ?? "Not recorded"} darkMode={darkMode} />
              <Detail label="Retry state" value={record.retryStatus || "No retry scheduled"} darkMode={darkMode} />
              <Detail label="Safe failure code" value={record.failureCode || "Not recorded"} darkMode={darkMode} />
              <Detail label="Failure reason" value={record.failureReason || "Not recorded"} darkMode={darkMode} />
            </dl>
            <section className={`rounded-xl border p-4 ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
              <h3 className="text-sm font-bold">Privacy</h3>
              <p className={`mt-1 text-sm ${muted(darkMode)}`}>
                Recipient email addresses, message bodies, SMTP credentials, provider IDs, tokens, and raw SMTP errors are not shown.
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
      <dt className={`text-xs ${muted(darkMode)}`}>{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium">{value}</dd>
    </div>
  );
}

function NotificationsTable({ records, pagination, page, loading, error, onOpen, onPageChange, darkMode, deliveryOnly = false }) {
  return (
    <section className={`overflow-hidden rounded-2xl border ${surface(darkMode)}`} aria-label={deliveryOnly ? "Email delivery records" : "Notification records"}>
      {loading ? (
        <div className="space-y-3 p-5" role="status" aria-label="Loading notification records">
          {[1, 2, 3, 4, 5].map((row) => <div key={row} className="h-12 animate-pulse rounded-lg bg-slate-500/10" />)}
        </div>
      ) : error ? (
        <div className="p-8 text-center text-sm" role="alert">{error}</div>
      ) : records.length === 0 ? (
        <p className={`p-8 text-center text-sm ${muted(darkMode)}`} role="status">
          No email notification records match these filters.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead className={darkMode ? "bg-[#0B1729] text-slate-400" : "bg-slate-50 text-slate-500"}>
              <tr>
                {["Created", "Type / subject", "Recipient", "Organisation", "Channel", "Status", "SMTP accepted", "Details"].map((heading) => (
                  <th key={heading} scope="col" className="px-4 py-3 text-xs font-bold uppercase tracking-wide">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody className={darkMode ? "divide-y divide-white/5" : "divide-y divide-slate-100"}>
              {records.map((record) => (
                <tr key={record.id} className={darkMode ? "hover:bg-white/[0.03]" : "hover:bg-slate-50"}>
                  <td className="whitespace-nowrap px-4 py-3 text-xs">{formatDate(record.createdAt)}</td>
                  <td className="max-w-64 px-4 py-3">
                    <p className="font-semibold">{record.type}</p>
                    <p className={`mt-1 truncate text-xs ${muted(darkMode)}`}>{record.subject || "Subject not recorded"}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p>{record.recipientCategory}</p>
                    <p className={`mt-1 text-xs ${muted(darkMode)}`}>{record.recipientReference || "Reference not recorded"}</p>
                  </td>
                  <td className="px-4 py-3">{record.organisation?.name || "—"}</td>
                  <td className="px-4 py-3">{record.channel || "EMAIL"}</td>
                  <td className="px-4 py-3"><StatusBadge status={record.status} /></td>
                  <td className="px-4 py-3">
                    <button type="button" className="font-semibold text-red-400 hover:underline" onClick={() => onOpen(record.id)}>
                      View details
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pagination?.total > 0 && (
        <nav className={`flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 ${darkMode ? "border-white/10" : "border-slate-200"}`} aria-label="Notification pagination">
          <p className={`text-xs ${muted(darkMode)}`}>Page {pagination.page} of {pagination.totalPages} · {pagination.total} records</p>
          <div className="flex gap-2">
            <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/10 px-3 text-xs font-semibold disabled:opacity-40" disabled={page <= 1 || loading} onClick={() => onPageChange(page - 1)}>
              <ChevronLeft size={14} aria-hidden="true" /> Previous
            </button>
            <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/10 px-3 text-xs font-semibold disabled:opacity-40" disabled={page >= pagination.totalPages || loading} onClick={() => onPageChange(page + 1)}>
              Next <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}

function TemplatePreview({ template, loading, error, onRetry, onClose, darkMode }) {
  if (!template && !loading && !error) return null;
  const record = template?.template;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="email-template-preview-title" className={`max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border p-5 shadow-2xl sm:p-7 ${surface(darkMode)}`}>
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">Email preview · read only</p>
            <h2 id="email-template-preview-title" className="mt-2 text-xl font-black">Reminder template</h2>
          </div>
          <button type="button" className="rounded-lg border border-white/10 p-2" onClick={onClose} aria-label="Close email template preview"><X size={17} aria-hidden="true" /></button>
        </header>
        {loading ? (
          <div className="mt-6 space-y-3" role="status" aria-label="Loading email template">
            {[1, 2, 3].map((item) => <div key={item} className="h-12 animate-pulse rounded-xl bg-slate-500/10" />)}
          </div>
        ) : error ? (
          <div className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4" role="alert">
            <p className="text-sm">{error}</p>
            <button type="button" className="mt-3 text-sm font-bold text-red-400" onClick={onRetry}>Retry</button>
          </div>
        ) : record ? (
          <div className="mt-6 space-y-4">
            <dl className="grid gap-3 sm:grid-cols-2">
              <Detail label="Template" value={record.name} darkMode={darkMode} />
              <Detail label="Identifier" value={record.identifier} darkMode={darkMode} />
              <Detail label="Organisation" value={record.organisation?.name || "Not recorded"} darkMode={darkMode} />
              <Detail label="Category" value={record.category} darkMode={darkMode} />
              <Detail label="Status" value={record.isActive ? "Active" : "Inactive"} darkMode={darkMode} />
              <Detail label="Last updated" value={formatDate(record.updatedAt)} darkMode={darkMode} />
            </dl>
            <section className={`rounded-xl border p-4 ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
              <p className={`text-xs ${muted(darkMode)}`}>Subject</p>
              <p className="mt-1 text-sm font-semibold">{record.subject || "Not recorded"}</p>
              <p className={`mt-4 text-xs ${muted(darkMode)}`}>Body preview</p>
              <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-sm leading-6">{record.bodyPreview || "No template body is recorded."}</pre>
            </section>
            <p className={`text-xs ${muted(darkMode)}`}>
              Supported placeholders: {record.supportedPlaceholders.join(", ")}. The current reminder sender uses template bodies with code-managed subject rules. Templates are read-only here; editing could override organisation-specific settings.
            </p>
          </div>
        ) : null}
      </section>
    </div>
  );
}

export default function PlatformAdminNotifications({ darkMode = true }) {
  const [activeTab, setActiveTab] = useState("overview");
  const [summary, setSummary] = useState(null);
  const [options, setOptions] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [loadingNotifications, setLoadingNotifications] = useState(true);
  const [summaryError, setSummaryError] = useState("");
  const [optionsError, setOptionsError] = useState("");
  const [notificationsError, setNotificationsError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [notificationDetail, setNotificationDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [detailRetry, setDetailRetry] = useState(0);
  const [templates, setTemplates] = useState([]);
  const [templatePagination, setTemplatePagination] = useState(null);
  const [templateSearchDraft, setTemplateSearchDraft] = useState("");
  const [templateSearch, setTemplateSearch] = useState("");
  const [templatePage, setTemplatePage] = useState(1);
  const [templateRefresh, setTemplateRefresh] = useState(0);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [templatesError, setTemplatesError] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [templateDetail, setTemplateDetail] = useState(null);
  const [templateDetailLoading, setTemplateDetailLoading] = useState(false);
  const [templateDetailError, setTemplateDetailError] = useState("");
  const [templateDetailRetry, setTemplateDetailRetry] = useState(0);
  const [preferences, setPreferences] = useState([]);
  const [preferencesPagination, setPreferencesPagination] = useState(null);
  const [preferenceSearchDraft, setPreferenceSearchDraft] = useState("");
  const [preferenceSearch, setPreferenceSearch] = useState("");
  const [preferencePage, setPreferencePage] = useState(1);
  const [preferenceRefresh, setPreferenceRefresh] = useState(0);
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [preferencesError, setPreferencesError] = useState("");
  const [unsupportedCategories, setUnsupportedCategories] = useState([]);

  useEffect(() => {
    let active = true;
    getPlatformNotificationSummary()
      .then((response) => {
        if (!active) return;
        if (response.success) setSummary(response.summary);
        else {
          setSummary(null);
          setSummaryError("The notification service returned an invalid summary.");
        }
      })
      .catch((error) => {
        if (active) {
          setSummary(null);
          setSummaryError(error.message || "Unable to load notification summary.");
        }
      })
      .finally(() => { if (active) setLoadingSummary(false); });
    return () => { active = false; };
  }, [refreshKey]);

  useEffect(() => {
    let active = true;
    getPlatformNotificationFilterOptions()
      .then((response) => {
        if (!active) return;
        if (response.success) setOptions(response.filterOptions);
        else {
          setOptions(null);
          setOptionsError("The notification service returned invalid filter options.");
        }
      })
      .catch((error) => {
        if (active) {
          setOptions(null);
          setOptionsError(error.message || "Unable to load notification filters.");
        }
      })
      .finally(() => { if (active) setLoadingOptions(false); });
    return () => { active = false; };
  }, [refreshKey]);

  useEffect(() => {
    let active = true;
    getPlatformNotifications({ ...filters, page, pageSize: PAGE_SIZE })
      .then((response) => {
        if (!active) return;
        if (response.success) {
          setNotifications(response.notifications || []);
          setPagination(response.pagination || null);
        } else {
          setNotifications([]);
          setPagination(null);
          setNotificationsError("The notification service returned an invalid response.");
        }
      })
      .catch((error) => {
        if (active) {
          setNotifications([]);
          setPagination(null);
          setNotificationsError(error.message || "Unable to load notification history.");
        }
      })
      .finally(() => { if (active) setLoadingNotifications(false); });
    return () => { active = false; };
  }, [filters, page, refreshKey]);

  useEffect(() => {
    let active = true;
    getPlatformEmailTemplates({
      search: templateSearch,
      page: templatePage,
      pageSize: PAGE_SIZE,
    })
      .then((response) => {
        if (!active) return;
        if (response.success) {
          setTemplates(response.templates || []);
          setTemplatePagination(response.pagination || null);
        } else {
          setTemplates([]);
          setTemplatePagination(null);
          setTemplatesError("The template service returned an invalid response.");
        }
      })
      .catch((error) => {
        if (active) {
          setTemplates([]);
          setTemplatePagination(null);
          setTemplatesError(error.message || "Unable to load email templates.");
        }
      })
      .finally(() => { if (active) setTemplatesLoading(false); });
    return () => { active = false; };
  }, [templateSearch, templatePage, templateRefresh]);

  useEffect(() => {
    let active = true;
    getPlatformNotificationPreferences({
      search: preferenceSearch,
      page: preferencePage,
      pageSize: PAGE_SIZE,
    })
      .then((response) => {
        if (!active) return;
        if (response.success) {
          setPreferences(response.preferences || []);
          setPreferencesPagination(response.pagination || null);
          setUnsupportedCategories(response.unsupportedCategories || []);
        } else {
          setPreferences([]);
          setPreferencesPagination(null);
          setPreferencesError("The preference service returned an invalid response.");
        }
      })
      .catch((error) => {
        if (active) {
          setPreferences([]);
          setPreferencesPagination(null);
          setPreferencesError(error.message || "Unable to load notification preferences.");
        }
      })
      .finally(() => { if (active) setPreferencesLoading(false); });
    return () => { active = false; };
  }, [preferenceSearch, preferencePage, preferenceRefresh]);

  useEffect(() => {
    if (!selectedId) return undefined;
    let active = true;
    getPlatformNotification(selectedId)
      .then((response) => {
        if (!active) return;
        if (response.success) setNotificationDetail(response);
        else setDetailError("The notification service returned an invalid record.");
      })
      .catch((error) => {
        if (active) setDetailError(error.message || "Unable to load notification details.");
      })
      .finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selectedId, detailRetry]);

  useEffect(() => {
    if (!selectedTemplateId) return undefined;
    let active = true;
    getPlatformEmailTemplate(selectedTemplateId)
      .then((response) => {
        if (!active) return;
        if (response.success) setTemplateDetail(response);
        else setTemplateDetailError("The template service returned an invalid record.");
      })
      .catch((error) => {
        if (active) setTemplateDetailError(error.message || "Unable to load the email template.");
      })
      .finally(() => { if (active) setTemplateDetailLoading(false); });
    return () => { active = false; };
  }, [selectedTemplateId, templateDetailRetry]);

  const refreshAll = () => {
    setLoadingSummary(true);
    setLoadingOptions(true);
    setLoadingNotifications(true);
    setSummaryError("");
    setOptionsError("");
    setNotificationsError("");
    setRefreshKey((value) => value + 1);
    setTemplatesLoading(true);
    setTemplatesError("");
    setTemplateRefresh((value) => value + 1);
    setPreferencesLoading(true);
    setPreferencesError("");
    setPreferenceRefresh((value) => value + 1);
  };

  const openNotification = (id) => {
    setDetailLoading(true);
    setDetailError("");
    setNotificationDetail(null);
    setSelectedId(id);
  };

  const openTemplate = (id) => {
    setTemplateDetailLoading(true);
    setTemplateDetailError("");
    setTemplateDetail(null);
    setSelectedTemplateId(id);
  };

  const applyFilters = (event) => {
    event.preventDefault();
    setLoadingNotifications(true);
    setNotificationsError("");
    setPage(1);
    setFilters(Object.fromEntries(
      Object.entries(draft).map(([key, value]) => [key, value.trim()]),
    ));
  };

  const clearFilters = () => {
    setLoadingNotifications(true);
    setNotificationsError("");
    setDraft(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const changePage = (nextPage) => {
    setLoadingNotifications(true);
    setNotificationsError("");
    setPage(nextPage);
  };

  const applyTemplateSearch = (event) => {
    event.preventDefault();
    setTemplatesLoading(true);
    setTemplatesError("");
    setTemplatePage(1);
    setTemplateSearch(templateSearchDraft.trim());
  };

  const applyPreferenceSearch = (event) => {
    event.preventDefault();
    setPreferencesLoading(true);
    setPreferencesError("");
    setPreferencePage(1);
    setPreferenceSearch(preferenceSearchDraft.trim());
  };

  const retryNotificationDetail = () => {
    setDetailLoading(true);
    setDetailError("");
    setDetailRetry((value) => value + 1);
  };
  const retryTemplateDetail = () => {
    setTemplateDetailLoading(true);
    setTemplateDetailError("");
    setTemplateDetailRetry((value) => value + 1);
  };

  const updateFilter = (key) => (event) =>
    setDraft((current) => ({ ...current, [key]: event.target.value }));
  const summaryValue = (key) => (
    loadingSummary ? "…" : summary?.[key] ?? "—"
  );

  return (
    <div className={classes("space-y-6", darkMode ? "text-slate-100" : "text-slate-900")}>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-red-400">Platform communications</p>
          <h2 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Notifications</h2>
          <p className={`mt-2 max-w-3xl text-sm ${muted(darkMode)}`}>
            Read-only monitoring of persisted email attempts, queued reminders, business reminder templates, and supported reminder preferences.
          </p>
        </div>
        <button type="button" className={`inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-xl border px-3 text-sm font-semibold hover:bg-white/5 sm:self-auto ${darkMode ? "border-white/10" : "border-slate-300"}`} onClick={refreshAll} aria-label="Refresh notification data">
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </button>
      </header>

      <div className={`overflow-x-auto rounded-2xl border p-1 ${surface(darkMode)}`} role="tablist" aria-label="Notification management sections">
        <div className="flex min-w-max gap-1">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`notification-tab-${tab.id}`}
              aria-selected={activeTab === tab.id}
              className={`min-h-10 rounded-xl px-3 text-sm font-semibold ${activeTab === tab.id ? "bg-[#E50914] text-white" : muted(darkMode)}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {summaryError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm" role="alert">
          {summaryError}
          <button type="button" className="ml-3 font-bold text-red-400" onClick={refreshAll}>Retry</button>
        </div>
      )}

      {activeTab === "overview" && (
        <div className="space-y-5">
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Notification summary">
            <SummaryCard label="Total email notifications" value={summaryValue("totalNotifications")} icon={Bell} darkMode={darkMode} />
            <SummaryCard label="Accepted by SMTP" value={summaryValue("smtpAccepted")} note="Acceptance is not proof of delivery" icon={Mail} darkMode={darkMode} />
            <SummaryCard label="Pending notifications" value={summaryValue("pending")} icon={Clock3} darkMode={darkMode} />
            <SummaryCard label="Failed submissions" value={summaryValue("failed")} icon={ShieldCheck} darkMode={darkMode} />
            <SummaryCard label="Skipped / disabled" value={summaryValue("skipped")} icon={Bell} darkMode={darkMode} />
            <SummaryCard label="Provider-confirmed deliveries" value={summary?.deliveryConfirmationAvailable ? summaryValue("delivered") : loadingSummary ? "…" : "Not tracked"} note="The current provider does not confirm delivery" icon={Mail} darkMode={darkMode} />
            <SummaryCard label="SMTP acceptance rate" value={summary?.smtpAcceptanceRate == null ? loadingSummary ? "…" : "Not available" : `${summary.smtpAcceptanceRate}%`} note="Accepted ÷ (accepted + failed); excludes pending/unknown/skipped" icon={ActivityIcon} darkMode={darkMode} />
            <SummaryCard label="Unknown outcomes" value={summaryValue("outcomeUnknown")} icon={Clock3} darkMode={darkMode} />
          </section>
          <section className={`rounded-2xl border p-4 sm:p-5 ${surface(darkMode)}`}>
            <div className="mb-4">
              <h3 className="text-lg font-black">Recent email notifications</h3>
              <p className={`mt-1 text-xs ${muted(darkMode)}`}>Latest persisted email attempts and reminders without an attempt record.</p>
            </div>
            <NotificationsTable
              records={summary?.recentNotifications || []}
              pagination={null}
              page={1}
              loading={loadingSummary}
              error={summaryError}
              onOpen={openNotification}
              onPageChange={() => {}}
              darkMode={darkMode}
            />
          </section>
        </div>
      )}

      {(activeTab === "history" || activeTab === "delivery") && (
        <div className="space-y-4">
          {activeTab === "delivery" && (
            <section className={`rounded-2xl border p-4 ${surface(darkMode)}`}>
              <h3 className="font-bold">Delivery status definitions</h3>
              <p className={`mt-2 text-sm ${muted(darkMode)}`}>
                SMTP_ACCEPTED means the SMTP server accepted the message for processing. No delivery, open, or bounce confirmation is persisted by the current integration.
              </p>
            </section>
          )}
          {optionsError && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm" role="alert">
              {optionsError}
              <button type="button" className="ml-3 font-bold" onClick={refreshAll}>Retry filters</button>
            </div>
          )}
          <form className={`grid gap-3 rounded-2xl border p-4 sm:grid-cols-2 xl:grid-cols-4 ${surface(darkMode)}`} onSubmit={applyFilters}>
            <label className="sm:col-span-2">
              <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Search subject or reference</span>
              <span className="relative block">
                <Search size={15} className={`absolute left-3 top-1/2 -translate-y-1/2 ${muted(darkMode)}`} aria-hidden="true" />
                <input aria-label="Search notification subject or reference" className={`${input(darkMode)} pl-9`} value={draft.search} onChange={updateFilter("search")} maxLength={120} />
              </span>
            </label>
            <label>
              <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Notification type</span>
              <select aria-label="Notification type" className={input(darkMode)} value={draft.type} onChange={updateFilter("type")} disabled={loadingOptions}>
                <option value="">All recorded types</option>
                {(options?.types || []).map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </label>
            <label>
              <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Delivery status</span>
              <select aria-label="Notification delivery status" className={input(darkMode)} value={draft.status} onChange={updateFilter("status")} disabled={loadingOptions}>
                <option value="">All recorded statuses</option>
                {(options?.statuses || []).map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
              </select>
            </label>
            <label>
              <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Recipient category</span>
              <select aria-label="Notification recipient category" className={input(darkMode)} value={draft.recipientCategory} onChange={updateFilter("recipientCategory")} disabled={loadingOptions}>
                <option value="">All recorded categories</option>
                {(options?.recipientCategories || []).map((category) => <option key={category} value={category}>{category.replaceAll("_", " ")}</option>)}
              </select>
            </label>
            <label>
              <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Organisation</span>
              <select aria-label="Notification organisation" className={input(darkMode)} value={draft.organisationId} onChange={updateFilter("organisationId")} disabled={loadingOptions}>
                <option value="">All organisations</option>
                {(options?.organisations || []).map((organisation) => <option key={organisation.id} value={organisation.id}>{organisation.name}</option>)}
              </select>
            </label>
            <label>
              <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>From date</span>
              <input aria-label="Notification date from" type="date" className={input(darkMode)} value={draft.dateFrom} onChange={updateFilter("dateFrom")} />
            </label>
            <label>
              <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>To date</span>
              <input aria-label="Notification date to" type="date" className={input(darkMode)} value={draft.dateTo} onChange={updateFilter("dateTo")} />
            </label>
            <div className="flex flex-wrap items-end gap-2 xl:col-span-4">
              <button type="submit" className="min-h-10 rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white hover:bg-red-600">Apply filters</button>
              <button type="button" className={`min-h-10 rounded-xl border px-4 text-sm font-semibold ${darkMode ? "border-white/10" : "border-slate-300"}`} onClick={clearFilters}>Clear</button>
            </div>
          </form>
          {notificationsError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm" role="alert">
              {notificationsError}
              <button type="button" className="ml-3 font-bold text-red-400" onClick={refreshAll}>Retry</button>
            </div>
          )}
          <NotificationsTable
            records={notifications}
            pagination={pagination}
            page={page}
            loading={loadingNotifications}
            error={notificationsError}
            onOpen={openNotification}
            onPageChange={changePage}
            darkMode={darkMode}
            deliveryOnly={activeTab === "delivery"}
          />
        </div>
      )}

      {activeTab === "templates" && (
        <div className="space-y-4">
          <section className={`rounded-2xl border p-4 ${surface(darkMode)}`}>
            <h3 className="font-bold">Existing organisation reminder templates</h3>
            <p className={`mt-2 text-sm ${muted(darkMode)}`}>
              Templates are read-only in Platform Admin. Core account, invoice, payment, and receipt email content is code-managed; this view does not change it or expose rendered recipient content.
            </p>
          </section>
          <form className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row ${surface(darkMode)}`} onSubmit={applyTemplateSearch}>
            <label className="flex-1">
              <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Search template, category, or organisation</span>
              <input aria-label="Search email templates" className={input(darkMode)} value={templateSearchDraft} onChange={(event) => setTemplateSearchDraft(event.target.value)} maxLength={120} />
            </label>
            <button type="submit" className="min-h-10 self-end rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white">Search</button>
          </form>
          {templatesError && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm" role="alert">{templatesError}<button type="button" className="ml-3 font-bold" onClick={() => { setTemplatesLoading(true); setTemplatesError(""); setTemplateRefresh((value) => value + 1); }}>Retry</button></div>}
          {templatesLoading ? (
            <div className="grid gap-3 md:grid-cols-2" role="status" aria-label="Loading email templates">{[1, 2, 3, 4].map((item) => <div key={item} className={`h-36 animate-pulse rounded-2xl border ${surface(darkMode)}`} />)}</div>
          ) : templates.length === 0 ? (
            <p className={`rounded-2xl border p-8 text-center text-sm ${surface(darkMode)} ${muted(darkMode)}`} role="status">No organisation email reminder templates are recorded.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {templates.map((template) => (
                <article key={template.id} className={`rounded-2xl border p-4 ${surface(darkMode)}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold">{template.name}</p>
                      <p className={`mt-1 text-xs ${muted(darkMode)}`}>{template.organisation?.name || "Organisation unavailable"} · {template.category}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${template.isActive ? "bg-emerald-500/10 text-emerald-500" : "bg-slate-500/10 text-slate-400"}`}>{template.isActive ? "Active" : "Inactive"}</span>
                  </div>
                  <p className={`mt-3 line-clamp-2 text-sm ${muted(darkMode)}`}>{template.subject || "Subject not recorded"} · {template.bodyPreview}</p>
                  <p className={`mt-2 text-xs ${muted(darkMode)}`}>Updated {formatDate(template.updatedAt)}</p>
                  <button type="button" className="mt-3 text-sm font-bold text-red-400 hover:underline" onClick={() => openTemplate(template.id)}>Preview</button>
                </article>
              ))}
            </div>
          )}
          {templatePagination?.total > 0 && (
            <nav className="flex items-center justify-between gap-3" aria-label="Email template pagination">
              <p className={`text-xs ${muted(darkMode)}`}>Page {templatePagination.page} of {templatePagination.totalPages} · {templatePagination.total} templates</p>
              <div className="flex gap-2">
                <button type="button" className="rounded-lg border border-white/10 px-3 py-2 text-xs disabled:opacity-40" disabled={templatePage <= 1 || templatesLoading} onClick={() => { setTemplatesLoading(true); setTemplatePage((value) => Math.max(1, value - 1)); }}>Previous</button>
                <button type="button" className="rounded-lg border border-white/10 px-3 py-2 text-xs disabled:opacity-40" disabled={templatePage >= templatePagination.totalPages || templatesLoading} onClick={() => { setTemplatesLoading(true); setTemplatePage((value) => value + 1); }}>Next</button>
              </div>
            </nav>
          )}
        </div>
      )}

      {activeTab === "preferences" && (
        <div className="space-y-4">
          <section className={`rounded-2xl border p-4 ${surface(darkMode)}`}>
            <h3 className="font-bold">Supported preference data</h3>
            <p className={`mt-2 text-sm ${muted(darkMode)}`}>
              The current schema stores organisation automatic-reminder escalation settings only. Other category-specific email preferences are not centrally persisted. This page is read-only and does not override organisation choices.
            </p>
            {unsupportedCategories.length > 0 && <p className={`mt-2 text-xs ${muted(darkMode)}`}>Not separately configurable: {unsupportedCategories.join(", ")}.</p>}
          </section>
          <form className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row ${surface(darkMode)}`} onSubmit={applyPreferenceSearch}>
            <label className="flex-1">
              <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Filter by organisation</span>
              <input aria-label="Search notification preferences" className={input(darkMode)} value={preferenceSearchDraft} onChange={(event) => setPreferenceSearchDraft(event.target.value)} maxLength={120} />
            </label>
            <button type="submit" className="min-h-10 self-end rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white">Search</button>
          </form>
          {preferencesError && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm" role="alert">{preferencesError}<button type="button" className="ml-3 font-bold" onClick={() => { setPreferencesLoading(true); setPreferencesError(""); setPreferenceRefresh((value) => value + 1); }}>Retry</button></div>}
          <section className={`overflow-hidden rounded-2xl border ${surface(darkMode)}`} aria-label="Organisation email reminder preferences">
            {preferencesLoading ? (
              <div className="space-y-3 p-5" role="status" aria-label="Loading notification preferences">{[1, 2, 3].map((item) => <div key={item} className="h-12 animate-pulse rounded-lg bg-slate-500/10" />)}</div>
            ) : preferences.length === 0 ? (
              <p className={`p-8 text-center text-sm ${muted(darkMode)}`} role="status">No persisted organisation reminder preferences match this search.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead className={darkMode ? "bg-[#0B1729] text-slate-400" : "bg-slate-50 text-slate-500"}>
                    <tr>{["Organisation", "Preference", "Value", "Last updated"].map((heading) => <th key={heading} scope="col" className="px-4 py-3 text-xs font-bold uppercase tracking-wide">{heading}</th>)}</tr>
                  </thead>
                  <tbody className={darkMode ? "divide-y divide-white/5" : "divide-y divide-slate-100"}>
                    {preferences.map((preference) => (
                      <tr key={preference.organisation.id}>
                        <td className="px-4 py-3 font-semibold">{preference.organisation.name}</td>
                        <td className="px-4 py-3">Automatic reminders</td>
                        <td className="px-4 py-3">{preference.automaticReminders.enabled ? "Enabled" : "Disabled"} · escalation after {preference.automaticReminders.escalationDays} days</td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs">{formatDate(preference.updatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {preferencesPagination?.total > 0 && (
              <nav className={`flex items-center justify-between gap-3 border-t px-4 py-3 ${darkMode ? "border-white/10" : "border-slate-200"}`} aria-label="Notification preference pagination">
                <p className={`text-xs ${muted(darkMode)}`}>Page {preferencesPagination.page} of {preferencesPagination.totalPages} · {preferencesPagination.total} organisations</p>
                <div className="flex gap-2">
                  <button type="button" className="rounded-lg border border-white/10 px-3 py-2 text-xs disabled:opacity-40" disabled={preferencePage <= 1 || preferencesLoading} onClick={() => { setPreferencesLoading(true); setPreferencePage((value) => Math.max(1, value - 1)); }}>Previous</button>
                  <button type="button" className="rounded-lg border border-white/10 px-3 py-2 text-xs disabled:opacity-40" disabled={preferencePage >= preferencesPagination.totalPages || preferencesLoading} onClick={() => { setPreferencesLoading(true); setPreferencePage((value) => value + 1); }}>Next</button>
                </div>
              </nav>
            )}
          </section>
        </div>
      )}

      <NotificationDetails
        notification={notificationDetail}
        loading={detailLoading}
        error={detailError}
        onRetry={retryNotificationDetail}
        onClose={() => {
          setSelectedId("");
          setNotificationDetail(null);
          setDetailError("");
        }}
        darkMode={darkMode}
      />
      <TemplatePreview
        template={templateDetail}
        loading={templateDetailLoading}
        error={templateDetailError}
        onRetry={retryTemplateDetail}
        onClose={() => {
          setSelectedTemplateId("");
          setTemplateDetail(null);
          setTemplateDetailError("");
        }}
        darkMode={darkMode}
      />
    </div>
  );
}

function ActivityIcon({ size, ...props }) {
  return <Bell size={size} {...props} />;
}
