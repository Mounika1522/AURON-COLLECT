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
  Moon,
  Receipt,
  Settings,
  ShieldCheck,
  Sun,
  TrendingUp,
  UserRound,
  Users,
  X,
} from "lucide-react";
import {
  canViewPlatformAdminModule,
  getPlatformAdminPath,
  isPlatformAdminPath,
  PLATFORM_ADMIN_MODULES,
  resolvePlatformAdminModule,
} from "../services/platform-admin-navigation";
import PlatformAdminOrganisations from "./PlatformAdminOrganisations";

const CURRENT_YEAR = new Date().getFullYear();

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
};

const metrics = [
  { label: "Total Organisations", icon: Building2 },
  { label: "Active Organisations", icon: Activity },
  { label: "Suspended Organisations", icon: LockKeyhole },
  { label: "Total Business Users", icon: Users },
  { label: "Total Customers", icon: UserRound },
  { label: "Active Subscriptions", icon: CreditCard },
  { label: "Monthly Recurring Revenue", icon: TrendingUp },
  { label: "Total Collections", icon: CircleDollarSign },
];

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
          Unavailable until the platform data API is implemented.
        </p>
      </div>
    </section>
  );
}

function DashboardOverview({ darkMode }) {
  const theme = themeClasses(darkMode);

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
              Platform metrics will appear here when the authorized dashboard APIs are available.
            </p>
          </div>
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-amber-400/20 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-500">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            Metrics unavailable
          </span>
        </div>
      </section>

      <section aria-label="Platform metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(({ label, icon: Icon }) => (
          <article
            key={label}
            className={`rounded-2xl border p-4 transition duration-200 hover:-translate-y-0.5 hover:border-red-500/30 sm:p-5 ${theme.card}`}
          >
            <div className="flex items-start justify-between gap-3">
              <p className={`text-sm font-medium ${theme.muted}`}>{label}</p>
              <span className="rounded-xl bg-[#E50914]/10 p-2.5 text-[#E50914]">
                <Icon aria-hidden="true" size={18} />
              </span>
            </div>
            <p className="mt-5 text-3xl font-black tracking-tight" aria-label={`${label}: unavailable`}>
              —
            </p>
            <p className={`mt-2 text-xs ${theme.muted}`}>
              Unavailable until platform metrics API is implemented
            </p>
          </article>
        ))}
      </section>

      <section aria-label="Platform analytics" className="grid gap-5 xl:grid-cols-2">
        <UnavailablePanel
          title="Organisation Growth"
          description="Registration trends will be shown when platform reporting data is connected."
          darkMode={darkMode}
        />
        <UnavailablePanel
          title="Revenue Analytics"
          description="Revenue charts will use verified subscription and payment records when APIs are available."
          darkMode={darkMode}
        />
      </section>

      <section aria-label="Recent platform activity" className="grid gap-5 xl:grid-cols-3">
        <UnavailablePanel
          title="Recent Organisation Registrations"
          description="New organisation activity is not connected yet."
          darkMode={darkMode}
        />
        <UnavailablePanel
          title="Recent Subscription Activities"
          description="Subscription activity will appear here when an authorized API is implemented."
          darkMode={darkMode}
        />
        <UnavailablePanel
          title="Recent Transactions"
          description="Platform transaction data is unavailable in this UI-only step."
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
  const [darkMode, setDarkMode] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const theme = themeClasses(darkMode);
  const activeModule = PLATFORM_ADMIN_MODULES.find(({ id }) => id === activeModuleId);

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
    <div className={`min-h-screen ${theme.canvas}`} data-testid="platform-admin-dashboard">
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
            <button
              type="button"
              className={`rounded-xl border p-2.5 transition hover:border-red-500/40 ${theme.surface}`}
              aria-label={`Switch to ${darkMode ? "light" : "dark"} theme`}
              aria-pressed={!darkMode}
              onClick={() => setDarkMode((value) => !value)}
            >
              {darkMode ? <Sun size={17} className="text-amber-300" /> : <Moon size={17} />}
            </button>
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
                className={`flex min-h-11 items-center gap-2 rounded-xl border px-2.5 sm:px-3 ${theme.surface}`}
                aria-label="Open admin profile menu"
                aria-haspopup="menu"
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
              {profileMenuOpen && (
                <div
                  role="menu"
                  aria-label="Admin profile actions"
                  className={`absolute right-0 top-[calc(100%+0.5rem)] z-50 w-64 rounded-2xl border p-2 shadow-2xl ${theme.card}`}
                >
                  <div className="border-b border-white/10 px-3 py-2.5">
                    <p className="truncate text-sm font-semibold">{admin?.email}</p>
                    <p className={`mt-1 text-xs ${theme.muted}`}>{adminRole}</p>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canViewPlatformAdminModule(admin, "profile")}
                    className={`mt-1 flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-50`}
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
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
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
