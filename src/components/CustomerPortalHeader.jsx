import React, { useEffect, useRef, useState } from "react";
import {
  Bell,
  Check,
  CreditCard,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  UserRound,
  X
} from "lucide-react";
import ThemeToggle from "./ThemeToggle";

const tabs = [
  ["overview", "Overview", LayoutDashboard],
  ["invoices", "Invoices", FileText],
  ["payments", "Payments", CreditCard],
  ["notifications", "Notifications", Bell],
  ["profile", "Profile", UserRound]
];

function DropdownPresence({ open, children }) {
  const [mounted, setMounted] = useState(false);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    let frameId;
    let timeoutId;
    if (open) {
      if (!mounted) frameId = window.requestAnimationFrame(() => setMounted(true));
      else frameId = window.requestAnimationFrame(() => setEntered(true));
    } else if (mounted) {
      frameId = window.requestAnimationFrame(() => setEntered(false));
      const exitDuration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 160;
      timeoutId = window.setTimeout(() => setMounted(false), exitDuration);
    }
    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      if (timeoutId) window.clearTimeout(timeoutId);
    };
  }, [open, mounted]);

  if (!mounted) return null;
  return (
    <div
      aria-hidden={!open}
      inert={!open}
      data-open={entered && open ? "true" : "false"}
      className="dropdown-motion absolute right-0 top-12 z-50 w-80 max-w-[90vw] overflow-hidden rounded-xl border shadow-2xl"
    >
      {children}
    </div>
  );
}

const formatNotificationDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short"
      }).format(date);
};

export default function CustomerPortalHeader({
  user,
  unreadCount,
  darkMode,
  setDarkMode,
  bgCard,
  bgSurface,
  customerPortalTab,
  setCustomerPortalTab,
  notifications = [],
  onMarkRead,
  onLogout
}) {
  const [showNotifications, setShowNotifications] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const notificationRoot = useRef(null);
  const notificationTrigger = useRef(null);
  const menuTrigger = useRef(null);
  const mobileDrawer = useRef(null);
  const recentNotifications = notifications.slice(0, 5);

  useEffect(() => {
    if (!showMobileMenu) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setShowMobileMenu(false);
        menuTrigger.current?.focus();
      }
    };
    document.addEventListener("keydown", closeOnEscape);
    const focusTimer = window.setTimeout(() => {
      mobileDrawer.current?.querySelector("button")?.focus();
    }, 0);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      window.clearTimeout(focusTimer);
    };
  }, [showMobileMenu]);

  const closeMobileMenu = () => {
    setShowMobileMenu(false);
    menuTrigger.current?.focus();
  };

  useEffect(() => {
    if (!showNotifications) return undefined;

    const closeOnOutsideClick = (event) => {
      if (!notificationRoot.current?.contains(event.target)) {
        setShowNotifications(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setShowNotifications(false);
        notificationTrigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [showNotifications]);

  return (
    <>
    <header className={`customer-portal-header sticky top-0 z-30 border-b ${bgCard}`}>
      <div className="relative flex min-h-[4.5rem] items-center gap-2 px-3 sm:min-h-[4.75rem] sm:gap-3 sm:px-6 lg:px-8">
        <div className="customer-portal-header__brand flex min-w-0 shrink-0 items-center gap-2.5 sm:gap-3">
          <img
            src="/auron-logo.png"
            alt="Auron Collect"
            className="h-9 w-9 shrink-0 object-contain sm:h-10 sm:w-10"
          />
          <div className="min-w-0 leading-tight">
            <span className="block truncate text-[11px] font-extrabold tracking-[0.08em] sm:text-xs">
              AURON COLLECT
            </span>
            <span className={`mt-1 block text-[9px] font-bold uppercase tracking-[0.12em] ${darkMode ? "text-blue-300" : "text-blue-700"}`}>
              CUSTOMER PORTAL
            </span>
          </div>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-2">
          <button
            type="button"
            ref={menuTrigger}
            className={`grid h-9 w-9 place-items-center rounded-xl border sm:h-10 sm:w-10 xl:hidden ${bgSurface}`}
            aria-label={showMobileMenu ? "Close navigation menu" : "Open navigation menu"}
            aria-controls="customer-mobile-navigation"
            aria-expanded={showMobileMenu}
            onClick={() => setShowMobileMenu((open) => !open)}
          >
            {showMobileMenu ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <div className="flex min-w-0 items-center gap-2 border-l pl-2 sm:pl-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#E50914]/10 text-xs font-extrabold text-[#E50914]">
              {(user?.fullName || "C").trim().charAt(0).toUpperCase()}
            </span>
            <span className="max-w-20 truncate text-[10px] font-semibold sm:max-w-36 sm:text-xs">
              {user?.fullName}
            </span>
          </div>
          <div className="relative shrink-0" ref={notificationRoot}>
            <button
              ref={notificationTrigger}
              aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
              aria-expanded={showNotifications}
              aria-controls="customer-notifications-dropdown"
              onClick={() => setShowNotifications((open) => !open)}
              className={`relative grid h-9 w-9 place-items-center rounded-xl border sm:h-10 sm:w-10 ${bgSurface}`}
              title="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span
                  data-active="true"
                  className="unread-indicator absolute -right-2 -top-2 min-w-5 rounded-full border border-white bg-[#E50914] px-1 py-0.5 text-center text-[9px] font-extrabold leading-none text-white"
                >
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </button>
            <DropdownPresence open={showNotifications}>
              <div id="customer-notifications-dropdown" className={bgCard}>
                <div className="flex items-center justify-between border-b p-3">
                  <div>
                    <h2 className="text-xs font-bold">Notifications</h2>
                    <p className="mt-1 text-[10px] opacity-70">{unreadCount} unread</p>
                  </div>
                  <button
                    type="button"
                    className="notification-action rounded-md px-2 py-1 text-[10px] font-semibold text-[#E50914]"
                    onClick={() => {
                      setCustomerPortalTab("notifications");
                      setShowNotifications(false);
                      notificationTrigger.current?.focus();
                    }}
                  >
                    View all
                  </button>
                </div>
                <div className="max-h-80 overflow-y-auto">
                  {recentNotifications.map((notification) => (
                    <article
                      key={notification.id}
                      data-read={Boolean(notification.readAt)}
                      className={`notification-item border-b p-3 ${
                        notification.readAt ? "" : "bg-[#E50914]/5"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-xs font-semibold">{notification.title}</h3>
                          <p className="mt-1 text-[11px] opacity-75">{notification.message}</p>
                          <p className="mt-1 text-[10px] opacity-60">
                            {formatNotificationDate(notification.createdAt)}
                          </p>
                          {(notification.invoice || notification.receipt) && (
                            <button
                              type="button"
                              className="notification-action mt-2 rounded-sm text-[10px] font-semibold text-[#E50914]"
                              onClick={() => {
                                setCustomerPortalTab(notification.invoice ? "invoices" : "payments");
                                setShowNotifications(false);
                                notificationTrigger.current?.focus();
                              }}
                            >
                              View {notification.invoice
                                ? `invoice ${notification.invoice.invoiceNumber}`
                                : `receipt ${notification.receipt.receiptNumber}`}
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label="Mark notification as read"
                          aria-hidden={Boolean(notification.readAt)}
                          tabIndex={notification.readAt ? -1 : 0}
                          disabled={Boolean(notification.readAt)}
                          className="notification-action dropdown-item shrink-0 rounded-lg border p-1.5"
                          onClick={() => onMarkRead?.(notification)}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </article>
                  ))}
                  {recentNotifications.length === 0 && (
                    <p className="p-4 text-center text-xs opacity-70">You have no notifications.</p>
                  )}
                </div>
              </div>
            </DropdownPresence>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center sm:h-10 sm:w-10">
            <ThemeToggle
              darkMode={darkMode}
              setDarkMode={setDarkMode}
              bgSurface={bgSurface}
            />
          </div>
          <button
            type="button"
            aria-label="Sign out"
            onClick={onLogout}
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl border sm:h-10 sm:w-10 ${bgSurface}`}
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
    <aside className={`customer-portal-sidebar hidden xl:flex ${bgCard}`} aria-label="Customer navigation">
      <div className="customer-portal-sidebar__heading">
        <p>Customer workspace</p>
        <span>ACCOUNT</span>
      </div>
      <nav className="customer-portal-sidebar__nav" aria-label="Customer sections">
        {tabs.map(([id, label, Icon]) => (
          <button
            type="button"
            key={id}
            aria-current={customerPortalTab === id ? "page" : undefined}
            onClick={() => setCustomerPortalTab(id)}
            className={customerPortalTab === id ? "is-active" : ""}
          >
            <Icon aria-hidden="true" size={18} />
            <span>{label}</span>
            {id === "notifications" && unreadCount > 0 && (
              <span className="customer-portal-sidebar__count">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </button>
        ))}
      </nav>
      <div className="customer-portal-sidebar__account">
        <span className="customer-portal-sidebar__status" aria-hidden="true" />
        <span>Secure customer access</span>
      </div>
    </aside>
    {showMobileMenu && (
      <div className="customer-portal-drawer-layer">
        <button
          type="button"
          className="customer-portal-drawer-backdrop"
          aria-label="Close customer navigation"
          onClick={closeMobileMenu}
        />
        <aside
          id="customer-mobile-navigation"
          ref={mobileDrawer}
          className={`customer-portal-drawer ${bgCard}`}
          role="dialog"
          aria-modal="true"
          aria-label="Customer navigation"
        >
          <div className="customer-portal-sidebar__heading">
            <p>Customer workspace</p>
            <button type="button" aria-label="Close navigation" onClick={closeMobileMenu}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <nav className="customer-portal-sidebar__nav" aria-label="Customer sections">
            {tabs.map(([id, label, Icon]) => (
              <button
                type="button"
                key={id}
                aria-current={customerPortalTab === id ? "page" : undefined}
                onClick={() => {
                  setCustomerPortalTab(id);
                  closeMobileMenu();
                }}
                className={customerPortalTab === id ? "is-active" : ""}
              >
                <Icon aria-hidden="true" size={18} />
                <span>{label}</span>
                {id === "notifications" && unreadCount > 0 && (
                  <span className="customer-portal-sidebar__count">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </aside>
      </div>
    )}
    </>
  );
}
