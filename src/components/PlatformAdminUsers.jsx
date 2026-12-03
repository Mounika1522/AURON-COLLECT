import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import {
  activatePlatformBusinessUser,
  deactivatePlatformBusinessUser,
  getPlatformBusinessUser,
  getPlatformBusinessUsers,
} from "../services/platform-admin-users";

const PAGE_SIZE = 25;

const canManageBusinessUsers = (admin) =>
  String(admin?.role || "").trim().toUpperCase() === "PLATFORM_ADMIN" ||
  (Array.isArray(admin?.permissions) &&
    admin.permissions.includes("users.manage"));

const formatDate = (value, includeTime = false) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    ...(includeTime ? { timeStyle: "short" } : {}),
  }).format(date);
};

const inputClass = (darkMode) =>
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

function StatusBadge({ active }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${
        active
          ? "bg-emerald-500/10 text-emerald-500"
          : "bg-red-500/10 text-red-400"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          active ? "bg-emerald-500" : "bg-red-400"
        }`}
      />
      {active ? "Active" : "Inactive"}
    </span>
  );
}

function Pagination({ pagination, onPageChange, darkMode }) {
  return (
    <nav
      className={`flex flex-col gap-3 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
        darkMode ? "border-white/10" : "border-slate-200"
      }`}
      aria-label="Business user pages"
    >
      <p className={`text-xs ${mutedClass(darkMode)}`}>
        {pagination.total === 0
          ? "0 records"
          : `Page ${pagination.page} of ${Math.max(1, pagination.totalPages)} · ${pagination.total} records`}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/10 px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"
          disabled={pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}
        >
          <ChevronLeft size={14} aria-hidden="true" /> Previous
        </button>
        <button
          type="button"
          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/10 px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"
          disabled={
            pagination.totalPages === 0 ||
            pagination.page >= pagination.totalPages
          }
          onClick={() => onPageChange(pagination.page + 1)}
        >
          Next <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}

function UserDetails({ userId, darkMode, canManage, onBack, onRequestStatusChange }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getPlatformBusinessUser(userId)
      .then((response) => {
        if (active) setDetail(response);
      })
      .catch((requestError) => {
        if (active) {
          setError(requestError.message || "Unable to load business user.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const panelClass = `rounded-2xl border p-5 sm:p-6 ${cardClass(darkMode)}`;
  if (loading) {
    return (
      <section className={panelClass} aria-label="Loading business user details">
        <div className="h-6 w-40 animate-pulse rounded bg-slate-500/20" />
        <div className="mt-5 h-24 animate-pulse rounded-xl bg-slate-500/10" />
        <p className={`mt-4 text-sm ${mutedClass(darkMode)}`} role="status">
          Loading business user details…
        </p>
      </section>
    );
  }
  if (error || !detail?.user) {
    return (
      <section className={panelClass}>
        <button
          type="button"
          onClick={onBack}
          className="mb-5 inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-red-400 hover:bg-red-500/10"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to users
        </button>
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
          {error || "Business user details are unavailable."}
        </p>
      </section>
    );
  }

  const { user, activity = [] } = detail;
  const fields = [
    ["Name", user.name],
    ["Email", user.email],
    ["Business role", user.role],
    ["Account status", user.isActive ? "Active" : "Inactive"],
    ["Registered", formatDate(user.createdAt, true)],
  ];

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-red-400 hover:bg-red-500/10"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to business users
      </button>
      <section className={`rounded-2xl border p-5 sm:p-6 ${cardClass(darkMode)}`}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-red-500/10 text-red-400">
              <UserRound size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">
                Business user profile
              </p>
              <h2 className="mt-1 break-words text-2xl font-black">{user.name}</h2>
              <p className={`mt-1 break-all text-sm ${mutedClass(darkMode)}`}>
                {user.email}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <StatusBadge active={user.isActive} />
            {canManage && (
              <button
                type="button"
                onClick={() => onRequestStatusChange(user)}
                className={`min-h-10 rounded-xl border px-3 text-xs font-bold ${
                  user.isActive
                    ? "border-red-500/30 text-red-400 hover:bg-red-500/10"
                    : "border-emerald-500/30 text-emerald-500 hover:bg-emerald-500/10"
                }`}
              >
                {user.isActive ? "Deactivate account" : "Activate account"}
              </button>
            )}
          </div>
        </div>
        <dl className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {fields.map(([label, value]) => (
            <div key={label} className={`rounded-xl border p-3 ${cardClass(darkMode)}`}>
              <dt className={`text-xs font-semibold ${mutedClass(darkMode)}`}>{label}</dt>
              <dd className="mt-1 break-words text-sm font-semibold">
                {label === "Account status" ? (
                  <StatusBadge active={user.isActive} />
                ) : value || "—"}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={`rounded-2xl border p-5 sm:p-6 ${cardClass(darkMode)}`}>
        <div className="flex items-center gap-2">
          <ShieldCheck size={18} className="text-red-400" aria-hidden="true" />
          <h3 className="font-bold">Organisation</h3>
        </div>
        {user.organisation ? (
          <dl className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <dt className={`text-xs ${mutedClass(darkMode)}`}>Name</dt>
              <dd className="mt-1 text-sm font-semibold">{user.organisation.name}</dd>
            </div>
            <div>
              <dt className={`text-xs ${mutedClass(darkMode)}`}>Status</dt>
              <dd className="mt-1 text-sm font-semibold">{user.organisation.status}</dd>
            </div>
            <div>
              <dt className={`text-xs ${mutedClass(darkMode)}`}>Registered</dt>
              <dd className="mt-1 text-sm font-semibold">
                {formatDate(user.organisation.createdAt, true)}
              </dd>
            </div>
          </dl>
        ) : (
          <p className={`mt-3 text-sm ${mutedClass(darkMode)}`}>
            Organisation information is unavailable.
          </p>
        )}
      </section>

      <section className={`rounded-2xl border p-5 sm:p-6 ${cardClass(darkMode)}`}>
        <h3 className="font-bold">Relevant activity</h3>
        {activity.length ? (
          <ol className="mt-4 divide-y divide-white/10">
            {activity.map((event, index) => (
              <li
                key={`${event.source}-${event.action}-${event.createdAt}-${index}`}
                className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-semibold">{event.action}</p>
                  <p className={`text-xs ${mutedClass(darkMode)}`}>
                    {event.source}
                    {event.actor ? ` · ${event.actor}` : ""}
                  </p>
                </div>
                <time className={`text-xs ${mutedClass(darkMode)}`}>
                  {formatDate(event.createdAt, true)}
                </time>
              </li>
            ))}
          </ol>
        ) : (
          <p className={`mt-3 text-sm ${mutedClass(darkMode)}`}>
            No relevant activity is recorded for this user.
          </p>
        )}
      </section>
      <p className={`text-xs ${mutedClass(darkMode)}`}>
        Last login is not displayed because reliable login-time tracking is not available.
      </p>
    </div>
  );
}

export default function PlatformAdminUsers({ darkMode, admin }) {
  const [draft, setDraft] = useState({
    search: "",
    organisationId: "",
    role: "",
    status: "",
    registeredFrom: "",
    registeredTo: "",
  });
  const [filters, setFilters] = useState(draft);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [detailRefreshKey, setDetailRefreshKey] = useState(0);
  const [listRefreshKey, setListRefreshKey] = useState(0);
  const [actionTarget, setActionTarget] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [noticeError, setNoticeError] = useState("");
  const canManage = canManageBusinessUsers(admin);
  const themeCard = cardClass(darkMode);
  const muted = mutedClass(darkMode);

  useEffect(() => {
    let active = true;
    getPlatformBusinessUsers({ ...filters, page, pageSize: PAGE_SIZE })
      .then((response) => {
        if (active) setResult(response);
      })
      .catch((requestError) => {
        if (active) {
          setError(requestError.message || "Unable to load business users.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, page, listRefreshKey]);

  const updateDraft = (key, value) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const applyFilters = (event) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    setNotice("");
    setNoticeError("");
    setPage(1);
    setFilters({
      search: draft.search.trim(),
      organisationId: draft.organisationId,
      role: draft.role,
      status: draft.status,
      registeredFrom: draft.registeredFrom,
      registeredTo: draft.registeredTo,
    });
  };

  const clearFilters = () => {
    const empty = {
      search: "",
      organisationId: "",
      role: "",
      status: "",
      registeredFrom: "",
      registeredTo: "",
    };
    setDraft(empty);
    setLoading(true);
    setError("");
    setFilters(empty);
    setPage(1);
    setNotice("");
    setNoticeError("");
  };

  const refresh = () => {
    setLoading(true);
    setError("");
    setNotice("");
    setNoticeError("");
    setListRefreshKey((current) => current + 1);
  };

  const confirmStatusChange = async () => {
    if (!actionTarget || actionLoading) return;
    const activating = !actionTarget.isActive;
    setActionLoading(true);
    setNoticeError("");
    try {
      const request = activating
        ? activatePlatformBusinessUser
        : deactivatePlatformBusinessUser;
      const response = await request(actionTarget.id);
      setActionTarget(null);
      setLoading(true);
      setNotice(response.message || `Business user ${activating ? "activated" : "deactivated"}.`);
      setListRefreshKey((current) => current + 1);
      if (selectedUserId === actionTarget.id) {
        setDetailRefreshKey((current) => current + 1);
      }
    } catch (requestError) {
      setNoticeError(requestError.message || "Unable to change account status.");
      setActionTarget(null);
    } finally {
      setActionLoading(false);
    }
  };

  const users = Array.isArray(result?.users) ? result.users : [];
  const pagination = result?.pagination || {
    page,
    totalPages: 0,
    total: 0,
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#E50914]">
            Platform module
          </p>
          <h2 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">
            Business Users
          </h2>
          <p className={`mt-2 max-w-2xl text-sm leading-6 ${muted}`}>
            Manage business employee accounts across organisations. Customer portal accounts are not included.
          </p>
        </div>
        {!selectedUserId && (
          <button
            type="button"
            onClick={refresh}
            disabled={loading}
            className="inline-flex min-h-10 items-center gap-2 self-start rounded-xl border border-slate-300/30 px-3 py-2 text-xs font-semibold transition hover:border-red-500/40 disabled:cursor-wait disabled:opacity-60 sm:self-auto"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} aria-hidden="true" />
            Refresh
          </button>
        )}
      </header>

      {notice && (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-500" role="status">
          {notice}
        </p>
      )}
      {noticeError && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400" role="alert">
          {noticeError}
        </p>
      )}

      {selectedUserId ? (
        <UserDetails
          key={`${selectedUserId}-${detailRefreshKey}`}
          userId={selectedUserId}
          darkMode={darkMode}
          canManage={canManage}
          onBack={() => setSelectedUserId("")}
          onRequestStatusChange={setActionTarget}
        />
      ) : (
        <>
          <form
            onSubmit={applyFilters}
            className={`grid gap-3 rounded-2xl border p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-4 ${themeCard}`}
            aria-label="Business user filters"
          >
            <label className="sm:col-span-2 xl:col-span-2">
              <span className={`mb-1.5 block text-xs font-semibold ${muted}`}>Search</span>
              <span className="relative block">
                <Search size={16} className={`absolute left-3 top-1/2 -translate-y-1/2 ${muted}`} aria-hidden="true" />
                <input
                  type="search"
                  maxLength={120}
                  value={draft.search}
                  onChange={(event) => updateDraft("search", event.target.value)}
                  placeholder="Search name, email, or organisation"
                  className={`${inputClass(darkMode)} pl-9`}
                />
              </span>
            </label>
            <label>
              <span className={`mb-1.5 block text-xs font-semibold ${muted}`}>Organisation</span>
              <select
                value={draft.organisationId}
                onChange={(event) => updateDraft("organisationId", event.target.value)}
                className={inputClass(darkMode)}
              >
                <option value="">All organisations</option>
                {(result?.organisations || []).map((organisation) => (
                  <option key={organisation.id} value={organisation.id}>{organisation.name}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={`mb-1.5 block text-xs font-semibold ${muted}`}>Business role</span>
              <select
                value={draft.role}
                onChange={(event) => updateDraft("role", event.target.value)}
                className={inputClass(darkMode)}
              >
                <option value="">All roles</option>
                {(result?.roles || []).map((role) => (
                  <option key={role} value={role}>{role}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={`mb-1.5 block text-xs font-semibold ${muted}`}>Account status</span>
              <select
                value={draft.status}
                onChange={(event) => updateDraft("status", event.target.value)}
                className={inputClass(darkMode)}
              >
                <option value="">All statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </label>
            <label>
              <span className={`mb-1.5 block text-xs font-semibold ${muted}`}>Registered from</span>
              <input
                type="date"
                value={draft.registeredFrom}
                onChange={(event) => updateDraft("registeredFrom", event.target.value)}
                className={inputClass(darkMode)}
                aria-label="Registration date from"
              />
            </label>
            <label>
              <span className={`mb-1.5 block text-xs font-semibold ${muted}`}>Registered to</span>
              <input
                type="date"
                value={draft.registeredTo}
                onChange={(event) => updateDraft("registeredTo", event.target.value)}
                className={inputClass(darkMode)}
                aria-label="Registration date to"
              />
            </label>
            <div className="flex flex-wrap items-end gap-2 sm:col-span-2 xl:col-span-4">
              <button
                type="submit"
                className="min-h-10 rounded-xl bg-[#E50914] px-4 text-xs font-bold text-white transition hover:bg-red-700"
              >
                Apply filters
              </button>
              <button
                type="button"
                onClick={clearFilters}
                className="min-h-10 rounded-xl border border-slate-300/30 px-4 text-xs font-semibold"
              >
                Clear
              </button>
            </div>
          </form>

          <section className={`overflow-hidden rounded-2xl border ${themeCard}`} aria-label="Business users">
            {error ? (
              <div className="p-6 text-center">
                <p className="text-sm text-red-400" role="alert">{error}</p>
                <button
                  type="button"
                  onClick={refresh}
                  className="mt-3 min-h-10 rounded-xl border border-red-500/30 px-4 text-xs font-bold text-red-400"
                >
                  Try again
                </button>
              </div>
            ) : loading ? (
              <div className="space-y-3 p-4" role="status" aria-label="Loading business users">
                {[1, 2, 3, 4, 5].map((row) => (
                  <div key={row} className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[1, 2, 3, 4, 5].map((cell) => (
                      <div key={cell} className="h-9 animate-pulse rounded-lg bg-slate-500/10" />
                    ))}
                  </div>
                ))}
                <p className={`text-center text-sm ${muted}`}>Loading business users…</p>
              </div>
            ) : users.length === 0 ? (
              <div className="px-5 py-12 text-center" role="status">
                <UserRound size={24} className={`mx-auto ${muted}`} aria-hidden="true" />
                <p className="mt-3 font-semibold">No business users found</p>
                <p className={`mt-1 text-sm ${muted}`}>
                  Try changing the search or filters. Customer portal accounts are excluded.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead className={darkMode ? "bg-white/[0.03]" : "bg-slate-50"}>
                    <tr className={`border-b text-xs uppercase tracking-wide ${darkMode ? "border-white/10 text-slate-400" : "border-slate-200 text-slate-500"}`}>
                      <th scope="col" className="px-4 py-3">Business user</th>
                      <th scope="col" className="px-4 py-3">Organisation</th>
                      <th scope="col" className="px-4 py-3">Role</th>
                      <th scope="col" className="px-4 py-3">Status</th>
                      <th scope="col" className="px-4 py-3">Registered</th>
                      <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${darkMode ? "divide-white/10" : "divide-slate-100"}`}>
                    {users.map((user) => (
                      <tr key={user.id} className={darkMode ? "hover:bg-white/[0.025]" : "hover:bg-slate-50"}>
                        <td className="px-4 py-3">
                          <p className="font-semibold">{user.name}</p>
                          <p className={`mt-0.5 text-xs ${muted}`}>{user.email}</p>
                        </td>
                        <td className="px-4 py-3">{user.organisation?.name || "—"}</td>
                        <td className="px-4 py-3">{user.role}</td>
                        <td className="px-4 py-3"><StatusBadge active={user.isActive} /></td>
                        <td className="px-4 py-3">{formatDate(user.createdAt)}</td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedUserId(user.id)}
                            className="min-h-9 rounded-lg px-3 text-xs font-bold text-red-400 hover:bg-red-500/10"
                          >
                            View details
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => setActionTarget(user)}
                              className={`ml-1 min-h-9 rounded-lg px-3 text-xs font-bold ${
                                user.isActive ? "text-red-400" : "text-emerald-500"
                              } hover:bg-white/5`}
                            >
                              {user.isActive ? "Deactivate" : "Activate"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pagination
                  pagination={pagination}
                  onPageChange={(nextPage) => {
                    setLoading(true);
                    setError("");
                    setPage(nextPage);
                  }}
                  darkMode={darkMode}
                />
              </div>
            )}
          </section>
          <p className={`text-xs ${muted}`}>
            Last login is not shown because reliable login-time tracking is not available.
          </p>
        </>
      )}

      {actionTarget && (
        <div
          className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/70 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !actionLoading) setActionTarget(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="business-user-status-title"
            className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl sm:p-6 ${themeCard}`}
          >
            <h2 id="business-user-status-title" className="text-lg font-black">
              {actionTarget.isActive ? "Deactivate business user?" : "Activate business user?"}
            </h2>
            <p className={`mt-2 text-sm leading-6 ${muted}`}>
              {actionTarget.isActive
                ? `This disables sign-in for ${actionTarget.name} and invalidates their existing sessions.`
                : `This enables sign-in for ${actionTarget.name}.`}
              {actionTarget.isActive &&
              ["OWNER", "ADMIN"].includes(actionTarget.role)
                ? " The change will be rejected if this is the organisation’s last active OWNER or ADMIN."
                : ""}
            </p>
            <div className="mt-5 flex flex-col-reverse justify-end gap-2 sm:flex-row">
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => setActionTarget(null)}
                className="min-h-10 rounded-xl border border-slate-300/30 px-4 text-sm font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={confirmStatusChange}
                className={`min-h-10 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-50 ${
                  actionTarget.isActive ? "bg-red-600 hover:bg-red-700" : "bg-emerald-600 hover:bg-emerald-700"
                }`}
              >
                {actionLoading
                  ? "Saving…"
                  : actionTarget.isActive
                    ? "Confirm deactivation"
                    : "Confirm activation"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
