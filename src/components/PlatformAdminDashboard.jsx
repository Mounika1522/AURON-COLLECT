import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  CreditCard,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Menu,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  MessageCircle,
  TrendingUp,
  UserRound,
  Users,
  X,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import AnimatedCounter from "./AnimatedCounter";
import ThemeToggle from "./ThemeToggle";
import {
  canViewPlatformAdminModule,
  getPlatformAdminPath,
  isPlatformAdminPath,
  PLATFORM_ADMIN_MODULES,
  resolvePlatformAdminModule,
} from "../services/platform-admin-navigation";
import { getPlatformAdminDashboardMetrics } from "../services/platform-admin-dashboard";
import PlatformAdminOrganisations from "./PlatformAdminOrganisations";
import PlatformAdminPlans from "./PlatformAdminPlans";
import PlatformAdminSubscriptions from "./PlatformAdminSubscriptions";
import PlatformAdminUsers from "./PlatformAdminUsers";
import PlatformAdminFinance from "./PlatformAdminFinance";
import PlatformAdminBilling from "./PlatformAdminBilling";
import PlatformAdminAudit from "./PlatformAdminAudit";
import PlatformAdminNotifications from "./PlatformAdminNotifications";
import PlatformAdminSettings from "./PlatformAdminSettings";
import PlatformAdminProfile from "./PlatformAdminProfile";
import PlatformAdminReports from "./PlatformAdminReports";
import PlatformAdminSupport from "./PlatformAdminSupport";

const CURRENT_YEAR = new Date().getFullYear();
const chartLoadingBarHeights = ["3rem", "5rem", "4rem", "8rem", "6rem", "10rem", "5rem"];

function ChartLoadingPlaceholder({ label }) {
  return (
    <div
      className="chart-loading mt-5 h-64 rounded-xl bg-slate-400/10"
      role="status"
      aria-label={label}
    >
      {chartLoadingBarHeights.map((height, index) => (
        <span
          key={index}
          className="chart-loading__bar"
          style={{
            "--chart-loading-height": height,
            "--chart-loading-delay": `${index * 70}ms`,
          }}
        />
      ))}
    </div>
  );
}

const moduleIcons = {
  dashboard: LayoutDashboard,
  organisations: Building2,
  users: Users,
  plans: CreditCard,
  subscriptions: Activity,
  finance: CircleDollarSign,
  billing: Receipt,
  reports: BarChart3,
  audit: ShieldCheck,
  notifications: Bell,
  settings: Settings,
  profile: UserRound,
  support: MessageCircle,
};

const metrics = [
  { label: "Total Organisations", key: "totalOrganisations", icon: Building2 },
  { label: "Active Organisations", key: "activeOrganisations", icon: Activity },
  { label: "Suspended Organisations", key: "suspendedOrganisations", icon: LockKeyhole },
  { label: "Total Business Users", key: "totalBusinessUsers", icon: Users },
  { label: "Total Customers", key: "totalCustomers", icon: UserRound },
  { label: "Active Subscriptions", key: "activeSubscriptions", icon: CreditCard },
  { label: "Monthly Recurring Revenue", key: "mrrByCurrency", icon: TrendingUp },
  { label: "Total Collections", key: "totalCollectionsByCurrency", icon: CircleDollarSign },
];

const countFormatter = new Intl.NumberFormat("en-IN");

const formatCurrency = (amount, currency) => {
  const value = Number(amount);
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
};

const formatMonth = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
};

const isCurrencyTotalArray = (values) =>
  Array.isArray(values) &&
  values.every(
    (item) =>
      typeof item?.currency === "string" &&
      typeof item.amount === "string" &&
      Number.isFinite(Number(item.amount)),
  );

const isMonthKey = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

const isDashboardPayload = (payload) => {
  const values = payload?.metrics;
  return (
    payload?.success === true &&
    values &&
    [
      values.totalOrganisations,
      values.activeOrganisations,
      values.suspendedOrganisations,
      values.totalBusinessUsers,
      values.totalCustomers,
      values.activeSubscriptions,
      values.mrrExcludedSubscriptions,
    ].every((value) => Number.isFinite(value) && value >= 0) &&
    isCurrencyTotalArray(values.mrrByCurrency) &&
    isCurrencyTotalArray(values.totalCollectionsByCurrency) &&
    Array.isArray(payload.charts?.organisationGrowth) &&
    payload.charts.organisationGrowth.every(
      (item) =>
        isMonthKey(item?.month) &&
        Number.isFinite(item.count) &&
        item.count >= 0,
    ) &&
    Array.isArray(payload.charts?.revenueByCurrency) &&
    payload.charts.revenueByCurrency.every(
      (series) =>
        typeof series?.currency === "string" &&
        Array.isArray(series.values) &&
        series.values.every(
          (item) =>
            isMonthKey(item?.month) &&
            typeof item.amount === "string" &&
            Number.isFinite(Number(item.amount)),
        ),
    )
  );
};

const themeClasses = (darkMode) => ({
  canvas: darkMode ? "bg-[#081525] text-slate-100" : "bg-[#F4F7FB] text-slate-900",
  sidebar: darkMode
    ? "border-white/10 bg-[#0B1A2D]"
    : "border-slate-200 bg-white",
  card: darkMode
    ? "border-white/10 bg-[#102139]"
    : "border-slate-200 bg-white shadow-sm",
  surface: darkMode
    ? "border-white/10 bg-[#0C1A2C]"
    : "border-slate-200 bg-slate-50",
  muted: darkMode ? "text-slate-400" : "text-slate-500",
});

function UnavailablePanel({ title, description, darkMode }) {
  const theme = themeClasses(darkMode);
  return (
    <section className={`rounded-2xl border p-5 sm:p-6 ${theme.card}`}>
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-red-500/10 p-2.5 text-[#E50914]">
          <Activity aria-hidden="true" size={18} />
        </div>
        <div className="min-w-0">
          <h3 className="font-semibold">{title}</h3>
          <p className={`mt-1 text-sm leading-6 ${theme.muted}`}>{description}</p>
        </div>
      </div>
      <div
        className={`mt-5 grid min-h-32 place-items-center rounded-xl border border-dashed ${theme.surface}`}
        role="status"
      >
        <p className={`px-4 text-center text-sm ${theme.muted}`}>
          This activity view is not part of the current dashboard metrics phase.
        </p>
      </div>
    </section>
  );
}

function DashboardMetricValue({ metric, data, darkMode, prefersReducedMotion }) {
  const theme = themeClasses(darkMode);
  const value = data[metric.key];

  if (metric.key === "mrrByCurrency" || metric.key === "totalCollectionsByCurrency") {
    if (value.length === 0) {
      return (
        <p className={`mt-4 min-h-12 text-sm font-medium ${theme.muted}`}>
          {metric.key === "mrrByCurrency"
            ? "No verified recurring amounts"
            : "No posted CRM receipts"}
        </p>
      );
    }

    return (
      <div className="mt-4 min-h-12 space-y-1">
        {value.map(({ currency, amount }) => (
          <p key={currency} className="text-lg font-black tracking-tight tabular-nums">
            <AnimatedCounter
              value={Number(amount)}
              format={(currentValue) => formatCurrency(currentValue, currency)}
              prefersReducedMotion={prefersReducedMotion}
            />
          </p>
        ))}
      </div>
    );
  }

  return (
    <p className="mt-4 text-3xl font-black tracking-tight tabular-nums">
      <AnimatedCounter
        value={value}
        format={(currentValue) => countFormatter.format(Math.round(currentValue))}
        prefersReducedMotion={prefersReducedMotion}
      />
    </p>
  );
}

function DashboardOverview({ darkMode }) {
  const [dashboardState, setDashboardState] = useState({
    data: null,
    loading: true,
    error: "",
  });
  const [reloadKey, setReloadKey] = useState(0);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () => typeof window !== "undefined"
      && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true,
  );
  const theme = themeClasses(darkMode);
  const { data, loading, error } = dashboardState;
  const metricValues = data?.metrics;
  const organizationGrowth = data?.charts?.organisationGrowth || [];
  const revenueSeries = data?.charts?.revenueByCurrency || [];
  const hasOrganizationGrowth = organizationGrowth.some(({ count }) => count > 0);
  const retryDashboardMetrics = useCallback(() => {
    setDashboardState((current) => ({
      ...current,
      loading: true,
      error: "",
    }));
    setReloadKey((key) => key + 1);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mediaQuery) return undefined;

    const updatePreference = (event) => setPrefersReducedMotion(event.matches);
    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener("change", updatePreference);
      return () => mediaQuery.removeEventListener("change", updatePreference);
    }

    mediaQuery.addListener?.(updatePreference);
    return () => mediaQuery.removeListener?.(updatePreference);
  }, []);

  useEffect(() => {
    let active = true;

    getPlatformAdminDashboardMetrics()
      .then((payload) => {
        if (!isDashboardPayload(payload)) {
          throw new Error("The dashboard metrics response was invalid.");
        }
        if (active) {
          setDashboardState({ data: payload, loading: false, error: "" });
        }
      })
      .catch((requestError) => {
        if (active) {
          setDashboardState((current) => ({
            ...current,
            loading: false,
            error:
              typeof requestError?.message === "string" && requestError.message.trim()
                ? requestError.message
                : "Unable to load platform dashboard metrics.",
          }));
        }
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  return (
    <div className="space-y-6">
      <section>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#E50914]">
          Platform overview
        </p>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-2xl font-black tracking-tight sm:text-3xl">
              Dashboard Overview
            </h2>
            <p className={`mt-2 max-w-2xl text-sm leading-6 ${theme.muted}`}>
              Live platform-wide counts and verified billing summaries from database records.
            </p>
          </div>
          <button
            type="button"
            onClick={retryDashboardMetrics}
            disabled={loading}
            aria-label="Refresh dashboard metrics"
            data-auron-effects
            data-auron-magnetic
            className="inline-flex min-h-10 w-fit items-center gap-2 rounded-xl border border-slate-300/30 px-3 py-2 text-xs font-semibold transition hover:border-red-500/40 disabled:cursor-wait disabled:opacity-60"
          >
            <RefreshCw className={loading ? "animate-spin" : ""} size={15} aria-hidden="true" />
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </section>

      {error && (
        <div
          className="flex flex-col gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500 sm:flex-row sm:items-center sm:justify-between"
          role="alert"
        >
          <span>{error}</span>
          {!data && (
            <button
              type="button"
              onClick={retryDashboardMetrics}
              disabled={loading}
              aria-label="Retry dashboard metrics"
              className="min-h-9 rounded-lg border border-red-500/30 px-3 font-semibold hover:bg-red-500/10 disabled:opacity-60"
            >
              Try again
            </button>
          )}
        </div>
      )}

      <section aria-label="Platform metrics" className="kpi-stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
          <article
            key={metric.key}
            data-auron-spotlight
            className={`dashboard-card-enter rounded-2xl border p-4 transition duration-200 hover:-translate-y-0.5 hover:border-red-500/30 sm:p-5 ${theme.card}`}
          >
            <div className="flex items-start justify-between gap-3">
              <p className={`text-sm font-medium ${theme.muted}`}>{metric.label}</p>
              <span className="rounded-xl bg-[#E50914]/10 p-2.5 text-[#E50914]">
                <Icon aria-hidden="true" size={18} />
              </span>
            </div>
            {loading && !metricValues ? (
              <div className="mt-4 min-h-12 space-y-2" role="status" aria-label="Loading dashboard metrics">
                <span className="block h-8 w-2/3 animate-pulse rounded-lg bg-slate-400/20" />
                <span className="block h-3 w-1/2 animate-pulse rounded bg-slate-400/15" />
              </div>
            ) : metricValues ? (
              <>
                <DashboardMetricValue
                  metric={metric}
                  data={metricValues}
                  darkMode={darkMode}
                  prefersReducedMotion={prefersReducedMotion}
                />
                <p className={`mt-2 text-xs ${theme.muted}`}>
                  {metric.key === "totalBusinessUsers"
                    ? "Staff accounts; excludes Platform Admins and CRM customers"
                    : metric.key === "totalCustomers"
                      ? "Canonical CRM customer records"
                      : metric.key === "activeSubscriptions"
                        ? "Current active subscription lifecycle records"
                        : metric.key === "mrrByCurrency"
                          ? metricValues.mrrExcludedSubscriptions > 0
                            ? `${countFormatter.format(metricValues.mrrExcludedSubscriptions)} active subscriptions excluded because verified billing data or a supported cycle is unavailable`
                            : "Paid active subscriptions, monthly equivalent by currency"
                          : metric.key === "totalCollectionsByCurrency"
                            ? "All-time POSTED CRM receipts, by currency"
                            : "Current database records"}
                </p>
              </>
            ) : (
              <p className={`mt-4 min-h-12 text-sm ${theme.muted}`}>
                Metrics are not available.
              </p>
            )}
          </article>
          );
        })}
      </section>

      <section aria-label="Platform analytics" className="grid gap-5 xl:grid-cols-2">
        <section className={`dashboard-card-enter rounded-2xl border p-5 sm:p-6 ${theme.card}`}>
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-red-500/10 p-2.5 text-[#E50914]">
              <Activity aria-hidden="true" size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold">Organisation Growth</h3>
              <p className={`mt-1 text-sm leading-6 ${theme.muted}`}>
                New organisation registrations by month over the last 12 months.
              </p>
            </div>
          </div>
          {loading && !data ? (
            <ChartLoadingPlaceholder label="Loading organisation growth chart" />
          ) : !hasOrganizationGrowth ? (
            <div className={`mt-5 grid min-h-64 place-items-center rounded-xl border border-dashed ${theme.surface}`} role="status">
              <p className={`px-4 text-center text-sm ${theme.muted}`}>
                No organisation registrations in the last 12 months.
              </p>
            </div>
          ) : (
            <div className="mt-5 h-64 min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={organizationGrowth} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? "#334155" : "#CBD5E1"} />
                  <XAxis dataKey="month" tickFormatter={formatMonth} tick={{ fill: darkMode ? "#94A3B8" : "#64748B", fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: darkMode ? "#94A3B8" : "#64748B", fontSize: 11 }} />
                  <Tooltip labelFormatter={formatMonth} />
                  <Area
                    type="monotone"
                    dataKey="count"
                    name="New organisations"
                    stroke="#E50914"
                    fill="#E50914"
                    fillOpacity={0.16}
                    isAnimationActive={!prefersReducedMotion}
                    animationDuration={520}
                    animationEasing="ease-out"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className={`dashboard-card-enter rounded-2xl border p-5 sm:p-6 ${theme.card}`}>
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-red-500/10 p-2.5 text-[#E50914]">
              <TrendingUp aria-hidden="true" size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold">Revenue Analytics</h3>
              <p className={`mt-1 text-sm leading-6 ${theme.muted}`}>
                Verified AURON SaaS subscription payments by paid month and currency. CRM receipts are shown separately in Total Collections.
              </p>
            </div>
          </div>
          {loading && !data ? (
            <ChartLoadingPlaceholder label="Loading revenue chart" />
          ) : revenueSeries.length === 0 ? (
            <div className={`mt-5 grid min-h-64 place-items-center rounded-xl border border-dashed ${theme.surface}`} role="status">
              <p className={`px-4 text-center text-sm ${theme.muted}`}>
                No captured platform subscription payments in the last 12 months.
              </p>
            </div>
          ) : (
            <div className="mt-5 max-h-[34rem] space-y-6 overflow-y-auto pr-1">
              {revenueSeries.map(({ currency, values }) => {
                const chartValues = values.map(({ month, amount }) => ({
                  month,
                  amount: Number(amount),
                }));
                return (
                  <div key={currency}>
                    <p className={`mb-2 text-xs font-semibold ${theme.muted}`}>
                      Subscription revenue ({currency})
                    </p>
                    <div className="h-56 min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={chartValues} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? "#334155" : "#CBD5E1"} />
                          <XAxis dataKey="month" tickFormatter={formatMonth} tick={{ fill: darkMode ? "#94A3B8" : "#64748B", fontSize: 11 }} />
                          <YAxis tickFormatter={(value) => countFormatter.format(value)} tick={{ fill: darkMode ? "#94A3B8" : "#64748B", fontSize: 11 }} />
                          <Tooltip
                            labelFormatter={formatMonth}
                            formatter={(value) => formatCurrency(value, currency)}
                          />
                          <Legend />
                          <Area
                            type="monotone"
                            dataKey="amount"
                            name={currency}
                            stroke="#E50914"
                            fill="#E50914"
                            fillOpacity={0.16}
                            isAnimationActive={!prefersReducedMotion}
                            animationDuration={520}
                            animationEasing="ease-out"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </section>

      <section aria-label="Recent platform activity" className="grid gap-5 xl:grid-cols-3">
        <UnavailablePanel
          title="Recent Organisation Registrations"
          description="Detailed registration records are not included in the aggregate dashboard API."
          darkMode={darkMode}
        />
        <UnavailablePanel
          title="Recent Subscription Activities"
          description="Detailed subscription records are not included in the aggregate dashboard API."
          darkMode={darkMode}
        />
        <UnavailablePanel
          title="Recent Transactions"
          description="Detailed transaction records are not included in the aggregate dashboard API."
          darkMode={darkMode}
        />
      </section>
    </div>
  );
}

function ComingSoon({ module, darkMode }) {
  const theme = themeClasses(darkMode);
  return (
    <section className={`rounded-2xl border p-6 sm:p-8 ${theme.card}`}>
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#E50914]">
        Platform module
      </p>
      <h2 className="mt-2 text-2xl font-black">{module.label}</h2>
      <p className={`mt-3 max-w-2xl text-sm leading-6 ${theme.muted}`}>
        This module is not available yet. Its data and actions will be added only with
        dedicated Platform Admin APIs and backend authorization.
      </p>
      <div
        className={`mt-6 flex min-h-40 flex-col items-center justify-center rounded-xl border border-dashed px-5 text-center ${theme.surface}`}
        role="status"
      >
        <LockKeyhole className="mb-3 text-[#E50914]" aria-hidden="true" size={22} />
        <p className="font-semibold">Coming soon</p>
        <p className={`mt-1 text-sm ${theme.muted}`}>No placeholder records or actions are available.</p>
      </div>
    </section>
  );
}

export default function PlatformAdminDashboard({
  admin,
  onLogout,
  isLoggingOut = false,
  logoutError = "",
}) {
  const [activeModuleId, setActiveModuleId] = useState(() =>
    resolvePlatformAdminModule(
      typeof window === "undefined" ? "/platform-admin/dashboard" : window.location.pathname,
    )?.id || "dashboard",
  );
  const [darkMode, setDarkMode] = useState(() => {
    try {
      const saved = window.localStorage.getItem("auron_collect_theme");
      return saved ? saved === "dark" : true;
    } catch {
      return true;
    }
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const theme = themeClasses(darkMode);
  const activeModule = PLATFORM_ADMIN_MODULES.find(({ id }) => id === activeModuleId);

  useEffect(() => {
    try {
      window.localStorage.setItem("auron_collect_theme", darkMode ? "dark" : "light");
    } catch {
      // Theme selection remains usable when browser storage is unavailable.
    }
  }, [darkMode]);

  const navigateTo = useCallback((moduleId, { replace = false } = {}) => {
    const path = getPlatformAdminPath(moduleId);
    if (!path) return;
    if (window.location.pathname !== path) {
      window.history[replace ? "replaceState" : "pushState"]({}, "", path);
    }
    setActiveModuleId(moduleId);
    setMobileNavOpen(false);
    setProfileMenuOpen(false);
  }, []);

  useEffect(() => {
    if (!resolvePlatformAdminModule(window.location.pathname)) {
      window.history.replaceState(
        {},
        "",
        getPlatformAdminPath(activeModuleId) || getPlatformAdminPath("dashboard"),
      );
    }

    const handlePopState = () => {
      if (!isPlatformAdminPath(window.location.pathname)) {
        window.location.reload();
        return;
      }
      const route = resolvePlatformAdminModule(window.location.pathname);
      if (route) {
        setActiveModuleId(route.id);
      } else {
        navigateTo("dashboard", { replace: true });
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [activeModuleId, navigateTo]);

  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const handleEscape = (event) => {
      if (event.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [mobileNavOpen]);

  const hasModuleAccess = activeModule && canViewPlatformAdminModule(admin, activeModule.id);
  const adminRole = admin?.role || "Platform Admin";

  return (
    <div
      className={`platform-admin-shell min-h-screen ${theme.canvas}`}
      data-theme={darkMode ? "dark" : "light"}
      data-testid="platform-admin-dashboard"
    >
      {mobileNavOpen && (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-slate-950/60 lg:hidden"
          aria-label="Close Platform Admin navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <aside
        id="platform-admin-sidebar"
        aria-label="Platform Admin navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-[min(18rem,88vw)] flex-col border-r transition-transform duration-200 lg:translate-x-0 ${theme.sidebar} ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-[76px] items-center gap-3 border-b border-white/10 px-5">
          <img src="/auron-logo.png" alt="" className="h-10 w-10 object-contain" />
          <div className="min-w-0">
            <p className="truncate text-sm font-black tracking-[0.12em]">AURON COLLECT</p>
            <p className={`mt-1 truncate text-[10px] ${theme.muted}`}>ALPHA AURON PLATFORM</p>
          </div>
          <button
            type="button"
            className={`ml-auto rounded-lg p-2 ${theme.muted} hover:bg-white/10 lg:hidden`}
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="px-4 pt-5">
          <p className={`px-3 text-[10px] font-bold uppercase tracking-[0.16em] ${theme.muted}`}>
            Platform workspace
          </p>
        </div>
        <nav className="mt-3 flex-1 space-y-1 overflow-y-auto px-3 pb-4" aria-label="Platform modules">
          {PLATFORM_ADMIN_MODULES.map((module) => {
            const Icon = moduleIcons[module.id];
            const selected = activeModuleId === module.id;
            const permitted = canViewPlatformAdminModule(admin, module.id);
            return (
              <button
                type="button"
                key={module.id}
                aria-current={selected ? "page" : undefined}
                aria-disabled={!permitted}
                title={!permitted ? `Requires ${module.permission}` : module.label}
                onClick={() => permitted && navigateTo(module.id)}
                className={`group flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] font-medium transition ${
                  selected
                    ? "bg-[#E50914] text-white shadow-lg shadow-red-950/20"
                    : permitted
                      ? `${theme.muted} hover:bg-white/[0.07] hover:text-white`
                      : `${theme.muted} cursor-not-allowed opacity-50`
                }`}
              >
                <Icon size={17} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{module.label}</span>
                {!permitted && <LockKeyhole size={13} aria-label="Restricted" />}
                {selected && <ChevronRight className="ml-auto" size={15} aria-hidden="true" />}
              </button>
            );
          })}
        </nav>
        <div className={`m-4 rounded-xl border p-3 ${theme.surface}`}>
          <div className="flex items-center gap-2 text-xs font-semibold">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Independent admin session
          </div>
          <p className={`mt-1.5 text-[11px] leading-5 ${theme.muted}`}>
            Business and Customer Portal sessions are not used here.
          </p>
        </div>
      </aside>

      <div className="min-h-screen min-w-0 lg:pl-72">
        <header className={`sticky top-0 z-20 flex min-h-[76px] items-center justify-between gap-3 border-b px-4 backdrop-blur-xl sm:px-6 lg:px-8 ${theme.sidebar}`}>
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className={`rounded-xl border p-2.5 ${theme.surface} lg:hidden`}
              aria-label="Open Platform Admin navigation"
              aria-controls="platform-admin-sidebar"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen(true)}
            >
              <Menu size={19} aria-hidden="true" />
            </button>
            <nav aria-label="Breadcrumb" className="min-w-0">
              <ol className={`flex items-center gap-2 truncate text-xs sm:text-sm ${theme.muted}`}>
                <li className="hidden sm:block">Alpha Auron</li>
                <li className="hidden sm:block" aria-hidden="true">/</li>
                <li className="hidden sm:block">Platform Admin</li>
                <li aria-hidden="true"><ChevronRight size={14} /></li>
                <li className="truncate font-semibold text-current" aria-current="page">
                  {activeModule?.label || "Dashboard Overview"}
                </li>
              </ol>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <ThemeToggle
              darkMode={darkMode}
              setDarkMode={setDarkMode}
              bgSurface={theme.surface}
            />
            <button
              type="button"
              className={`relative rounded-xl border p-2.5 transition hover:border-red-500/40 ${theme.surface}`}
              aria-label="Open platform notifications"
              title="Platform notifications"
              onClick={() => navigateTo("notifications")}
            >
              <Bell size={17} aria-hidden="true" />
            </button>

            <div className="relative">
              <button
                type="button"
                id="platform-admin-profile-trigger"
                className={`flex min-h-11 items-center gap-2 rounded-xl border px-2.5 sm:px-3 ${theme.surface}`}
                aria-label="Open admin profile menu"
                aria-haspopup="menu"
                aria-controls="platform-admin-profile-menu"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((open) => !open)}
              >
                <span className="grid h-7 w-7 place-items-center rounded-full bg-[#E50914]/15 text-[#E50914]">
                  <UserRound size={15} aria-hidden="true" />
                </span>
                <span className="hidden max-w-36 text-left sm:block">
                  <span className="block truncate text-xs font-semibold">{admin?.email}</span>
                  <span className={`mt-0.5 block text-[10px] ${theme.muted}`}>{adminRole}</span>
                </span>
                <ChevronDown size={14} className={theme.muted} aria-hidden="true" />
              </button>
              <div
                id="platform-admin-profile-menu"
                role="menu"
                aria-label="Admin profile actions"
                aria-hidden={!profileMenuOpen}
                inert={!profileMenuOpen}
                data-open={profileMenuOpen}
                className={`dropdown-motion absolute right-0 top-[calc(100%+0.5rem)] z-50 w-64 rounded-2xl border p-2 shadow-2xl ${theme.card}`}
              >
                <div className="border-b border-white/10 px-3 py-2.5">
                  <p className="truncate text-sm font-semibold">{admin?.email}</p>
                  <p className={`mt-1 text-xs ${theme.muted}`}>{adminRole}</p>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!canViewPlatformAdminModule(admin, "profile")}
                  className="mt-1 flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-50"
                  onClick={() => navigateTo("profile")}
                >
                  <UserRound size={16} aria-hidden="true" />
                  Profile &amp; Security
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-red-400 hover:bg-red-500/10 disabled:opacity-60"
                  disabled={isLoggingOut}
                  onClick={onLogout}
                >
                  <LogOut size={16} aria-hidden="true" />
                  {isLoggingOut ? "Signing out…" : "Sign out"}
                </button>
              </div>
            </div>
          </div>
        </header>

        <main key={activeModuleId} className="platform-admin-main mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {logoutError && (
            <p className="mb-5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-500" role="alert">
              {logoutError}
            </p>
          )}
          {activeModule && !hasModuleAccess ? (
            <section className={`rounded-2xl border p-6 ${theme.card}`} role="alert">
              <h2 className="text-xl font-bold">Access restricted</h2>
              <p className={`mt-2 text-sm ${theme.muted}`}>
                Your Platform Admin account does not have the <code>{activeModule.permission}</code> permission.
              </p>
            </section>
          ) : activeModuleId === "dashboard" ? (
            <DashboardOverview darkMode={darkMode} />
          ) : activeModuleId === "organisations" ? (
            <PlatformAdminOrganisations darkMode={darkMode} admin={admin} />
          ) : activeModuleId === "users" ? (
            <PlatformAdminUsers darkMode={darkMode} admin={admin} />
          ) : activeModuleId === "plans" ? (
            <PlatformAdminPlans darkMode={darkMode} admin={admin} />
          ) : activeModuleId === "subscriptions" ? (
            <PlatformAdminSubscriptions darkMode={darkMode} admin={admin} />
          ) : activeModuleId === "finance" ? (
            <PlatformAdminFinance darkMode={darkMode} />
          ) : activeModuleId === "billing" ? (
            <PlatformAdminBilling darkMode={darkMode} />
          ) : activeModuleId === "reports" ? (
            <PlatformAdminReports darkMode={darkMode} />
          ) : activeModuleId === "audit" ? (
            <PlatformAdminAudit darkMode={darkMode} />
          ) : activeModuleId === "notifications" ? (
            <PlatformAdminNotifications darkMode={darkMode} />
          ) : activeModuleId === "settings" ? (
            <PlatformAdminSettings darkMode={darkMode} onThemeChange={setDarkMode} />
          ) : activeModuleId === "profile" ? (
            <PlatformAdminProfile darkMode={darkMode} onLogout={onLogout} />
          ) : activeModuleId === "support" ? (
            <PlatformAdminSupport darkMode={darkMode} admin={admin} />
          ) : activeModule ? (
            <ComingSoon module={activeModule} darkMode={darkMode} />
          ) : (
            <section className={`rounded-2xl border p-6 ${theme.card}`} role="status">
              <h2 className="text-xl font-bold">Platform module unavailable</h2>
              <p className={`mt-2 text-sm ${theme.muted}`}>Choose a module from the navigation.</p>
            </section>
          )}
          <footer className={`mt-10 border-t border-white/10 py-5 text-center text-[11px] ${theme.muted}`}>
            © {CURRENT_YEAR} Alpha Auron Private Limited · AURON COLLECT Platform Administration
          </footer>
        </main>
      </div>
    </div>
  );
}
