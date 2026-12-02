import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
} from "lucide-react";
import { canViewPlatformAdminModule } from "../services/platform-admin-navigation";
import {
  getPlatformOrganisation,
  getPlatformOrganisationActivity,
  getPlatformOrganisationSubscription,
  getPlatformOrganisationUsers,
  getPlatformOrganisations,
  reactivatePlatformOrganisation,
  suspendPlatformOrganisation,
} from "../services/platform-admin-organisations";

const PAGE_SIZE = 25;

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
};

const classNames = (...values) => values.filter(Boolean).join(" ");

function StatusBadge({ status }) {
  const active = status === "ACTIVE";
  return (
    <span
      className={classNames(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold",
        active
          ? "bg-emerald-500/10 text-emerald-500"
          : "bg-red-500/10 text-red-400",
      )}
    >
      <span className={classNames("h-1.5 w-1.5 rounded-full", active ? "bg-emerald-500" : "bg-red-400")} />
      {active ? "Active" : "Suspended"}
    </span>
  );
}

function Panel({ title, icon: Icon, children, darkMode = true }) {
  return (
    <section className={classNames(
      "rounded-2xl border p-5 sm:p-6",
      darkMode
        ? "border-white/10 bg-[#102139]"
        : "border-slate-200 bg-white shadow-sm",
    )}>
      <div className="mb-4 flex items-center gap-2">
        {Icon && <Icon aria-hidden="true" size={18} className="text-red-400" />}
        <h3 className="font-bold">{title}</h3>
      </div>
      {children}
    </section>
  );
}

function EmptyState({ children }) {
  return (
    <p className="rounded-xl border border-dashed border-white/15 px-4 py-6 text-center text-sm text-slate-400" role="status">
      {children}
    </p>
  );
}

function Pagination({ pagination, onPageChange }) {
  if (!pagination || pagination.totalPages <= 1) return null;
  return (
    <nav className="flex items-center justify-between gap-3 border-t border-white/10 px-4 py-3" aria-label="Organisation pages">
      <p className="text-xs text-slate-400">
        Page {pagination.page} of {pagination.totalPages} · {pagination.total} records
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/10 px-3 text-xs font-semibold disabled:opacity-40"
          disabled={pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}
        >
          <ChevronLeft size={14} aria-hidden="true" /> Previous
        </button>
        <button
          type="button"
          className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/10 px-3 text-xs font-semibold disabled:opacity-40"
          disabled={pagination.page >= pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
        >
          Next <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}

function OrganisationList({ darkMode, onSelect, refreshKey }) {
  const formSurface = darkMode
    ? "border-white/10 bg-[#102139]"
    : "border-slate-200 bg-white shadow-sm";
  const inputSurface = darkMode
    ? "border-white/10 bg-[#0B1729] text-slate-100"
    : "border-slate-300 bg-white text-slate-900";
  const mutedText = darkMode ? "text-slate-400" : "text-slate-500";
  const [filters, setFilters] = useState({
    search: "",
    status: "",
    registeredFrom: "",
    registeredTo: "",
  });
  const [draft, setDraft] = useState(filters);
  const [page, setPage] = useState(1);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getPlatformOrganisations({
      ...filters,
      page,
      pageSize: PAGE_SIZE,
    })
      .then((response) => {
        if (active) setResult(response);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || "Unable to load organisations.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, page, refreshKey, localRefresh]);

  const applyFilters = (event) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    setPage(1);
    setFilters({
      search: draft.search.trim(),
      status: draft.status,
      registeredFrom: draft.registeredFrom,
      registeredTo: draft.registeredTo,
    });
    setLocalRefresh((current) => current + 1);
  };

  const clearFilters = () => {
    const empty = { search: "", status: "", registeredFrom: "", registeredTo: "" };
    setLoading(true);
    setError("");
    setDraft(empty);
    setFilters(empty);
    setPage(1);
    setLocalRefresh((current) => current + 1);
  };
  const changePage = (nextPage) => {
    setLoading(true);
    setError("");
    setPage(nextPage);
  };

  return (
    <div className={classNames("space-y-6", darkMode ? "text-slate-100" : "text-slate-900")}>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-red-400">Platform management</p>
          <h2 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Organisations</h2>
          <p className="mt-2 text-sm text-slate-400">Review registered businesses and their platform status.</p>
        </div>
        <button
          type="button"
          className={classNames("inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-xl border px-3 text-sm font-semibold hover:bg-white/5 sm:self-auto", darkMode ? "border-white/10" : "border-slate-300")}
          onClick={() => {
            setLoading(true);
            setError("");
            setLocalRefresh((current) => current + 1);
          }}
          aria-label="Refresh organisations"
        >
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </button>
      </header>

      {result?.overview && (
        <section className="grid gap-3 sm:grid-cols-3" aria-label="Organisation totals">
          {[
            ["Registered organisations", result.overview.total],
            ["Active", result.overview.active],
            ["Suspended", result.overview.suspended],
          ].map(([label, count]) => (
            <article key={label} className={classNames("rounded-2xl border p-4 sm:p-5", formSurface)}>
              <p className={classNames("text-sm font-medium", mutedText)}>{label}</p>
              <p className="mt-2 text-2xl font-black">{count}</p>
            </article>
          ))}
        </section>
      )}

      <form onSubmit={applyFilters} className={classNames("grid gap-3 rounded-2xl border p-4 sm:grid-cols-2 xl:grid-cols-5", formSurface)}>
        <label className="sm:col-span-2 xl:col-span-2">
          <span className={classNames("mb-1.5 block text-xs font-semibold", mutedText)}>Search name, organisation ID, or email</span>
          <span className={classNames("flex min-h-10 items-center gap-2 rounded-xl border px-3", inputSurface)}>
            <Search size={16} aria-hidden="true" className="text-slate-500" />
            <input
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-500"
              maxLength={120}
              value={draft.search}
              onChange={(event) => setDraft((current) => ({ ...current, search: event.target.value }))}
              placeholder="Business name, ID, email"
            />
          </span>
        </label>
        <label>
          <span className={classNames("mb-1.5 block text-xs font-semibold", mutedText)}>Status</span>
          <select
            className={classNames("min-h-10 w-full rounded-xl border px-3 text-sm", inputSurface)}
            value={draft.status}
            onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value }))}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </label>
        <label>
          <span className={classNames("mb-1.5 block text-xs font-semibold", mutedText)}>Registered from</span>
          <input
            type="date"
            className={classNames("min-h-10 w-full rounded-xl border px-3 text-sm", inputSurface)}
            value={draft.registeredFrom}
            onChange={(event) => setDraft((current) => ({ ...current, registeredFrom: event.target.value }))}
          />
        </label>
        <label>
          <span className={classNames("mb-1.5 block text-xs font-semibold", mutedText)}>Registered to</span>
          <input
            type="date"
            className={classNames("min-h-10 w-full rounded-xl border px-3 text-sm", inputSurface)}
            value={draft.registeredTo}
            onChange={(event) => setDraft((current) => ({ ...current, registeredTo: event.target.value }))}
          />
        </label>
        <div className="flex items-end gap-2 sm:col-span-2 xl:col-span-5">
          <button type="submit" className="min-h-10 rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white hover:bg-red-700">
            Apply filters
          </button>
          <button type="button" className="min-h-10 rounded-xl border border-white/10 px-4 text-sm font-semibold hover:bg-white/5" onClick={clearFilters}>
            Clear
          </button>
        </div>
      </form>

      {error && <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300" role="alert">{error}</p>}
      <div className={classNames("overflow-hidden rounded-2xl border", formSurface)}>
        {loading ? (
          <p className={classNames("px-5 py-10 text-center text-sm", mutedText)} role="status">Loading organisations…</p>
        ) : !result?.organisations?.length ? (
          <EmptyState>No organisations match these filters.</EmptyState>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-left text-sm">
                <thead className={classNames("text-xs uppercase tracking-wide", darkMode ? "bg-white/[0.03] text-slate-400" : "bg-slate-50 text-slate-500")}>
                  <tr>
                    <th scope="col" className="px-4 py-3">Organisation</th>
                    <th scope="col" className="px-4 py-3">Business email</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    <th scope="col" className="px-4 py-3">Registered</th>
                    <th scope="col" className="px-4 py-3">Users / customers</th>
                    <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className={darkMode ? "divide-y divide-white/[0.06]" : "divide-y divide-slate-100"}>
                  {result.organisations.map((organisation) => (
                    <tr key={organisation.id} className="hover:bg-white/[0.025]">
                      <td className="max-w-72 px-4 py-4">
                        <p className="truncate font-semibold">{organisation.settings?.legalName || organisation.name}</p>
                        <p className={classNames("mt-1 truncate font-mono text-[11px]", mutedText)}>{organisation.id}</p>
                      </td>
                      <td className={classNames("px-4 py-4", darkMode ? "text-slate-300" : "text-slate-600")}>{organisation.settings?.businessEmail || "—"}</td>
                      <td className="px-4 py-4"><StatusBadge status={organisation.status} /></td>
                      <td className={classNames("whitespace-nowrap px-4 py-4", darkMode ? "text-slate-300" : "text-slate-600")}>{formatDate(organisation.createdAt)}</td>
                      <td className={classNames("px-4 py-4", darkMode ? "text-slate-300" : "text-slate-600")}>{organisation._count?.users ?? 0} / {organisation._count?.customers ?? 0}</td>
                      <td className="px-4 py-4 text-right">
                        <button
                          type="button"
                          className="min-h-9 rounded-lg border border-white/10 px-3 text-xs font-semibold hover:border-red-400/40 hover:text-red-300"
                          onClick={() => onSelect(organisation.id)}
                        >
                          View details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination pagination={result.pagination} onPageChange={changePage} />
          </>
        )}
      </div>
    </div>
  );
}

function OrganisationDetails({ organisationId, darkMode, admin, onBack, onChanged }) {
  const [detail, setDetail] = useState(null);
  const [usersData, setUsersData] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [activity, setActivity] = useState(null);
  const [usersPage, setUsersPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [sectionErrors, setSectionErrors] = useState({});
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [actionReason, setActionReason] = useState("");
  const [confirmAction, setConfirmAction] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const canReadUsers = canViewPlatformAdminModule(admin, "users");
  const canReadSubscription = canViewPlatformAdminModule(admin, "subscriptions");
  const canReadActivity = canViewPlatformAdminModule(admin, "audit");
  const canManage = Boolean(String(admin?.role || "").toUpperCase() === "PLATFORM_ADMIN" ||
    admin?.permissions?.includes("organisations.manage"));

  useEffect(() => {
    let active = true;
    const requests = [
      { key: "detail", promise: getPlatformOrganisation(organisationId) },
      ...(canReadUsers
        ? [{ key: "users", promise: getPlatformOrganisationUsers(organisationId, { page: usersPage, pageSize: 10 }) }]
        : []),
      ...(canReadSubscription
        ? [{ key: "subscription", promise: getPlatformOrganisationSubscription(organisationId) }]
        : []),
      ...(canReadActivity
        ? [{ key: "activity", promise: getPlatformOrganisationActivity(organisationId) }]
        : []),
    ];

    Promise.allSettled(requests.map(({ promise }) => promise)).then((results) => {
      if (!active) return;
      const failures = {};
      for (const [index, result] of results.entries()) {
        const key = requests[index].key;
        if (result.status === "rejected") {
          if (key === "detail") {
            setError(result.reason?.message || "Unable to load organisation details.");
          } else {
            failures[key] = result.reason?.message || "A section could not be loaded.";
          }
          continue;
        }
        const value = result.value;
        if (key === "detail") setDetail(value.organisation);
        if (key === "users") setUsersData(value);
        if (key === "subscription") setSubscription(value);
        if (key === "activity") setActivity(value);
      }
      setSectionErrors(failures);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [organisationId, usersPage, canReadUsers, canReadSubscription, canReadActivity]);

  const submitStatusChange = async () => {
    if (confirmAction === "SUSPENDED" && !actionReason.trim()) {
      setActionError("Enter a reason before suspending this organisation.");
      setConfirmAction("");
      return;
    }

    setSubmitting(true);
    setActionError("");
    setActionMessage("");
    try {
      const response = confirmAction === "SUSPENDED"
        ? await suspendPlatformOrganisation(organisationId, actionReason.trim())
        : await reactivatePlatformOrganisation(organisationId, actionReason.trim());
      setDetail((current) => current
        ? { ...current, ...response.organisation }
        : response.organisation);
      setActionMessage(response.message);
      setActionReason("");
      setConfirmAction("");
      onChanged();
      if (canReadActivity) {
        getPlatformOrganisationActivity(organisationId)
          .then(setActivity)
          .catch((requestError) => {
            setSectionErrors((current) => ({
              ...current,
              activity: requestError.message || "Unable to refresh organisation activity.",
            }));
          });
      }
    } catch (requestError) {
      setActionError(requestError.message || "Unable to update organisation status.");
      setConfirmAction("");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <p className="rounded-xl border border-white/10 bg-[#102139] px-5 py-10 text-center text-sm text-slate-400" role="status">Loading organisation details…</p>;
  }
  if (error || !detail) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={onBack} className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-slate-300 hover:text-white">
          <ArrowLeft size={16} aria-hidden="true" /> Back to organisations
        </button>
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300" role="alert">{error || "Organisation not found."}</p>
      </div>
    );
  }

  const settings = detail.settings || {};
  const themeText = darkMode ? "text-slate-100" : "text-slate-900";
  const primaryAdmin = usersData?.primaryAdministrator;

  return (
    <div className={classNames("space-y-6", themeText)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-slate-300 hover:text-white">
          <ArrowLeft size={16} aria-hidden="true" /> Back to organisations
        </button>
        <StatusBadge status={detail.status} />
      </div>

      {actionMessage && <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300" role="status">{actionMessage}</p>}
      {actionError && <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300" role="alert">{actionError}</p>}

      <header className={classNames(
        "flex flex-col gap-4 rounded-2xl border p-5 sm:flex-row sm:items-start sm:justify-between sm:p-7",
        darkMode
          ? "border-white/10 bg-gradient-to-br from-[#142741] to-[#0B1729]"
          : "border-slate-200 bg-gradient-to-br from-white to-slate-50",
      )}>
        <div className="flex min-w-0 gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-red-500/10 text-red-400">
            <Building2 size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.17em] text-red-400">Organisation profile</p>
            <h2 className="mt-1 break-words text-2xl font-black">{settings.legalName || detail.name}</h2>
            <p className="mt-1 break-all font-mono text-xs text-slate-400">{detail.id}</p>
            <p className="mt-3 flex items-center gap-2 text-sm text-slate-300">
              <CalendarDays size={15} aria-hidden="true" /> Registered {formatDate(detail.createdAt)}
            </p>
          </div>
        </div>
        {canManage && (
          <div className={classNames(
            "w-full max-w-sm space-y-3 rounded-xl border p-4",
            darkMode ? "border-white/10 bg-black/10" : "border-slate-200 bg-white/70",
          )}>
            {detail.status === "ACTIVE" ? (
              <>
                <label className="block text-xs font-semibold text-slate-300">
                  Suspension reason
                  <textarea
                    className={classNames("mt-1.5 min-h-20 w-full resize-y rounded-lg border p-2.5 text-sm", darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-300 bg-white text-slate-900")}
                    maxLength={500}
                    value={actionReason}
                    onChange={(event) => setActionReason(event.target.value)}
                    placeholder="Required for the audit record"
                  />
                </label>
                <button
                  type="button"
                  className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-3 text-sm font-bold text-red-300 hover:bg-red-500/20"
                  onClick={() => {
                    if (!actionReason.trim()) {
                      setActionError("Enter a reason before suspending this organisation.");
                      return;
                    }
                    setActionError("");
                    setConfirmAction("SUSPENDED");
                  }}
                >
                  <ShieldAlert size={16} aria-hidden="true" /> Suspend organisation
                </button>
              </>
            ) : (
              <>
                <label className="block text-xs font-semibold text-slate-300">
                  Reactivation note (optional)
                  <textarea
                    className={classNames("mt-1.5 min-h-16 w-full resize-y rounded-lg border p-2.5 text-sm", darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-300 bg-white text-slate-900")}
                    maxLength={500}
                    value={actionReason}
                    onChange={(event) => setActionReason(event.target.value)}
                    placeholder="Optional audit context"
                  />
                </label>
                <button
                  type="button"
                  className="min-h-10 w-full rounded-xl bg-emerald-600 px-3 text-sm font-bold text-white hover:bg-emerald-700"
                  onClick={() => {
                    setActionError("");
                    setConfirmAction("ACTIVE");
                  }}
                >
                  Reactivate organisation
                </button>
              </>
            )}
            {confirmAction && (
              <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3" role="alertdialog" aria-modal="false" aria-labelledby="organisation-status-confirmation">
                <p id="organisation-status-confirmation" className="text-sm font-bold">
                  Confirm {confirmAction === "SUSPENDED" ? "suspension" : "reactivation"}?
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-300">
                  This changes organisation access only. Subscription and payment records will not be changed.
                </p>
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={submitting} onClick={submitStatusChange} className="min-h-9 rounded-lg bg-[#E50914] px-3 text-xs font-bold text-white disabled:opacity-50">
                    {submitting ? "Saving…" : "Confirm"}
                  </button>
                  <button type="button" disabled={submitting} onClick={() => setConfirmAction("")} className="min-h-9 rounded-lg border border-white/10 px-3 text-xs font-semibold disabled:opacity-50">
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </header>

      {detail.status === "SUSPENDED" && (
        <p className="rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 text-sm text-red-200">
          Suspended {formatDate(detail.suspendedAt)}{detail.suspensionReason ? ` · ${detail.suspensionReason}` : ""}
        </p>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Business details" icon={Building2} darkMode={darkMode}>
          <dl className="grid gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
            <DetailField label="Registered name" value={settings.legalName || detail.name} />
            <DetailField label="GSTIN" value={settings.gstin} />
            <DetailField label="Business email" value={settings.businessEmail} icon={Mail} />
            <DetailField label="Business phone" value={settings.businessPhone} icon={Phone} />
            <DetailField label="Website" value={settings.website} />
            <DetailField label="Currency" value={settings.currency} />
            <DetailField label="Registered address" value={settings.registeredAddress} icon={MapPin} />
            <DetailField label="Business address" value={settings.businessAddress} icon={MapPin} />
            <DetailField label="Tax details" value={settings.taxDetails} />
            <DetailField label="Fiscal year" value={settings.fiscalYear} />
            <DetailField label="Payment terms" value={settings.paymentTerms} />
            <DetailField label="Setup status" value={settings.setupComplete ? "Complete" : "Incomplete"} />
          </dl>
        </Panel>

        <Panel title="Primary Administrator" icon={ShieldAlert} darkMode={darkMode}>
          {canReadUsers ? (
            primaryAdmin ? (
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <DetailField label="Name" value={primaryAdmin.name} />
                <DetailField label="Email" value={primaryAdmin.email} icon={Mail} />
                <DetailField label="Role" value={primaryAdmin.role} />
                <DetailField label="Account created" value={formatDate(primaryAdmin.createdAt)} />
              </dl>
            ) : <EmptyState>No active organisation administrator was found.</EmptyState>
          ) : <EmptyState>Your account does not have users.read permission.</EmptyState>}
          {canReadUsers && (
            <p className="mt-3 text-xs leading-5 text-slate-400">
              Primary Administrator is the earliest active OWNER or ADMIN account; it does not assert legal ownership.
            </p>
          )}
        </Panel>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title={`Organisation users${usersData?.pagination ? ` · ${usersData.pagination.total}` : ""}`} icon={Users} darkMode={darkMode}>
          {!canReadUsers ? (
            <EmptyState>Your account does not have users.read permission.</EmptyState>
          ) : sectionErrors.users ? (
            <p role="alert" className="text-sm text-red-300">{sectionErrors.users}</p>
          ) : !usersData?.users?.length ? (
            <EmptyState>No organisation users are available.</EmptyState>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-sm">
                  <thead className="text-xs text-slate-400">
                    <tr><th scope="col" className="pb-2">Name</th><th scope="col" className="pb-2">Role</th><th scope="col" className="pb-2">Status</th></tr>
                  </thead>
                  <tbody className={darkMode ? "divide-y divide-white/[0.06]" : "divide-y divide-slate-100"}>
                    {usersData.users.map((user) => (
                      <tr key={user.id}>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold">{user.name}{user.isPrimaryAdministrator ? <span className="ml-2 text-[10px] font-bold uppercase text-red-300">Primary</span> : ""}</p>
                          <p className="mt-0.5 text-xs text-slate-400">{user.email}</p>
                        </td>
                        <td className="py-2.5 pr-3">{user.role}</td>
                        <td className="py-2.5">{user.isActive ? "Active" : "Inactive"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination pagination={usersData.pagination} onPageChange={setUsersPage} />
            </>
          )}
        </Panel>

        <Panel title="Subscription and plan" icon={Clock3} darkMode={darkMode}>
          {!canReadSubscription ? (
            <EmptyState>Your account does not have subscriptions.read permission.</EmptyState>
          ) : sectionErrors.subscription ? (
            <p role="alert" className="text-sm text-red-300">{sectionErrors.subscription}</p>
          ) : !subscription ? (
            <EmptyState>No subscription information is available.</EmptyState>
          ) : (
            <div className="space-y-4">
              {subscription.currentSubscription ? (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-emerald-400">Current subscription</p>
                  <p className="mt-1 text-lg font-bold">{subscription.currentSubscription.plan.name}</p>
                  <p className="mt-1 text-sm text-slate-300">
                    {subscription.currentSubscription.status} · {subscription.currentSubscription.billingCycle}
                  </p>
                  <p className="mt-1 text-sm text-slate-300">
                    Billing amount: {subscription.currentSubscription.billingAmount ?? "—"} {subscription.currentSubscription.currency || ""}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {formatDate(subscription.currentSubscription.startsAt)} – {formatDate(subscription.currentSubscription.endsAt)}
                  </p>
                </div>
              ) : <EmptyState>No current active subscription.</EmptyState>}
              {subscription.scheduledSubscription && (
                <p className="text-sm text-slate-300">
                  Scheduled: <strong>{subscription.scheduledSubscription.plan.name}</strong> from {formatDate(subscription.scheduledSubscription.startsAt)}
                </p>
              )}
              {subscription.recentSubscriptions?.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-400">Recent plans</h4>
                  {subscription.recentSubscriptions.slice(0, 5).map((item) => (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] py-2 text-sm">
                      <span>{item.plan.name} <span className="text-xs text-slate-400">· {item.billingCycle}</span></span>
                      <span className="text-xs text-slate-400">{item.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Organisation activity history" icon={CalendarDays} darkMode={darkMode}>
        {!canReadActivity ? (
          <EmptyState>Your account does not have audit.read permission.</EmptyState>
        ) : sectionErrors.activity ? (
          <p role="alert" className="text-sm text-red-300">{sectionErrors.activity}</p>
        ) : !activity?.activity?.length ? (
          <EmptyState>No organisation activity is available.</EmptyState>
        ) : (
          <div className="space-y-0">
            {activity.activity.map((event) => (
              <div key={`${event.source}-${event.id}`} className="flex gap-3 border-b border-white/[0.06] py-3 last:border-0">
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-red-400" />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold">{event.action.replaceAll("_", " ")}</p>
                  <p className="mt-1 text-xs text-slate-400">{event.actor} · {event.source.replaceAll("_", " ")}</p>
                </div>
                <time className="shrink-0 text-right text-xs text-slate-500">{formatDate(event.createdAt)}</time>
              </div>
            ))}
            {activity.hasMore && <p className="pt-3 text-center text-xs text-slate-400">Showing the most recent {activity.activity.length} events.</p>}
          </div>
        )}
      </Panel>
    </div>
  );
}

function DetailField({ label, value, icon: Icon }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-xs font-semibold text-slate-400">
        {Icon && <Icon size={13} aria-hidden="true" />}
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm">{value || "—"}</dd>
    </div>
  );
}

export default function PlatformAdminOrganisations({ darkMode, admin }) {
  const [selectedId, setSelectedId] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  if (selectedId) {
    return (
      <OrganisationDetails
        organisationId={selectedId}
        darkMode={darkMode}
        admin={admin}
        onBack={() => setSelectedId("")}
        onChanged={() => setRefreshKey((current) => current + 1)}
      />
    );
  }

  return (
    <OrganisationList
      darkMode={darkMode}
      onSelect={setSelectedId}
      refreshKey={refreshKey}
    />
  );
}
