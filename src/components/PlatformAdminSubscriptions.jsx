import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  CalendarClock,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  CreditCard,
  RefreshCw,
  Search,
  ShieldOff,
} from "lucide-react";
import {
  disablePlatformSubscriptionAutoRenew,
  getPlatformSubscription,
  getPlatformSubscriptionAnalytics,
  getPlatformSubscriptionPayments,
  getPlatformSubscriptions,
} from "../services/platform-admin-subscriptions";

const PAGE_SIZE = 25;
const PAYMENT_PAGE_SIZE = 10;
const STATUS_OPTIONS = [
  ["ACTIVE", "Active"],
  ["TRIAL", "Trial"],
  ["PENDING", "Pending / scheduled"],
  ["PAST_DUE", "Past due"],
  ["EXPIRED", "Expired"],
  ["CANCELLED", "Cancelled"],
];

const EMPTY_FILTERS = {
  search: "",
  organisationId: "",
  planId: "",
  status: "",
  billingCycle: "",
  currency: "",
  startDateFrom: "",
  startDateTo: "",
  renewalDateFrom: "",
  renewalDateTo: "",
  sortBy: "startsAt",
  sortDirection: "desc",
};

const canManageSubscriptions = (admin) =>
  String(admin?.role || "").trim().toUpperCase() === "PLATFORM_ADMIN" ||
  (Array.isArray(admin?.permissions) &&
    admin.permissions.includes("subscriptions.manage"));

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

const formatDate = (value, includeTime = false) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    ...(includeTime ? { timeStyle: "short" } : {}),
  }).format(date);
};

const formatPrice = (value, currency) => {
  if (value === null || value === undefined || value === "") return "—";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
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

const titleCase = (value) =>
  String(value || "Unknown")
    .toLowerCase()
    .split(/[_\s]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

function StatusBadge({ status }) {
  const styles = {
    ACTIVE: "bg-emerald-500/10 text-emerald-500",
    TRIAL: "bg-sky-500/10 text-sky-400",
    PENDING: "bg-amber-500/10 text-amber-500",
    PAST_DUE: "bg-orange-500/10 text-orange-400",
    EXPIRED: "bg-slate-500/10 text-slate-400",
    CANCELLED: "bg-red-500/10 text-red-400",
  };
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${styles[status] || styles.EXPIRED}`}>
      {titleCase(status)}
    </span>
  );
}

function Pagination({ pagination, onPageChange, darkMode, label }) {
  return (
    <nav
      className={`flex flex-col gap-3 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
        darkMode ? "border-white/10" : "border-slate-200"
      }`}
      aria-label={label}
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

function AnalyticsCard({ label, value, icon: Icon, darkMode, loading }) {
  return (
    <article className={`rounded-2xl border p-4 ${cardClass(darkMode)}`}>
      <div className="flex items-start justify-between gap-3">
        <p className={`text-xs font-semibold ${mutedClass(darkMode)}`}>{label}</p>
        <span className="rounded-lg bg-red-500/10 p-2 text-red-400">
          <Icon size={16} aria-hidden="true" />
        </span>
      </div>
      {loading ? (
        <div className="mt-4 h-7 w-24 animate-pulse rounded bg-slate-500/15" />
      ) : (
        <p className="mt-3 text-2xl font-black">{value}</p>
      )}
    </article>
  );
}

function valueCell(label, value, darkMode) {
  return (
    <div key={label}>
      <dt className={`text-xs ${mutedClass(darkMode)}`}>{label}</dt>
      <dd className="mt-1 break-words text-sm font-semibold">{value || "—"}</dd>
    </div>
  );
}

function SubscriptionDetails({
  subscriptionId,
  darkMode,
  canManage,
  onBack,
  onActionComplete,
}) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailError, setDetailError] = useState("");
  const [detailRetry, setDetailRetry] = useState(0);
  const [payments, setPayments] = useState([]);
  const [paymentPagination, setPaymentPagination] = useState({
    page: 1,
    pageSize: PAYMENT_PAGE_SIZE,
    total: 0,
    totalPages: 0,
  });
  const [paymentLoading, setPaymentLoading] = useState(true);
  const [paymentError, setPaymentError] = useState("");
  const [paymentPage, setPaymentPage] = useState(1);
  const [paymentRetry, setPaymentRetry] = useState(0);
  const [actionOpen, setActionOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const detailsRequest = useRef(0);
  const paymentRequest = useRef(0);

  useEffect(() => {
    let active = true;
    const requestId = ++detailsRequest.current;
    setLoading(true);
    setDetailError("");
    getPlatformSubscription(subscriptionId)
      .then((response) => {
        if (active && requestId === detailsRequest.current) {
          setDetail(response);
        }
      })
      .catch((error) => {
        if (active && requestId === detailsRequest.current) {
          setDetail(null);
          setDetailError(error.message || "Unable to load subscription details.");
        }
      })
      .finally(() => {
        if (active && requestId === detailsRequest.current) setLoading(false);
      });
    return () => {
      active = false;
      detailsRequest.current += 1;
    };
  }, [subscriptionId, detailRetry]);

  useEffect(() => {
    let active = true;
    const requestId = ++paymentRequest.current;
    setPaymentLoading(true);
    setPaymentError("");
    getPlatformSubscriptionPayments(subscriptionId, {
      page: paymentPage,
      pageSize: PAYMENT_PAGE_SIZE,
    })
      .then((response) => {
        if (!active || requestId !== paymentRequest.current) return;
        setPayments(response.payments || []);
        setPaymentPagination(
          response.pagination || {
            page: paymentPage,
            pageSize: PAYMENT_PAGE_SIZE,
            total: 0,
            totalPages: 0,
          },
        );
      })
      .catch((error) => {
        if (!active || requestId !== paymentRequest.current) return;
        setPaymentError(error.message || "Unable to load payment history.");
      })
      .finally(() => {
        if (active && requestId === paymentRequest.current) {
          setPaymentLoading(false);
        }
      });
    return () => {
      active = false;
      paymentRequest.current += 1;
    };
  }, [subscriptionId, paymentPage, paymentRetry]);

  const subscription = detail?.subscription;
  const canDisableAutoRenew =
    canManage &&
    subscription &&
    ["ACTIVE", "SCHEDULED", "PAST_DUE"].includes(subscription.status) &&
    (subscription.autoRenew || subscription.autoRenewRequested);

  const confirmDisable = async () => {
    setActionBusy(true);
    setActionError("");
    setNotice("");
    try {
      const response = await disablePlatformSubscriptionAutoRenew(subscriptionId);
      setNotice(response.message || "Auto-renew disabled.");
      setActionOpen(false);
      setDetailRetry((value) => value + 1);
      setPaymentPage(1);
      onActionComplete();
    } catch (error) {
      setActionError(error.message || "Unable to disable auto-renew.");
    } finally {
      setActionBusy(false);
    }
  };

  const card = `rounded-2xl border p-5 sm:p-6 ${cardClass(darkMode)}`;
  if (loading) {
    return (
      <section className={card} aria-label="Loading subscription details" role="status">
        <div className="h-6 w-56 animate-pulse rounded bg-slate-500/20" />
        <div className="mt-5 h-32 animate-pulse rounded-xl bg-slate-500/10" />
        <p className={`mt-4 text-sm ${mutedClass(darkMode)}`}>Loading subscription details…</p>
      </section>
    );
  }

  if (detailError || !subscription) {
    return (
      <section className={card}>
        <button
          type="button"
          onClick={onBack}
          className="mb-5 inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-red-400"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to subscriptions
        </button>
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400" role="alert">
          {detailError || "Subscription details are unavailable."}
        </p>
        <button
          type="button"
          onClick={() => setDetailRetry((value) => value + 1)}
          className="mt-3 min-h-10 rounded-xl border border-red-500/30 px-4 text-xs font-bold text-red-400"
        >
          Try again
        </button>
      </section>
    );
  }

  const timeline = [
    { label: "Subscription started", at: subscription.startsAt },
    { label: "Trial ends", at: subscription.trialEndsAt },
    { label: "Next renewal", at: subscription.nextRenewalDate },
    { label: "Cancellation recorded", at: subscription.cancelledAt },
  ]
    .filter((item) => item.at)
    .sort((left, right) => new Date(left.at) - new Date(right.at));

  return (
    <div className="space-y-5">
      {notice && (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-500" role="status">
          {notice}
        </p>
      )}
      {actionError && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400" role="alert">
          {actionError}
        </p>
      )}
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-red-400 hover:bg-red-500/10"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to subscriptions
      </button>

      <section className={card}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-red-500/10 text-red-400">
              <CreditCard size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-red-400">
                Global subscription
              </p>
              <h2 className="mt-1 break-all text-xl font-black sm:text-2xl">
                {subscription.id}
              </h2>
              <p className={`mt-1 text-sm ${mutedClass(darkMode)}`}>
                {subscription.organisation.name} · {subscription.plan.name}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={subscription.lifecycleStatus} />
            {canDisableAutoRenew && (
              <button
                type="button"
                onClick={() => {
                  setActionError("");
                  setActionOpen(true);
                }}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-red-500/30 px-3 text-xs font-bold text-red-400 hover:bg-red-500/10"
              >
                <ShieldOff size={15} aria-hidden="true" /> Disable auto-renew
              </button>
            )}
          </div>
        </div>
        <p className={`mt-4 rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-sm leading-6 ${mutedClass(darkMode)}`}>
          Platform Admin can disable future auto-renewal. Plan changes still require existing checkout and verified payment; cancellation and reactivation workflows are not available for organisation subscriptions.
        </p>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Plan", `${subscription.plan.name} · ${subscription.plan.code}`],
          ["Subscription amount", formatPrice(subscription.billingAmount, subscription.currency)],
          ["Billing cycle", titleCase(subscription.billingCycle)],
          ["Currency", subscription.currency],
          ["Current billing period", `${formatDate(subscription.startsAt)} – ${formatDate(subscription.endsAt)}`],
          ["Next renewal", formatDate(subscription.nextRenewalDate, true)],
          ["Trial end", formatDate(subscription.trialEndsAt, true)],
          ["Cancellation date", formatDate(subscription.cancelledAt, true)],
          ["Auto-renew", subscription.autoRenew ? "Enabled" : subscription.autoRenewRequested ? "Requested; awaiting token" : "Disabled"],
          ["Last renewal state", titleCase(subscription.lastRenewalStatus)],
          ["Renewal attempts", new Intl.NumberFormat("en-IN").format(subscription.renewalAttempts || 0)],
          ["Record created", formatDate(subscription.createdAt, true)],
        ].map(([label, value]) => (
          <article key={label} className={`rounded-2xl border p-4 ${cardClass(darkMode)}`}>
            <p className={`text-xs font-semibold ${mutedClass(darkMode)}`}>{label}</p>
            <p className="mt-2 break-words text-sm font-bold">{value}</p>
          </article>
        ))}
      </div>

      <section className={card}>
        <h3 className="text-base font-black">Organisation</h3>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Name", subscription.organisation.name],
            ["Organisation ID", subscription.organisation.id],
            ["Organisation status", titleCase(subscription.organisation.status)],
            ["Registered", formatDate(subscription.organisation.createdAt)],
          ].map(([label, value]) => valueCell(label, value, darkMode))}
        </dl>
      </section>

      <section className={`overflow-hidden rounded-2xl border ${cardClass(darkMode)}`}>
        <div className="border-b border-white/10 px-5 py-4">
          <h3 className="font-black">Payment and renewal history</h3>
          <p className={`mt-1 text-xs ${mutedClass(darkMode)}`}>
            Payment references and credentials are omitted. Failed attempts include only a safe error code.
          </p>
        </div>
        {paymentError ? (
          <div className="p-5">
            <p className="text-sm text-red-400" role="alert">{paymentError}</p>
            <button
              type="button"
              onClick={() => setPaymentRetry((value) => value + 1)}
              className="mt-3 min-h-9 rounded-lg border border-red-500/30 px-3 text-xs font-bold text-red-400"
            >
              Retry
            </button>
          </div>
        ) : paymentLoading ? (
          <div className="space-y-3 p-5" role="status" aria-label="Loading payment history">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-10 animate-pulse rounded-lg bg-slate-500/10" />
            ))}
            <p className={`text-center text-sm ${mutedClass(darkMode)}`}>Loading payment history…</p>
          </div>
        ) : payments.length === 0 ? (
          <div className="px-5 py-10 text-center" role="status">
            <p className="font-semibold">No billing payments linked to this subscription</p>
            <p className={`mt-1 text-sm ${mutedClass(darkMode)}`}>
              Payment records appear after the existing checkout workflow creates them.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className={darkMode ? "bg-white/[0.03]" : "bg-slate-50"}>
                  <tr className={`border-b text-xs uppercase tracking-wide ${darkMode ? "border-white/10 text-slate-400" : "border-slate-200 text-slate-500"}`}>
                    <th scope="col" className="px-4 py-3">Recorded</th>
                    <th scope="col" className="px-4 py-3">Plan / cycle</th>
                    <th scope="col" className="px-4 py-3">Amount</th>
                    <th scope="col" className="px-4 py-3">Status</th>
                    <th scope="col" className="px-4 py-3">Service period</th>
                    <th scope="col" className="px-4 py-3">Invoice / failure code</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${darkMode ? "divide-white/10" : "divide-slate-100"}`}>
                  {payments.map((payment) => (
                    <tr key={payment.id}>
                      <td className="px-4 py-3">{formatDate(payment.createdAt, true)}</td>
                      <td className="px-4 py-3">
                        <p className="font-semibold">{payment.plan.name}</p>
                        <p className={`text-xs ${mutedClass(darkMode)}`}>{titleCase(payment.billingCycle)}</p>
                      </td>
                      <td className="px-4 py-3 font-semibold">{formatPrice(payment.amount, payment.currency)}</td>
                      <td className="px-4 py-3"><StatusBadge status={payment.status} /></td>
                      <td className="px-4 py-3 text-xs">
                        {formatDate(payment.effectiveAt)} – {formatDate(payment.periodEndsAt)}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {payment.invoice?.invoiceNumber || payment.errorCode || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              pagination={paymentPagination}
              onPageChange={setPaymentPage}
              darkMode={darkMode}
              label="Payment history pages"
            />
          </>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className={card}>
          <h3 className="text-base font-black">Billing timeline</h3>
          {timeline.length ? (
            <ol className="mt-4 space-y-3">
              {timeline.map((event) => (
                <li key={event.label} className="flex items-start gap-3">
                  <span className="mt-0.5 rounded-full bg-red-500/10 p-1.5 text-red-400">
                    <Clock3 size={14} aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold">{event.label}</span>
                    <span className={`text-xs ${mutedClass(darkMode)}`}>{formatDate(event.at, true)}</span>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className={`mt-3 text-sm ${mutedClass(darkMode)}`}>No lifecycle dates have been recorded.</p>
          )}
        </section>
        <section className={card}>
          <h3 className="text-base font-black">Upcoming scheduled changes</h3>
          {detail.scheduledChanges?.length ? (
            <ul className="mt-4 space-y-3">
              {detail.scheduledChanges.map((item) => (
                <li key={item.id} className="rounded-xl border border-white/10 p-3">
                  <p className="font-semibold">{item.plan.name} · {item.plan.code}</p>
                  <p className={`mt-1 text-xs ${mutedClass(darkMode)}`}>
                    Starts {formatDate(item.startsAt)} · {formatPrice(item.billingAmount, item.currency)} · {titleCase(item.billingCycle)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className={`mt-3 text-sm ${mutedClass(darkMode)}`}>
              No future subscription changes are recorded. An unpaid or unverified checkout is not treated as a scheduled plan change.
            </p>
          )}
        </section>
      </div>

      <section className={card}>
        <h3 className="text-base font-black">Previous subscription plans</h3>
        {detail.previousSubscriptions?.length ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead>
                <tr className={`border-b text-xs uppercase tracking-wide ${darkMode ? "border-white/10 text-slate-400" : "border-slate-200 text-slate-500"}`}>
                  <th scope="col" className="py-2 pr-4">Plan</th>
                  <th scope="col" className="py-2 pr-4">Status</th>
                  <th scope="col" className="py-2 pr-4">Amount</th>
                  <th scope="col" className="py-2 pr-4">Billing period</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${darkMode ? "divide-white/10" : "divide-slate-100"}`}>
                {detail.previousSubscriptions.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 pr-4 font-semibold">{item.plan.name} · {item.plan.code}</td>
                    <td className="py-3 pr-4"><StatusBadge status={item.lifecycleStatus} /></td>
                    <td className="py-3 pr-4">{formatPrice(item.billingAmount, item.currency)}</td>
                    <td className="py-3 pr-4 text-xs">{formatDate(item.startsAt)} – {formatDate(item.endsAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={`mt-3 text-sm ${mutedClass(darkMode)}`}>No earlier subscription records for this organisation.</p>
        )}
      </section>

      <section className={card}>
        <h3 className="text-base font-black">Relevant audit history</h3>
        {detail.auditHistory?.length ? (
          <ul className="mt-4 divide-y divide-white/10">
            {detail.auditHistory.map((event, index) => (
              <li key={`${event.source}-${event.entityId}-${event.createdAt}-${index}`} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span>
                  <span className="block text-sm font-semibold">{titleCase(event.action)}</span>
                  <span className={`text-xs ${mutedClass(darkMode)}`}>{event.source === "PLATFORM_ADMIN" ? "Platform Admin" : "Organisation activity"}</span>
                </span>
                <time className={`text-xs ${mutedClass(darkMode)}`}>{formatDate(event.createdAt, true)}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p className={`mt-3 text-sm ${mutedClass(darkMode)}`}>No matching subscription audit events were found.</p>
        )}
      </section>

      {actionOpen && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/70 p-4" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="disable-renew-title"
            className={`w-full max-w-md rounded-2xl border p-5 shadow-2xl ${cardClass(darkMode)}`}
          >
            <h2 id="disable-renew-title" className="text-lg font-black">Disable auto-renew?</h2>
            <p className={`mt-3 text-sm leading-6 ${mutedClass(darkMode)}`}>
              This prevents future automatic renewal attempts. It does not cancel or shorten the current paid period, change its price snapshot, or alter any payment already in progress.
            </p>
            <div className="mt-5 flex flex-col-reverse justify-end gap-2 sm:flex-row">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setActionOpen(false)}
                className="min-h-10 rounded-xl border border-slate-300/30 px-4 text-sm font-semibold disabled:opacity-50"
              >
                Keep enabled
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={confirmDisable}
                className="min-h-10 rounded-xl bg-red-600 px-4 text-sm font-bold text-white disabled:opacity-50"
              >
                {actionBusy ? "Disabling…" : "Confirm disable"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default function PlatformAdminSubscriptions({ darkMode, admin }) {
  const canManage = canManageSubscriptions(admin);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [error, setError] = useState("");
  const [analyticsError, setAnalyticsError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [retry, setRetry] = useState(0);
  const listRequest = useRef(0);
  const analyticsRequest = useRef(0);

  const loadList = useCallback(async () => {
    const requestId = ++listRequest.current;
    setLoading(true);
    setError("");
    try {
      const response = await getPlatformSubscriptions({
        ...filters,
        sortBy: filters.sortBy || "startsAt",
        sortDirection: filters.sortDirection || "desc",
        page,
        pageSize: PAGE_SIZE,
      });
      if (requestId !== listRequest.current) return;
      setResult(response);
    } catch (requestError) {
      if (requestId === listRequest.current) {
        setError(requestError.message || "Unable to load subscriptions.");
      }
    } finally {
      if (requestId === listRequest.current) setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => {
    void loadList();
    return () => {
      listRequest.current += 1;
    };
  }, [loadList, retry]);

  useEffect(() => {
    let active = true;
    const requestId = ++analyticsRequest.current;
    setAnalyticsLoading(true);
    setAnalyticsError("");
    getPlatformSubscriptionAnalytics()
      .then((response) => {
        if (active && requestId === analyticsRequest.current) {
          setAnalytics(response.analytics || null);
        }
      })
      .catch((requestError) => {
        if (active && requestId === analyticsRequest.current) {
          setAnalyticsError(requestError.message || "Unable to load subscription analytics.");
        }
      })
      .finally(() => {
        if (active && requestId === analyticsRequest.current) {
          setAnalyticsLoading(false);
        }
      });
    return () => {
      active = false;
      analyticsRequest.current += 1;
    };
  }, [retry]);

  const applyFilters = (event) => {
    event.preventDefault();
    setFilters({ ...draft, search: draft.search.trim() });
    setPage(1);
  };

  const clearFilters = () => {
    setDraft(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  const updateDraft = (field, value) =>
    setDraft((current) => ({ ...current, [field]: value }));

  if (selectedId) {
    return (
      <SubscriptionDetails
        key={selectedId}
        subscriptionId={selectedId}
        darkMode={darkMode}
        canManage={canManage}
        onBack={() => setSelectedId("")}
        onActionComplete={() => setRetry((value) => value + 1)}
      />
    );
  }

  const pagination = result?.pagination || {
    page,
    pageSize: PAGE_SIZE,
    total: 0,
    totalPages: 0,
  };
  const subscriptions = result?.subscriptions || [];
  const filterOptions = result?.filterOptions || {
    organisations: [],
    plans: [],
    currencies: [],
  };
  const count = (value) =>
    value === undefined || value === null
      ? "—"
      : new Intl.NumberFormat("en-IN").format(Number(value));
  const mrrValue = analytics?.mrrByCurrency?.length
    ? analytics.mrrByCurrency.map(({ currency, amount }) => (
        <span key={currency} className="block text-sm">
          {formatPrice(amount, currency)} <span className="text-xs font-medium opacity-70">{currency}</span>
        </span>
      ))
    : <span className="text-lg">—</span>;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#E50914]">
            Platform module
          </p>
          <h2 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">
            Subscription Management
          </h2>
          <p className={`mt-2 max-w-3xl text-sm leading-6 ${mutedClass(darkMode)}`}>
            Monitor organisation subscriptions, verified billing history, renewal health, and supported auto-renew controls across AURON COLLECT.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRetry((value) => value + 1)}
          disabled={loading || analyticsLoading}
          className="inline-flex min-h-10 items-center gap-2 self-start rounded-xl border border-slate-300/30 px-3 py-2 text-xs font-semibold transition hover:border-red-500/40 disabled:cursor-wait disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw size={15} className={loading || analyticsLoading ? "animate-spin" : ""} aria-hidden="true" />
          Refresh
        </button>
      </header>

      {analyticsError && (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400" role="alert">
          {analyticsError}
        </p>
      )}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Subscription analytics">
        <AnalyticsCard label="Total subscriptions" value={count(analytics?.totalSubscriptions)} icon={CreditCard} darkMode={darkMode} loading={analyticsLoading} />
        <AnalyticsCard label="Active subscriptions" value={count(analytics?.activeSubscriptions)} icon={Activity} darkMode={darkMode} loading={analyticsLoading} />
        <AnalyticsCard label="Trial subscriptions" value={count(analytics?.trialSubscriptions)} icon={CalendarDays} darkMode={darkMode} loading={analyticsLoading} />
        <AnalyticsCard label="Cancelled subscriptions" value={count(analytics?.cancelledSubscriptions)} icon={CalendarClock} darkMode={darkMode} loading={analyticsLoading} />
        <AnalyticsCard label="Expired subscriptions" value={count(analytics?.expiredSubscriptions)} icon={Clock3} darkMode={darkMode} loading={analyticsLoading} />
        <AnalyticsCard label="Pending / scheduled" value={count(analytics?.pendingSubscriptions)} icon={CalendarClock} darkMode={darkMode} loading={analyticsLoading} />
        <AnalyticsCard label="Monthly recurring revenue" value={mrrValue} icon={CircleDollarSign} darkMode={darkMode} loading={analyticsLoading} />
        <AnalyticsCard label={`Upcoming renewals · ${analytics?.upcomingRenewalWindowDays || 30} days`} value={count(analytics?.upcomingRenewals)} icon={CalendarClock} darkMode={darkMode} loading={analyticsLoading} />
      </section>
      <p className={`-mt-3 text-xs ${mutedClass(darkMode)}`}>
        Active includes current active lifecycle records and can include trials. MRR follows the Dashboard definition: active subscriptions with a positive recorded amount and a paid, verified billing record; annual amounts are divided by 12. Currency totals are kept separate.
      </p>

      <form
        onSubmit={applyFilters}
        className={`grid gap-3 rounded-2xl border p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-4 ${cardClass(darkMode)}`}
        aria-label="Subscription filters"
      >
        <label className="sm:col-span-2 xl:col-span-2">
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Search</span>
          <span className="relative block">
            <Search size={16} className={`absolute left-3 top-1/2 -translate-y-1/2 ${mutedClass(darkMode)}`} aria-hidden="true" />
            <input
              type="search"
              maxLength={120}
              value={draft.search}
              onChange={(event) => updateDraft("search", event.target.value)}
              placeholder="Organisation name or subscription ID"
              className={`${inputClass(darkMode)} pl-9`}
            />
          </span>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Organisation</span>
          <select
            value={draft.organisationId}
            onChange={(event) => updateDraft("organisationId", event.target.value)}
            className={inputClass(darkMode)}
          >
            <option value="">All organisations</option>
            {filterOptions.organisations.map((organisation) => (
              <option key={organisation.id} value={organisation.id}>{organisation.name}</option>
            ))}
          </select>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Subscription plan</span>
          <select
            value={draft.planId}
            onChange={(event) => updateDraft("planId", event.target.value)}
            className={inputClass(darkMode)}
          >
            <option value="">All plans</option>
            {filterOptions.plans.map((plan) => (
              <option key={plan.id} value={plan.id}>{plan.name} · {plan.code}</option>
            ))}
          </select>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Lifecycle status</span>
          <select value={draft.status} onChange={(event) => updateDraft("status", event.target.value)} className={inputClass(darkMode)}>
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Billing cycle</span>
          <select value={draft.billingCycle} onChange={(event) => updateDraft("billingCycle", event.target.value)} className={inputClass(darkMode)}>
            <option value="">All cycles</option>
            <option value="MONTHLY">Monthly</option>
            <option value="YEARLY">Annual</option>
          </select>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Currency</span>
          <select value={draft.currency} onChange={(event) => updateDraft("currency", event.target.value)} className={inputClass(darkMode)}>
            <option value="">All currencies</option>
            {filterOptions.currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
          </select>
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Start date from</span>
          <input type="date" value={draft.startDateFrom} onChange={(event) => updateDraft("startDateFrom", event.target.value)} className={inputClass(darkMode)} />
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Start date to</span>
          <input type="date" value={draft.startDateTo} onChange={(event) => updateDraft("startDateTo", event.target.value)} className={inputClass(darkMode)} />
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Renewal date from</span>
          <input type="date" value={draft.renewalDateFrom} onChange={(event) => updateDraft("renewalDateFrom", event.target.value)} className={inputClass(darkMode)} />
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Renewal date to</span>
          <input type="date" value={draft.renewalDateTo} onChange={(event) => updateDraft("renewalDateTo", event.target.value)} className={inputClass(darkMode)} />
        </label>
        <label>
          <span className={`mb-1.5 block text-xs font-semibold ${mutedClass(darkMode)}`}>Sort</span>
          <select
            value={`${draft.sortBy}:${draft.sortDirection}`}
            onChange={(event) => {
              const [sortBy, sortDirection] = event.target.value.split(":");
              setDraft((current) => ({ ...current, sortBy, sortDirection }));
            }}
            className={inputClass(darkMode)}
          >
            <option value="startsAt:desc">Start date · newest</option>
            <option value="startsAt:asc">Start date · oldest</option>
            <option value="createdAt:desc">Created · newest</option>
            <option value="nextRenewalDate:asc">Next renewal · soonest</option>
            <option value="billingAmount:desc">Amount · highest</option>
            <option value="organisationName:asc">Organisation · A–Z</option>
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 xl:col-span-4">
          <button type="submit" className="min-h-10 rounded-xl bg-[#E50914] px-4 text-xs font-bold text-white transition hover:bg-red-700">
            Apply filters
          </button>
          <button type="button" onClick={clearFilters} className="min-h-10 rounded-xl border border-slate-300/30 px-4 text-xs font-semibold">
            Clear
          </button>
        </div>
      </form>

      <section className={`overflow-hidden rounded-2xl border ${cardClass(darkMode)}`} aria-label="Global subscriptions">
        {error ? (
          <div className="p-6 text-center">
            <p className="text-sm text-red-400" role="alert">{error}</p>
            <button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-3 min-h-10 rounded-xl border border-red-500/30 px-4 text-xs font-bold text-red-400">
              Try again
            </button>
          </div>
        ) : loading ? (
          <div className="space-y-3 p-4" role="status" aria-label="Loading subscriptions">
            {[1, 2, 3, 4, 5].map((row) => <div key={row} className="h-10 animate-pulse rounded-lg bg-slate-500/10" />)}
            <p className={`text-center text-sm ${mutedClass(darkMode)}`}>Loading subscriptions…</p>
          </div>
        ) : subscriptions.length === 0 ? (
          <div className="px-5 py-12 text-center" role="status">
            <CreditCard size={24} className={`mx-auto ${mutedClass(darkMode)}`} aria-hidden="true" />
            <p className="mt-3 font-semibold">No subscriptions found</p>
            <p className={`mt-1 text-sm ${mutedClass(darkMode)}`}>No matching subscription records exist for the selected filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-left text-sm">
              <thead className={darkMode ? "bg-white/[0.03]" : "bg-slate-50"}>
                <tr className={`border-b text-xs uppercase tracking-wide ${darkMode ? "border-white/10 text-slate-400" : "border-slate-200 text-slate-500"}`}>
                  <th scope="col" className="px-4 py-3">Subscription / organisation</th>
                  <th scope="col" className="px-4 py-3">Plan</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3">Amount</th>
                  <th scope="col" className="px-4 py-3">Cycle</th>
                  <th scope="col" className="px-4 py-3">Current period</th>
                  <th scope="col" className="px-4 py-3">Next renewal</th>
                  <th scope="col" className="px-4 py-3">Auto-renew</th>
                  <th scope="col" className="px-4 py-3"><span className="sr-only">Details</span></th>
                </tr>
              </thead>
              <tbody className={`divide-y ${darkMode ? "divide-white/10" : "divide-slate-100"}`}>
                {subscriptions.map((subscription) => (
                  <tr key={subscription.id} className={darkMode ? "hover:bg-white/[0.025]" : "hover:bg-slate-50"}>
                    <td className="px-4 py-3">
                      <p className="max-w-[230px] break-all font-mono text-xs">{subscription.id}</p>
                      <p className="mt-1 font-semibold">{subscription.organisation.name}</p>
                      <p className={`max-w-[230px] break-all text-[11px] ${mutedClass(darkMode)}`}>{subscription.organisation.id}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold">{subscription.plan.name}</p>
                      <p className={`text-xs ${mutedClass(darkMode)}`}>{subscription.plan.code}</p>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={subscription.lifecycleStatus} /></td>
                    <td className="px-4 py-3 font-semibold">{formatPrice(subscription.billingAmount, subscription.currency)}</td>
                    <td className="px-4 py-3">{titleCase(subscription.billingCycle)}</td>
                    <td className="px-4 py-3 text-xs">{formatDate(subscription.startsAt)}<br />{formatDate(subscription.endsAt)}</td>
                    <td className="px-4 py-3 text-xs">{formatDate(subscription.nextRenewalDate, true)}</td>
                    <td className="px-4 py-3">{subscription.autoRenew ? "On" : subscription.autoRenewRequested ? "Requested" : "Off"}</td>
                    <td className="px-4 py-3 text-right">
                      <button type="button" onClick={() => setSelectedId(subscription.id)} className="min-h-9 rounded-lg px-3 text-xs font-bold text-red-400 hover:bg-red-500/10">
                        View details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination
              pagination={pagination}
              onPageChange={(nextPage) => setPage(nextPage)}
              darkMode={darkMode}
              label="Subscription pages"
            />
          </div>
        )}
      </section>

      {canManage && (
        <p className={`text-xs ${mutedClass(darkMode)}`}>
          Available action: disable auto-renew. Plan changes require verified checkout; cancellation, reactivation, and admin approvals are not supported for organisation subscriptions.
        </p>
      )}
    </div>
  );
}
