import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CircleDollarSign,
  CreditCard,
  Download,
  FileText,
  RefreshCw
} from "lucide-react";
import CustomerPortalHeader from "./CustomerPortalHeader";
import CustomerAuronAssistant from "./CustomerAuronAssistant";
import DataTableTools from "./DataTableTools";
import AnimatedCounter from "./AnimatedCounter";
import { apiDownload, apiRequest } from "../services/api";

const formatCurrency = (value, currency = "INR") => {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2
    }).format(Number(value || 0));
  } catch {
    return `${currency} ${Number(value || 0).toFixed(2)}`;
  }
};

const formatCount = (value) => new Intl.NumberFormat("en-IN").format(Math.round(value));

const formatDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(date);
};

const amountFor = (value, currency) => formatCurrency(value, currency || "INR");

export default function CustomerPortal({
  user,
  onSessionExpired,
  onLogout,
  darkMode,
  setDarkMode,
  bgCanvas,
  bgCard,
  bgSurface,
  textMuted,
  borderSubtle,
  prefersReducedMotion = false
}) {
  const [activeTab, setActiveTab] = useState("overview");
  const [dashboard, setDashboard] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [profile, setProfile] = useState(null);
  const receiptDownloadRequested = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileTimeZone, setProfileTimeZone] = useState("Asia/Kolkata");
  const [profileNotice, setProfileNotice] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const request = useCallback(
    (endpoint, options = {}) => apiRequest(endpoint, options),
    []
  );

  const fetchPortalData = useCallback(async () => {
      const [dashboardResponse, invoiceResponse, receiptResponse, notificationResponse, profileResponse] =
        await Promise.all([
          request("/api/customer-portal/dashboard"),
          request("/api/customer-portal/invoices"),
          request("/api/customer-portal/receipts"),
          request("/api/customer-portal/notifications"),
          request("/api/customer-portal/profile")
        ]);
      return {
        dashboard: dashboardResponse.dashboard,
        invoices: invoiceResponse.invoices || [],
        receipts: receiptResponse.receipts || [],
        notifications: notificationResponse.notifications || [],
        profile: profileResponse.profile
      };
  }, [request]);

  const applyPortalData = useCallback((data) => {
    setDashboard(data.dashboard);
    setInvoices(data.invoices);
    setReceipts(data.receipts);
    setNotifications(data.notifications);
    setProfile(data.profile);
    setProfileName(data.profile?.fullName || "");
    setProfileTimeZone(data.profile?.timeZone || "Asia/Kolkata");
  }, []);

  const handleLoadError = useCallback((requestError) => {
      if (requestError.status === 401) {
        onSessionExpired();
      } else {
        console.error("Customer portal data request failed:", requestError);
        setError(requestError.message || "Unable to load your account data.");
      }
  }, [onSessionExpired]);

  const loadPortal = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      applyPortalData(await fetchPortalData());
    } catch (requestError) {
      handleLoadError(requestError);
    } finally {
      setLoading(false);
    }
  }, [applyPortalData, fetchPortalData, handleLoadError]);

  useEffect(() => {
    let active = true;
    fetchPortalData()
      .then((data) => {
        if (!active) return;
        applyPortalData(data);
        setLoading(false);
      })
      .catch((requestError) => {
        if (!active) return;
        handleLoadError(requestError);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyPortalData, fetchPortalData, handleLoadError]);

  const unreadCount = useMemo(
    () => notifications.filter((notification) => !notification.readAt).length,
    [notifications]
  );

  const downloadInvoice = async (invoice) => {
    setBusy(true);
    setError("");
    try {
      const blob = await apiDownload(
        `/api/customer-portal/invoices/${encodeURIComponent(invoice.id)}/pdf`
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${String(invoice.invoiceNumber || "invoice").replace(/[^a-zA-Z0-9._-]/g, "_")}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      if (requestError.status === 401) onSessionExpired();
      else setError(requestError.message || "The invoice PDF could not be downloaded.");
    } finally {
      setBusy(false);
    }
  };

  const downloadReceipt = useCallback(async (receipt) => {
    setBusy(true);
    setError("");
    try {
      const blob = await apiDownload(
        `/api/customer-portal/receipts/${encodeURIComponent(receipt.id)}/pdf`
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${String(receipt.receiptNumber || "receipt").replace(/[^a-zA-Z0-9._-]/g, "_")}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      if (requestError.status === 401) onSessionExpired();
      else setError(requestError.message || "The receipt PDF could not be downloaded.");
    } finally {
      setBusy(false);
    }
  }, [onSessionExpired]);

  const requestedReceiptId = new URLSearchParams(window.location.search).get("receiptId");
  const requestedReceiptUnavailable = Boolean(
    requestedReceiptId &&
    !loading &&
    !receipts.some(({ id }) => id === requestedReceiptId)
  );
  useEffect(() => {
    if (!requestedReceiptId || loading || receiptDownloadRequested.current) return;

    receiptDownloadRequested.current = true;
    const receipt = receipts.find(({ id }) => id === requestedReceiptId);
    if (!receipt) return;

    const url = new URL(window.location.href);
    url.searchParams.delete("receiptId");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`
    );
    void Promise.resolve().then(() => downloadReceipt(receipt));
  }, [downloadReceipt, loading, receipts, requestedReceiptId]);

  const markRead = async (notification) => {
    try {
      await request(
        `/api/customer-portal/notifications/${encodeURIComponent(notification.id)}/read`,
        { method: "PATCH", body: JSON.stringify({}) }
      );
      setNotifications((previous) =>
        previous.map((item) =>
          item.id === notification.id
            ? { ...item, readAt: new Date().toISOString() }
            : item
        )
      );
    } catch (requestError) {
      if (requestError.status === 401) onSessionExpired();
      else setError(requestError.message || "Unable to update the notification.");
    }
  };

  const markAllRead = async () => {
    try {
      await request("/api/customer-portal/notifications/read-all", {
        method: "PATCH",
        body: JSON.stringify({})
      });
      setNotifications((previous) =>
        previous.map((item) => ({
          ...item,
          readAt: item.readAt || new Date().toISOString()
        }))
      );
    } catch (requestError) {
      if (requestError.status === 401) onSessionExpired();
      else setError(requestError.message || "Unable to update notifications.");
    }
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request("/api/customer-portal/profile", {
        method: "PATCH",
        body: JSON.stringify({
          fullName: profileName,
          timeZone: profileTimeZone
        })
      });
      await loadPortal();
      setProfileNotice("Profile and reminder time zone updated.");
    } catch (requestError) {
      setProfileNotice("");
      if (requestError.status === 401) onSessionExpired();
      else setError(requestError.message || "Unable to update your profile.");
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await request("/api/customer-portal/profile/password", {
        method: "PATCH",
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword
        })
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setError("");
    } catch (requestError) {
      if (requestError.status === 401 && requestError.message.includes("token")) {
        onSessionExpired();
      } else {
        setError(requestError.message || "Unable to update your password.");
      }
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    let logoutMessage = "";
    try {
      await request("/api/customer-auth/logout", {
        method: "POST",
        body: JSON.stringify({})
      });
    } catch (requestError) {
      try {
        await apiRequest("/api/auth/logout", {
          method: "POST",
          body: JSON.stringify({})
        });
      } catch (clearError) {
        console.error("Customer session cookie cleanup failed:", clearError);
        logoutMessage = "The local session was cleared, but server-side sign-out could not be confirmed.";
      }
      if (requestError.status !== 401) {
        console.error("Customer sign-out request failed:", requestError);
      }
    }
    onLogout(logoutMessage);
  };

  const shellClass = `mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8`;
  const panelClass = `portal-interactive-card dashboard-card-enter rounded-2xl border p-5 sm:p-6 ${bgCard}`;
  const tableClass = "portal-data-table w-full min-w-[640px] text-left text-xs";
  if (loading) {
    return (
      <div className={`customer-portal-shell min-h-screen overflow-x-clip ${bgCanvas}`} data-theme={darkMode ? "dark" : "light"}>
        <CustomerPortalHeader
          user={user}
          unreadCount={0}
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          bgCard={bgCard}
          bgSurface={bgSurface}
          customerPortalTab={activeTab}
          setCustomerPortalTab={setActiveTab}
          notifications={notifications}
          onMarkRead={markRead}
          onLogout={signOut}
        />
        <main className={`${shellClass} space-y-6`}>
          <div className={`h-7 w-48 animate-pulse rounded ${darkMode ? "bg-white/10" : "bg-slate-200"}`} />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className={`h-28 animate-pulse rounded-2xl border ${bgCard}`} />
            ))}
          </div>
          <div className={`h-64 animate-pulse rounded-2xl border ${bgCard}`} />
        </main>
      </div>
    );
  }

  return (
    <div className={`customer-portal-shell min-h-screen overflow-x-clip ${bgCanvas}`} data-theme={darkMode ? "dark" : "light"}>
      <CustomerPortalHeader
        user={profile || user}
        unreadCount={unreadCount}
        darkMode={darkMode}
        setDarkMode={setDarkMode}
        bgCard={bgCard}
        bgSurface={bgSurface}
        customerPortalTab={activeTab}
        setCustomerPortalTab={setActiveTab}
        notifications={notifications}
        onMarkRead={markRead}
        onLogout={signOut}
      />

      <main className={`${shellClass} space-y-7 pb-12 sm:space-y-8`}>
        {(error || requestedReceiptUnavailable) && (
          <div role="alert" className={`flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm ${darkMode ? "text-rose-300" : "text-rose-700"}`}>
            <span>{error || "That receipt is not available in this customer account."}</span>
            <button onClick={loadPortal} className="rounded-lg border border-rose-400/30 p-2" aria-label="Retry loading">
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        )}

        <div key={activeTab} className="page-enter space-y-6 sm:space-y-7">
        {activeTab === "overview" && (
          <>
            <section className={`portal-welcome flex flex-col gap-5 rounded-2xl border p-5 sm:flex-row sm:items-center sm:justify-between sm:p-7 ${bgCard}`}>
              <div className="flex min-w-0 items-center gap-4">
                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#E50914]/10 text-lg font-extrabold text-[#E50914] sm:h-14 sm:w-14">
                  {(profile?.fullName || user?.fullName || "C").trim().charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className={`text-[10px] font-bold uppercase tracking-[0.16em] ${textMuted}`}>
                    Customer account
                  </p>
                  <h1 className="mt-1 truncate text-xl font-extrabold tracking-tight sm:text-2xl">
                  Welcome, {profile?.fullName || user?.fullName}
                  </h1>
                  <p className={`mt-1 text-xs ${textMuted}`}>
                  {dashboard?.customer?.name || "Your customer account"}
                  {dashboard?.customer?.customerCode ? ` · ${dashboard.customer.customerCode}` : ""}
                  </p>
                </div>
              </div>
              <button onClick={loadPortal} className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 self-start rounded-xl border px-4 text-xs font-semibold sm:self-auto ${bgSurface}`}>
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </section>
            <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-4 kpi-stagger">
              {[
                {
                  label: "Total invoices",
                  value: dashboard?.totalInvoices,
                  counterValue: dashboard?.totalInvoices,
                  formatCounter: formatCount,
                  caption: "Invoices on your account",
                  icon: FileText
                },
                {
                  label: "Outstanding amount",
                  value: formatCurrency(dashboard?.outstandingAmount),
                  counterValue: dashboard?.outstandingAmount,
                  formatCounter: formatCurrency,
                  caption: "Current balance due",
                  icon: CircleDollarSign
                },
                {
                  label: "Paid amount",
                  value: formatCurrency(dashboard?.paidAmount),
                  counterValue: dashboard?.paidAmount,
                  formatCounter: formatCurrency,
                  caption: "Payments allocated",
                  icon: CreditCard
                },
                {
                  label: "Overdue amount",
                  value: formatCurrency(dashboard?.overdueAmount),
                  counterValue: dashboard?.overdueAmount,
                  formatCounter: formatCurrency,
                  caption: "Past-due invoices",
                  icon: AlertTriangle
                }
              ].map(({ label, value, counterValue, formatCounter, caption, icon: Icon }) => (
                <section key={label} data-auron-spotlight className={`${panelClass} flex min-h-36 flex-col justify-between`}>
                  <div className="flex items-start justify-between gap-3">
                    <p className={`text-[10px] font-bold uppercase tracking-[0.12em] ${textMuted}`}>{label}</p>
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#E50914]/10 text-[#E50914]">
                      <Icon className="h-4 w-4" />
                    </span>
                  </div>
                  <div>
                    <p className="mt-4 break-words text-xl font-extrabold tabular-nums sm:text-2xl">
                      {counterValue !== null &&
                      counterValue !== undefined &&
                      Number.isFinite(Number(counterValue)) ? (
                        <AnimatedCounter
                          value={counterValue}
                          format={formatCounter}
                          prefersReducedMotion={prefersReducedMotion}
                        />
                      ) : value ?? "—"}
                    </p>
                    <p className={`mt-1 text-[11px] ${textMuted}`}>{caption}</p>
                  </div>
                </section>
              ))}
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <section className={`${panelClass} min-h-64`}>
                <div className="mb-4">
                  <h2 className="text-sm font-bold">Upcoming payments</h2>
                  <p className={`mt-1 text-[11px] ${textMuted}`}>Invoices due soon</p>
                </div>
                {(dashboard?.upcomingInvoices || []).length === 0 ? (
                  <p className={`text-xs ${textMuted}`}>No payments are due in the next 30 days.</p>
                ) : (
                  <div className="space-y-3">
                    {dashboard.upcomingInvoices.map((invoice) => (
                      <div key={invoice.id} className={`flex items-center justify-between gap-4 border-b border-gray-500/10 py-3 last:border-0 last:pb-0 first:pt-0`}>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold">{invoice.invoiceNumber}</p>
                          <p className={`mt-1 text-[11px] ${textMuted}`}>Due {formatDate(invoice.dueDate)}</p>
                        </div>
                        <p className="shrink-0 text-xs font-bold tabular-nums">{amountFor(invoice.outstanding, invoice.currency)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              <section className={`${panelClass} min-h-64`}>
                <div className="mb-4">
                  <h2 className="text-sm font-bold">Recent payments</h2>
                  <p className={`mt-1 text-[11px] ${textMuted}`}>Latest posted receipts</p>
                </div>
                {(dashboard?.recentReceipts || []).length === 0 ? (
                  <p className={`text-xs ${textMuted}`}>No posted payment receipts are available.</p>
                ) : (
                  <div className="space-y-3">
                    {dashboard.recentReceipts.slice(0, 5).map((receipt) => (
                      <div key={receipt.id} className="flex items-center justify-between gap-4 border-b border-gray-500/10 py-3 last:border-0 last:pb-0 first:pt-0">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold">{receipt.receiptNumber}</p>
                          <p className={`mt-1 text-[11px] ${textMuted}`}>{formatDate(receipt.receiptDate)}</p>
                        </div>
                        <p className="shrink-0 text-xs font-bold tabular-nums">{amountFor(receipt.amount, receipt.currency)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <section className={panelClass}>
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold">Recent invoices</h2>
                  <p className={`mt-1 text-[11px] ${textMuted}`}>Your latest billing activity</p>
                </div>
              </div>
              <DataTableTools
                rows={dashboard?.recentInvoices || []}
                searchLabel="invoices"
                getSearchText={(invoice) => [
                  invoice.invoiceNumber,
                  invoice.status,
                  invoice.invoiceDate,
                  invoice.dueDate,
                  invoice.total,
                  invoice.outstanding,
                ].join(" ")}
                filters={[
                  { key: "status", label: "status", getValue: (invoice) => invoice.status }
                ]}
                loading={loading}
                emptyText="No issued invoices are available."
              >
                {({ rows: pageInvoices, emptyMessage }) => (
                  <div className="max-w-full overflow-x-auto rounded-xl border">
                    <table className={tableClass}>
                      <thead className={textMuted}>
                        <tr className="border-b">
                          <th className="pb-3">Invoice</th>
                          <th className="pb-3">Due date</th>
                          <th className="pb-3">Total</th>
                          <th className="pb-3">Outstanding</th>
                          <th className="pb-3">Status</th>
                          <th className="pb-3">PDF</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageInvoices.map((invoice) => (
                          <tr key={invoice.id} className={`border-b ${borderSubtle}`}>
                            <td className="py-3 font-semibold">{invoice.invoiceNumber}</td>
                            <td className="py-3">{formatDate(invoice.dueDate)}</td>
                            <td className="py-3">{amountFor(invoice.total, invoice.currency)}</td>
                            <td className="py-3">{amountFor(invoice.outstanding, invoice.currency)}</td>
                            <td className="py-3">{invoice.status}</td>
                            <td className="py-3">
                              <button
                                aria-label={`Download invoice ${invoice.invoiceNumber}`}
                                className="rounded-lg border p-2 hover:border-[#E50914]"
                                disabled={busy}
                                onClick={() => downloadInvoice(invoice)}
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                        {pageInvoices.length === 0 && (
                          <tr><td className={`py-5 ${textMuted}`} colSpan={6}>{emptyMessage}</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </DataTableTools>
            </section>
          </>
        )}

        {activeTab === "invoices" && (
          <section className={panelClass}>
            <div className="mb-5">
              <p className={`text-[10px] font-bold uppercase tracking-[0.14em] text-[#E50914]`}>Account documents</p>
              <h1 className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">Invoice history</h1>
              <p className={`mt-1 text-xs ${textMuted}`}>Review balances, due dates and download invoice PDFs.</p>
            </div>
            <DataTableTools
              rows={invoices}
              searchLabel="invoices"
              getSearchText={(invoice) => [
                invoice.invoiceNumber,
                invoice.status,
                invoice.invoiceDate,
                invoice.dueDate,
                invoice.total,
                invoice.outstanding,
              ].join(" ")}
              filters={[
                { key: "status", label: "status", getValue: (invoice) => invoice.status }
              ]}
              loading={loading}
              emptyText="No issued invoices are available."
            >
              {({ rows: pageInvoices, emptyMessage }) => (
                <div className="max-w-full overflow-x-auto rounded-xl border">
              <table className={tableClass}>
                <thead className={textMuted}>
                  <tr className="border-b">
                    <th className="pb-3">Invoice</th>
                    <th className="pb-3">Invoice date</th>
                    <th className="pb-3">Due date</th>
                    <th className="pb-3">Total</th>
                    <th className="pb-3">Paid</th>
                    <th className="pb-3">Outstanding</th>
                    <th className="pb-3">Status</th>
                    <th className="pb-3">Download</th>
                  </tr>
                </thead>
                <tbody>
                  {pageInvoices.map((invoice) => (
                    <tr key={invoice.id} className={`border-b ${borderSubtle}`}>
                      <td className="py-3 font-semibold">{invoice.invoiceNumber}</td>
                      <td className="py-3">{formatDate(invoice.invoiceDate)}</td>
                      <td className="py-3">{formatDate(invoice.dueDate)}</td>
                      <td className="py-3">{amountFor(invoice.total, invoice.currency)}</td>
                      <td className="py-3">{amountFor(invoice.paid, invoice.currency)}</td>
                      <td className="py-3">{amountFor(invoice.outstanding, invoice.currency)}</td>
                      <td className="py-3">{invoice.status}</td>
                      <td className="py-3">
                        <button className="inline-flex items-center gap-1 rounded-lg border px-2 py-1.5" disabled={busy} onClick={() => downloadInvoice(invoice)}>
                          <Download className="h-3.5 w-3.5" /> PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                  {pageInvoices.length === 0 && (
                    <tr><td className={`py-6 ${textMuted}`} colSpan={8}>{emptyMessage}</td></tr>
                  )}
                </tbody>
              </table>
                </div>
              )}
            </DataTableTools>
          </section>
        )}

        {activeTab === "payments" && (
          <section className={panelClass}>
            <div className="mb-5">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#E50914]">Receipts and transactions</p>
              <h1 className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">Payment history</h1>
              <p className={`mt-1 text-xs ${textMuted}`}>View posted receipts and payment allocations.</p>
            </div>
            <DataTableTools
              rows={receipts}
              searchLabel="payment history"
              getSearchText={(receipt) => [
                receipt.receiptNumber,
                receipt.paymentMethod,
                receipt.transactionReference,
                receipt.receiptDate,
                receipt.amount,
                receipt.allocations.map((allocation) => allocation.invoice?.invoiceNumber).join(" "),
              ].join(" ")}
              filters={[
                { key: "method", label: "payment method", getValue: (receipt) => receipt.paymentMethod }
              ]}
              loading={loading}
              emptyText="No posted receipts are available."
            >
              {({ rows: pageReceipts, emptyMessage }) => (
                <div className="max-w-full overflow-x-auto rounded-xl border">
              <table className={tableClass}>
                <thead className={textMuted}>
                  <tr className="border-b">
                    <th className="pb-3">Receipt</th>
                    <th className="pb-3">Date</th>
                    <th className="pb-3">Method</th>
                    <th className="pb-3">Reference</th>
                    <th className="pb-3">Amount</th>
                    <th className="pb-3">Allocated invoices</th>
                  </tr>
                </thead>
                <tbody>
                  {pageReceipts.map((receipt) => (
                    <tr key={receipt.id} className={`border-b ${borderSubtle}`}>
                      <td className="py-3 font-semibold">{receipt.receiptNumber}</td>
                      <td className="py-3">{formatDate(receipt.receiptDate)}</td>
                      <td className="py-3">{receipt.paymentMethod}</td>
                      <td className="py-3">{receipt.transactionReference || "—"}</td>
                      <td className="py-3">{amountFor(receipt.amount, receipt.currency)}</td>
                      <td className="py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{receipt.allocations.map((allocation) => allocation.invoice?.invoiceNumber).filter(Boolean).join(", ") || "Unallocated"}</span>
                          <button
                            type="button"
                            className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-2 py-1.5"
                            disabled={busy}
                            onClick={() => downloadReceipt(receipt)}
                          >
                            <Download className="h-3 w-3" /> PDF
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {pageReceipts.length === 0 && (
                    <tr><td className={`py-6 ${textMuted}`} colSpan={6}>{emptyMessage}</td></tr>
                  )}
                </tbody>
              </table>
                </div>
              )}
            </DataTableTools>
          </section>
        )}

        {activeTab === "notifications" && (
          <section className={panelClass}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#E50914]">Account updates</p>
                <h1 className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">Notifications</h1>
                <p className={`mt-1 text-xs ${textMuted}`}>{unreadCount} unread</p>
              </div>
              {unreadCount > 0 && (
                <button className={`rounded-lg border px-3 py-2 text-xs ${bgSurface}`} onClick={markAllRead}>
                  Mark all as read
                </button>
              )}
            </div>
            <div className="space-y-3">
              {notifications.map((notification) => (
                <article
                  key={notification.id}
                  data-read={Boolean(notification.readAt)}
                  className={`portal-interactive-card notification-item rounded-xl border p-4 ${notification.readAt ? bgSurface : "border-[#E50914]/40 bg-[#E50914]/5"}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold">{notification.title}</h2>
                      <p className={`mt-1 break-words text-xs ${textMuted}`}>{notification.message}</p>
                      <p className={`mt-2 text-[10px] ${textMuted}`}>{formatDate(notification.createdAt)}</p>
                      {(notification.invoice || notification.receipt) && (
                        <button
                          className="mt-2 text-xs font-semibold text-[#E50914] hover:underline"
                          onClick={() => setActiveTab(notification.invoice ? "invoices" : "payments")}
                        >
                          View {notification.invoice ? `invoice ${notification.invoice.invoiceNumber}` : `receipt ${notification.receipt.receiptNumber}`}
                        </button>
                      )}
                    </div>
                    <button
                      aria-label="Mark notification as read"
                      aria-hidden={Boolean(notification.readAt)}
                      tabIndex={notification.readAt ? -1 : 0}
                      disabled={Boolean(notification.readAt)}
                      className="notification-action rounded-lg border p-2"
                      onClick={() => markRead(notification)}
                    >
                      <Check className="h-4 w-4" />
                    </button>
                  </div>
                </article>
              ))}
              {notifications.length === 0 && (
                <p className={`py-8 text-center text-xs ${textMuted}`}>You have no notifications.</p>
              )}
            </div>
          </section>
        )}

        {activeTab === "profile" && (
          <div className="grid auto-rows-fr gap-5 lg:grid-cols-2">
            <section className={panelClass}>
              <div className="mb-5">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#E50914]">Personal settings</p>
                <h1 className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">Account profile</h1>
              </div>
              <dl className={`mb-5 grid gap-x-5 gap-y-4 rounded-2xl p-4 text-xs sm:grid-cols-2 ${bgSurface}`}>
                {[
                  ["Email", profile?.email || user?.email || "—"],
                  ["Verification", profile?.emailVerifiedAt ? "Verified" : "Not verified"],
                  ["CRM customer", profile?.customer?.name || "—"],
                  ["Phone", profile?.customer?.phone || "—"],
                  ["Reminder time zone", profile?.timeZone || "Asia/Kolkata"]
                ].map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className={`text-[10px] font-semibold uppercase tracking-wide ${textMuted}`}>{label}</dt>
                    <dd className="mt-1 break-words font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
              <form className="space-y-4" onSubmit={saveProfile}>
                <label className="block text-xs font-semibold">
                  Portal display name
                  <input className={`portal-control mt-1.5 ${bgSurface} min-h-11 w-full rounded-xl border px-3 text-sm`} maxLength={120} onChange={(event) => {
                    setProfileName(event.target.value);
                    setProfileNotice("");
                  }} required value={profileName} />
                </label>
                <label className="block text-xs font-semibold">
                  Reminder time zone (IANA)
                  <input
                    className={`portal-control mt-1.5 ${bgSurface} min-h-11 w-full rounded-xl border px-3 text-sm`}
                    list="customer-portal-time-zones"
                    maxLength={100}
                    onChange={(event) => {
                      setProfileTimeZone(event.target.value);
                      setProfileNotice("");
                    }}
                    placeholder="Asia/Kolkata"
                    required
                    value={profileTimeZone}
                  />
                  <datalist id="customer-portal-time-zones">
                    {["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles", "Australia/Sydney", "Pacific/Auckland"].map((timeZone) => (
                      <option key={timeZone} value={timeZone} />
                    ))}
                  </datalist>
                  <span className={`mt-1.5 block text-[11px] font-normal ${textMuted}`}>
                    Scheduled reminders arrive at 9:00 AM in this time zone.
                  </span>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <button className="portal-action min-h-11 rounded-xl bg-[#E50914] px-5 text-xs font-bold text-white disabled:opacity-60" disabled={busy} type="submit">
                    Save profile
                  </button>
                  {profileNotice && <p role="status" className="text-xs text-emerald-600 dark:text-emerald-300">{profileNotice}</p>}
                </div>
              </form>
            </section>
            <section className={`${panelClass} flex flex-col`}>
              <div className="mb-5">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#E50914]">Account security</p>
                <h2 className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">Change password</h2>
                <p className={`mt-1 text-xs ${textMuted}`}>Use a strong password that you do not use elsewhere.</p>
              </div>
              <form className="flex flex-1 flex-col gap-4" onSubmit={changePassword}>
                <label className="block text-xs font-semibold">
                  Current password
                  <input autoComplete="current-password" className={`mt-1.5 ${bgSurface} min-h-11 w-full rounded-xl border px-3 text-sm`} onChange={(event) => setCurrentPassword(event.target.value)} required type="password" value={currentPassword} />
                </label>
                <label className="block text-xs font-semibold">
                  New password
                  <input autoComplete="new-password" className={`mt-1.5 ${bgSurface} min-h-11 w-full rounded-xl border px-3 text-sm`} minLength={12} onChange={(event) => setNewPassword(event.target.value)} required type="password" value={newPassword} />
                </label>
                <label className="block text-xs font-semibold">
                  Confirm new password
                  <input autoComplete="new-password" className={`mt-1.5 ${bgSurface} min-h-11 w-full rounded-xl border px-3 text-sm`} minLength={12} onChange={(event) => setConfirmPassword(event.target.value)} required type="password" value={confirmPassword} />
                </label>
                <button className="portal-action mt-auto min-h-11 self-start rounded-xl bg-[#E50914] px-5 text-xs font-bold text-white disabled:opacity-60" disabled={busy} type="submit">
                  Update password
                </button>
              </form>
            </section>
          </div>
        )}
        </div>

        <p className={`flex items-center gap-2 text-[10px] ${textMuted}`}>
          <FileText className="h-3.5 w-3.5" />
          Portal information is loaded from your authenticated customer account.
        </p>
      </main>
      <CustomerAuronAssistant
        darkMode={darkMode}
        onSessionExpired={onSessionExpired}
      />
    </div>
  );
}
