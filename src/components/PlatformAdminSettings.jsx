import React, { useEffect, useState } from "react";
import {
  Building2,
  CheckCircle2,
  Clock3,
  Globe2,
  LockKeyhole,
  Mail,
  Palette,
  RefreshCw,
  Save,
  ShieldCheck,
} from "lucide-react";
import {
  getPlatformEmailConfiguration,
  getPlatformSecurityConfiguration,
  getPlatformSettings,
  getPlatformSubscriptionConfiguration,
  updatePlatformApplicationPreferences,
  updatePlatformInformation,
} from "../services/platform-admin-settings";
import { beginThemeTransition } from "../services/theme-transition";

const TABS = [
  { id: "information", label: "Platform Information" },
  { id: "branding", label: "Branding & Appearance" },
  { id: "application", label: "Application Settings" },
  { id: "security", label: "Security Settings" },
  { id: "email", label: "Email Configuration" },
  { id: "subscriptions", label: "Subscription Configuration" },
  { id: "preferences", label: "Platform Preferences" },
];

const classes = (...values) => values.filter(Boolean).join(" ");
const surface = (darkMode) => darkMode
  ? "border-white/10 bg-[#102139]"
  : "border-slate-200 bg-white shadow-sm";
const muted = (darkMode) => darkMode ? "text-slate-400" : "text-slate-500";
const inputClass = (darkMode) => classes(
  "min-h-10 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:border-red-500",
  darkMode
    ? "border-white/10 bg-[#0B1729] text-slate-100 placeholder:text-slate-500"
    : "border-slate-300 bg-white text-slate-900 placeholder:text-slate-400",
);

function Card({ title, icon: Icon, darkMode, children, description }) {
  return (
    <section className={`rounded-2xl border p-4 sm:p-5 ${surface(darkMode)}`}>
      <div className="flex items-start gap-3">
        {Icon && <span className="rounded-xl bg-red-500/10 p-2 text-red-400"><Icon size={18} aria-hidden="true" /></span>}
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-black">{title}</h3>
          {description && <p className={`mt-1 text-sm ${muted(darkMode)}`}>{description}</p>}
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Field({ label, value, onChange, darkMode, type = "text", required = false, maxLength, placeholder }) {
  return (
    <label className="block">
      <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>{label}</span>
      <input
        className={inputClass(darkMode)}
        type={type}
        value={value ?? ""}
        onChange={onChange}
        required={required}
        maxLength={maxLength}
        placeholder={placeholder}
      />
    </label>
  );
}

function ReadOnlyValue({ label, value, darkMode, note }) {
  return (
    <div className={`min-w-0 rounded-xl border p-3 ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
      <p className={`text-xs ${muted(darkMode)}`}>{label}</p>
      <p className="mt-1 break-words text-sm font-semibold">{value ?? "Not configured"}</p>
      {note && <p className={`mt-1 text-xs ${muted(darkMode)}`}>{note}</p>}
    </div>
  );
}

function SaveActions({ dirty, saving, onCancel, darkMode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="submit"
        disabled={!dirty || saving}
        className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Save size={15} aria-hidden="true" /> {saving ? "Saving…" : "Save changes"}
      </button>
      <button
        type="button"
        disabled={!dirty || saving}
        onClick={onCancel}
        className={`min-h-10 rounded-xl border px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${darkMode ? "border-white/10" : "border-slate-300"}`}
      >
        Cancel
      </button>
    </div>
  );
}

function LoadingPanel({ darkMode, label }) {
  return (
    <div className={`space-y-3 rounded-2xl border p-5 ${surface(darkMode)}`} role="status" aria-label={label}>
      {[1, 2, 3].map((item) => <div key={item} className="h-12 animate-pulse rounded-lg bg-slate-500/10" />)}
    </div>
  );
}

function ErrorPanel({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm" role="alert">
      <span>{error}</span>
      {onRetry && <button type="button" className="ml-3 font-bold text-red-400" onClick={onRetry}>Retry</button>}
    </div>
  );
}

const fieldValue = (value) => value ?? "";
const sameFields = (left, right, fields) =>
  fields.every((field) => (left?.[field] ?? "") === (right?.[field] ?? ""));
const formatCurrency = (amount, currency) => {
  if (amount == null || !currency) return "Custom pricing";
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(amount));
  } catch {
    return `${currency} ${amount}`;
  }
};
const INFO_FIELDS = [
  "companyName",
  "productName",
  "companyAddress",
  "officialContactEmail",
  "officialContactPhone",
  "website",
  "tagline",
  "footerText",
  "primaryColor",
  "secondaryColor",
  "platformTheme",
];
const PREFERENCE_FIELDS = ["defaultTimezone", "dateFormat", "numberFormat"];

export default function PlatformAdminSettings({ darkMode = true, onThemeChange }) {
  const [activeTab, setActiveTab] = useState("information");
  const [settings, setSettings] = useState(null);
  const [security, setSecurity] = useState(null);
  const [email, setEmail] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [errors, setErrors] = useState({});
  const [infoDraft, setInfoDraft] = useState(null);
  const [preferenceDraft, setPreferenceDraft] = useState(null);
  const [savingSection, setSavingSection] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      getPlatformSettings(),
      getPlatformSecurityConfiguration(),
      getPlatformEmailConfiguration(),
      getPlatformSubscriptionConfiguration(),
    ]).then(([settingsResponse, securityResponse, emailResponse, subscriptionResponse]) => {
      if (!active) return;
      if (settingsResponse.success && settingsResponse.settings) {
        setSettings(settingsResponse);
        setInfoDraft({
          ...settingsResponse.settings.platformInformation,
          ...settingsResponse.settings.branding,
        });
        setPreferenceDraft(settingsResponse.settings.applicationPreferences);
        onThemeChange?.(settingsResponse.settings.branding.platformTheme === "dark");
      } else {
        setSettings(null);
        setInfoDraft(null);
        setPreferenceDraft(null);
        setErrors((current) => ({ ...current, settings: "The settings API returned an invalid response." }));
      }
      if (securityResponse.success) setSecurity(securityResponse.security);
      else {
        setSecurity(null);
        setErrors((current) => ({ ...current, security: "The security status API returned an invalid response." }));
      }
      if (emailResponse.success) setEmail(emailResponse.email);
      else {
        setEmail(null);
        setErrors((current) => ({ ...current, email: "The email status API returned an invalid response." }));
      }
      if (subscriptionResponse.success) setSubscription(subscriptionResponse.subscription);
      else {
        setSubscription(null);
        setErrors((current) => ({ ...current, subscription: "The subscription API returned an invalid response." }));
      }
    }).catch((error) => {
      if (!active) return;
      setSettings(null);
      setSecurity(null);
      setEmail(null);
      setSubscription(null);
      setInfoDraft(null);
      setPreferenceDraft(null);
      setErrors({
        settings: error.message || "Unable to load platform settings.",
        security: error.message || "Unable to load security configuration.",
        email: error.message || "Unable to load email configuration.",
        subscription: error.message || "Unable to load subscription configuration.",
      });
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [refreshKey, onThemeChange]);

  const refresh = () => {
    setLoading(true);
    setErrors({});
    setSuccessMessage("");
    setRefreshKey((current) => current + 1);
  };

  const updateInfo = (field) => (event) => {
    const value = event.target.type === "color" ? event.target.value : event.target.value;
    setInfoDraft((current) => ({ ...current, [field]: value }));
  };
  const updatePreference = (field) => (event) =>
    setPreferenceDraft((current) => ({ ...current, [field]: event.target.value }));

  const saveSection = async (section) => {
    const isInformation = section === "information" || section === "branding";
    const fields = isInformation
      ? section === "information"
        ? INFO_FIELDS.slice(0, 8)
        : ["primaryColor", "secondaryColor", "platformTheme", "tagline", "footerText"]
      : PREFERENCE_FIELDS;
    const source = isInformation ? infoDraft : preferenceDraft;
    const patch = Object.fromEntries(fields.map((field) => [field, source[field] ?? ""]));
    setSavingSection(section);
    setSuccessMessage("");
    setErrors((current) => ({ ...current, [section]: "" }));
    try {
      const response = isInformation
        ? await updatePlatformInformation(patch)
        : await updatePlatformApplicationPreferences(patch);
      if (!response.success || !response.settings) {
        throw new Error("The settings API returned an invalid update response.");
      }
      setSettings((current) => ({ ...current, settings: response.settings }));
      setInfoDraft({
        ...response.settings.platformInformation,
        ...response.settings.branding,
      });
      setPreferenceDraft(response.settings.applicationPreferences);
      const nextDarkMode = response.settings.branding.platformTheme === "dark";
      if (darkMode !== nextDarkMode) beginThemeTransition();
      onThemeChange?.(nextDarkMode);
      setSuccessMessage(response.message || "Platform settings updated.");
    } catch (error) {
      setErrors((current) => ({ ...current, [section]: error.message || "Unable to save platform settings." }));
    } finally {
      setSavingSection("");
    }
  };

  const cancelSection = (section) => {
    if (!settings?.settings) return;
    if (section === "information" || section === "branding") {
      setInfoDraft({
        ...settings.settings.platformInformation,
        ...settings.settings.branding,
      });
      onThemeChange?.(settings.settings.branding.platformTheme === "dark");
    } else {
      setPreferenceDraft(settings.settings.applicationPreferences);
    }
    setErrors((current) => ({ ...current, [section]: "" }));
  };

  const info = settings?.settings?.platformInformation;
  const branding = settings?.settings?.branding;
  const preferences = settings?.settings?.applicationPreferences;
  const informationDirty = infoDraft && !sameFields(infoDraft, {
    ...info,
    ...branding,
  }, INFO_FIELDS);
  const brandingDirty = infoDraft && !sameFields(infoDraft, {
    ...info,
    ...branding,
  }, ["primaryColor", "secondaryColor", "platformTheme", "tagline", "footerText"]);
  const preferencesDirty = preferenceDraft && !sameFields(preferenceDraft, preferences, PREFERENCE_FIELDS);

  return (
    <div className={classes("space-y-6", darkMode ? "text-slate-100" : "text-slate-900")}>
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-red-400">Global configuration</p>
          <h2 className="mt-2 text-2xl font-black tracking-tight sm:text-3xl">Platform Settings</h2>
          <p className={`mt-2 max-w-3xl text-sm ${muted(darkMode)}`}>
            Manage Alpha Auron platform information and administrator-facing preferences. Organisation settings and customer/business portal configuration remain separate.
          </p>
        </div>
        <button
          type="button"
          className={`inline-flex min-h-10 items-center gap-2 self-start rounded-xl border px-3 text-sm font-semibold sm:self-auto ${darkMode ? "border-white/10" : "border-slate-300"}`}
          onClick={refresh}
          aria-label="Refresh platform settings"
        >
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </button>
      </header>

      {successMessage && (
        <div data-feedback-type="success" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm" role="status">
          <CheckCircle2 className="mr-2 inline text-emerald-400" size={16} aria-hidden="true" />
          {successMessage}
        </div>
      )}

      <div className={`overflow-x-auto rounded-2xl border p-1 ${surface(darkMode)}`} role="tablist" aria-label="Platform settings sections">
        <div className="flex min-w-max gap-1">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`platform-settings-tab-${tab.id}`}
              aria-selected={activeTab === tab.id}
              className={`min-h-10 rounded-xl px-3 text-sm font-semibold ${activeTab === tab.id ? "bg-[#E50914] text-white" : muted(darkMode)}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "information" && (
        loading ? <LoadingPanel darkMode={darkMode} label="Loading platform information" /> : (
          <div className="space-y-4">
            <ErrorPanel error={errors.settings} onRetry={refresh} darkMode={darkMode} />
            {infoDraft && (
              <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); saveSection("information"); }}>
                <Card title="Official platform information" icon={Building2} darkMode={darkMode} description="These fields belong to Alpha Auron, not to an individual organisation.">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Company name" value={infoDraft.companyName} onChange={updateInfo("companyName")} darkMode={darkMode} required maxLength={160} />
                    <Field label="Product name" value={infoDraft.productName} onChange={updateInfo("productName")} darkMode={darkMode} required maxLength={100} />
                    <Field label="Official contact email" value={infoDraft.officialContactEmail} onChange={updateInfo("officialContactEmail")} darkMode={darkMode} type="email" maxLength={254} placeholder="Not configured" />
                    <Field label="Official contact phone" value={infoDraft.officialContactPhone} onChange={updateInfo("officialContactPhone")} darkMode={darkMode} type="tel" maxLength={32} placeholder="Not configured" />
                    <Field label="Website" value={infoDraft.website} onChange={updateInfo("website")} darkMode={darkMode} type="url" maxLength={2048} placeholder="Not configured" />
                    <Field label="Tagline" value={infoDraft.tagline} onChange={updateInfo("tagline")} darkMode={darkMode} maxLength={240} />
                    <label className="block sm:col-span-2">
                      <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Company address</span>
                      <textarea
                        className={`${inputClass(darkMode)} min-h-24`}
                        value={fieldValue(infoDraft.companyAddress)}
                        onChange={updateInfo("companyAddress")}
                        maxLength={500}
                        placeholder="Not configured"
                      />
                    </label>
                  </div>
                  <div className="mt-4"><SaveActions dirty={Boolean(informationDirty)} saving={savingSection === "information"} onCancel={() => cancelSection("information")} darkMode={darkMode} /></div>
                  <ErrorPanel error={errors.information} darkMode={darkMode} />
                </Card>
              </form>
            )}
          </div>
        )
      )}

      {activeTab === "branding" && (
        loading ? <LoadingPanel darkMode={darkMode} label="Loading platform branding" /> : (
          <div className="space-y-4">
            <ErrorPanel error={errors.settings} onRetry={refresh} darkMode={darkMode} />
            {infoDraft && (
              <>
                <Card title="AURON COLLECT corporate branding" icon={Palette} darkMode={darkMode} description="Platform-level appearance settings do not read or write organisation branding.">
                  <div className="flex flex-wrap items-center gap-4 rounded-xl border border-white/10 bg-[#0B1729] p-4">
                    <img src={info?.logoUrl || "/auron-logo.png"} alt="Alpha Auron logo" className="h-14 w-14 object-contain" />
                    <div>
                      <p className="font-black">{info?.productName || "AURON COLLECT"}</p>
                      <p className={`mt-1 text-sm ${muted(darkMode)}`}>by {info?.companyName || "Alpha Auron Private Limited"}</p>
                      <p className={`mt-1 text-xs ${muted(darkMode)}`}>{info?.tagline || "No tagline configured"}</p>
                    </div>
                  </div>
                  <p className={`mt-3 text-xs ${muted(darkMode)}`}>
                    The official logo is served from the existing static asset. Platform logo upload is unavailable; the existing upload workflow is organisation-scoped.
                  </p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Primary colour</span>
                      <div className="flex gap-2">
                        <input aria-label="Primary brand colour" type="color" value={infoDraft.primaryColor} onChange={updateInfo("primaryColor")} className="h-10 w-14 rounded-lg border border-white/10 bg-transparent" />
                        <input aria-label="Primary brand colour hex" type="text" value={infoDraft.primaryColor} onChange={updateInfo("primaryColor")} className={inputClass(darkMode)} maxLength={7} />
                      </div>
                    </label>
                    <label className="block">
                      <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Secondary colour</span>
                      <div className="flex gap-2">
                        <input aria-label="Secondary brand colour" type="color" value={infoDraft.secondaryColor} onChange={updateInfo("secondaryColor")} className="h-10 w-14 rounded-lg border border-white/10 bg-transparent" />
                        <input aria-label="Secondary brand colour hex" type="text" value={infoDraft.secondaryColor} onChange={updateInfo("secondaryColor")} className={inputClass(darkMode)} maxLength={7} />
                      </div>
                    </label>
                    <label>
                      <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Platform theme</span>
                      <select aria-label="Platform theme preference" value={infoDraft.platformTheme} onChange={updateInfo("platformTheme")} className={inputClass(darkMode)}>
                        <option value="dark">Navy · dark</option>
                        <option value="light">Light</option>
                      </select>
                    </label>
                    <Field label="Platform footer" value={infoDraft.footerText} onChange={updateInfo("footerText")} darkMode={darkMode} maxLength={240} />
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!infoDraft.primaryColor || !infoDraft.secondaryColor}
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white disabled:opacity-50"
                      onClick={() => saveSection("branding")}
                    >
                      <Save size={15} aria-hidden="true" /> {savingSection === "branding" ? "Saving…" : "Save branding"}
                    </button>
                    <button type="button" disabled={!brandingDirty || savingSection === "branding"} onClick={() => cancelSection("branding")} className={`min-h-10 rounded-xl border px-4 text-sm font-semibold disabled:opacity-50 ${darkMode ? "border-white/10" : "border-slate-300"}`}>Cancel</button>
                  </div>
                  <ErrorPanel error={errors.branding} darkMode={darkMode} />
                </Card>
              </>
            )}
          </div>
        )
      )}

      {activeTab === "application" && (
        loading ? <LoadingPanel darkMode={darkMode} label="Loading application settings" /> : (
          <div className="space-y-4">
            <ErrorPanel error={errors.settings} onRetry={refresh} darkMode={darkMode} />
            {preferenceDraft && (
              <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); saveSection("application"); }}>
                <Card title="Platform display defaults" icon={Globe2} darkMode={darkMode} description="These preferences apply to Platform Admin displays only; they do not alter organisation data or financial records.">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Default timezone" value={preferenceDraft.defaultTimezone} onChange={updatePreference("defaultTimezone")} darkMode={darkMode} required maxLength={80} placeholder="IANA timezone, e.g. Asia/Kolkata" />
                    <label>
                      <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Date format</span>
                      <select aria-label="Platform date format" className={inputClass(darkMode)} value={preferenceDraft.dateFormat || ""} onChange={updatePreference("dateFormat")}>
                        <option value="">Use browser locale</option>
                        <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                        <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                        <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                      </select>
                    </label>
                    <label>
                      <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>Number format</span>
                      <select aria-label="Platform number format" className={inputClass(darkMode)} value={preferenceDraft.numberFormat || ""} onChange={updatePreference("numberFormat")}>
                        <option value="">Use browser locale</option>
                        <option value="en-IN">English · India</option>
                        <option value="en-US">English · United States</option>
                      </select>
                    </label>
                  </div>
                  <p className={`mt-3 text-xs ${muted(darkMode)}`}>Maintenance mode and system-wide feature flags are not configured in the application and are not exposed as editable controls.</p>
                  <div className="mt-4"><SaveActions dirty={Boolean(preferencesDirty)} saving={savingSection === "application"} onCancel={() => cancelSection("application")} darkMode={darkMode} /></div>
                  <ErrorPanel error={errors.application} darkMode={darkMode} />
                </Card>
              </form>
            )}
          </div>
        )
      )}

      {activeTab === "security" && (
        loading ? <LoadingPanel darkMode={darkMode} label="Loading security configuration" /> : (
          <div className="space-y-4">
            <ErrorPanel error={errors.security} onRetry={refresh} darkMode={darkMode} />
            {security && (
              <>
                <Card title="Platform Admin security controls" icon={ShieldCheck} darkMode={darkMode} description="Read-only view of enforced backend authentication controls. No policy changes are offered here.">
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    <ReadOnlyValue label="Mandatory MFA" value={security.mfa.mandatory ? "Enforced" : "Not enforced"} darkMode={darkMode} note="Authenticated sessions require an active MFA-enabled account and verified MFA session." />
                    <ReadOnlyValue label="Absolute session lifetime" value={`${security.session.absoluteLifetimeMinutes} minutes`} darkMode={darkMode} />
                    <ReadOnlyValue label="MFA enrollment session" value={`${security.session.mfaEnrollmentLifetimeMinutes} minutes`} darkMode={darkMode} />
                    <ReadOnlyValue label="Account lockout" value={`${security.loginSecurity.failedAttemptsBeforeLockout} failures · ${security.loginSecurity.lockoutMinutes} minutes`} darkMode={darkMode} />
                    <ReadOnlyValue label="Authentication rate limit" value={`${security.loginSecurity.authenticationRateLimit.requests} requests / ${security.loginSecurity.authenticationRateLimit.windowMinutes} minutes`} darkMode={darkMode} />
                    <ReadOnlyValue label="MFA rate limit" value={`${security.loginSecurity.mfaRateLimit.requests} requests / ${security.loginSecurity.mfaRateLimit.windowMinutes} minutes`} darkMode={darkMode} />
                    <ReadOnlyValue label="Password hashing" value={`${security.passwordSecurity.hashAlgorithm} · work factor ${security.passwordSecurity.hashWorkFactor}`} darkMode={darkMode} />
                    <ReadOnlyValue label="Bootstrap password policy" value={`${security.passwordSecurity.bootstrapPolicy.minimumCharacters}+ chars; 3 of 4 character classes`} darkMode={darkMode} note="UTF-8 byte limit: 72. This is the documented bootstrap policy, not an editable global policy." />
                    <ReadOnlyValue label="Active administrators with MFA" value={`${security.accountSecurity.activeAdministratorsWithMfa} / ${security.accountSecurity.activeAdministrators}`} darkMode={darkMode} />
                  </div>
                </Card>
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
                  MFA enforcement cannot be disabled from Platform Settings. Security policy changes require a separate reviewed workflow.
                </div>
              </>
            )}
          </div>
        )
      )}

      {activeTab === "email" && (
        loading ? <LoadingPanel darkMode={darkMode} label="Loading email configuration" /> : (
          <div className="space-y-4">
            <ErrorPanel error={errors.email} onRetry={refresh} darkMode={darkMode} />
            {email && (
              <Card title="Email delivery configuration" icon={Mail} darkMode={darkMode} description="Configuration status only. Secret values are never returned or editable in this interface.">
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  <ReadOnlyValue label="Provider" value={email.provider} darkMode={darkMode} />
                  <ReadOnlyValue label="SMTP host" value={email.host} darkMode={darkMode} />
                  <ReadOnlyValue label="SMTP port" value={email.port} darkMode={darkMode} />
                  <ReadOnlyValue label="Sender display name" value={email.senderDisplayName} darkMode={darkMode} />
                  <ReadOnlyValue label="Sender email" value={email.senderEmail} darkMode={darkMode} />
                  <ReadOnlyValue label="Configuration validation" value={email.configurationStatus} darkMode={darkMode} />
                  <ReadOnlyValue label="Production email availability" value={email.productionEmailAvailable ? "Available when purpose and recipient checks pass" : "Not available in current runtime"} darkMode={darkMode} />
                  <ReadOnlyValue label="Transport security" value={email.transportSecurity} darkMode={darkMode} />
                  <ReadOnlyValue label="Customer notification channel" value={email.channel} darkMode={darkMode} note="No SMS or WhatsApp channels are configured here." />
                </div>
                {email.missingConfigurationVariables?.length > 0 && (
                  <p className={`mt-3 text-xs ${muted(darkMode)}`}>
                    Missing configuration variable names: {email.missingConfigurationVariables.join(", ")}.
                  </p>
                )}
                <p className={`mt-3 text-xs ${muted(darkMode)}`}>
                  SMTP credentials, passwords, API keys, and all environment-variable values are withheld. Email configuration updates require an external secret-management workflow.
                </p>
              </Card>
            )}
          </div>
        )
      )}

      {activeTab === "subscriptions" && (
        loading ? <LoadingPanel darkMode={darkMode} label="Loading subscription configuration" /> : (
          <div className="space-y-4">
            <ErrorPanel error={errors.subscription} onRetry={refresh} darkMode={darkMode} />
            {subscription && (
              <>
                <Card title="Subscription configuration summary" icon={Clock3} darkMode={darkMode} description="Informational only. Plan prices and customer billing arrangements are managed by existing subscription workflows.">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <thead className={darkMode ? "text-slate-400" : "text-slate-500"}>
                        <tr>{["Plan", "Monthly price", "Currency", "Status"].map((heading) => <th key={heading} scope="col" className="border-b border-white/10 px-3 py-2 text-xs font-bold uppercase">{heading}</th>)}</tr>
                      </thead>
                      <tbody className={darkMode ? "divide-y divide-white/5" : "divide-y divide-slate-100"}>
                        {subscription.plans.map((plan) => (
                          <tr key={plan.code}>
                            <td className="px-3 py-3">
                              <p className="font-semibold">{plan.name}</p>
                              <p className={`mt-1 font-mono text-xs ${muted(darkMode)}`}>{plan.code}</p>
                            </td>
                            <td className="px-3 py-3">{formatCurrency(plan.monthlyPrice, plan.currency)}</td>
                            <td className="px-3 py-3">{plan.currency || "Not recorded"}</td>
                            <td className="px-3 py-3">{plan.active ? "Active" : plan.pricingStatus === "NOT_PERSISTED" ? "Not present in database" : plan.pricingStatus || "Inactive"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
                <div className="grid gap-4 lg:grid-cols-2">
                  <Card title="Billing and renewal" icon={Clock3} darkMode={darkMode}>
                    <ReadOnlyValue label="Supported billing currencies" value={subscription.supportedBillingCurrencies.join(", ") || "Not recorded"} darkMode={darkMode} />
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <ReadOnlyValue label="Billing cycles" value={subscription.supportedBillingCycles.join(", ")} darkMode={darkMode} />
                      <ReadOnlyValue label="Automatic renewal" value={subscription.renewal.enabled ? `Supported · up to ${subscription.renewal.maxAttempts} attempts` : "Not supported"} darkMode={darkMode} note={`Retry delay: ${subscription.renewal.retryDelayDays} days`} />
                    </div>
                  </Card>
                  <Card title="Trial configuration" icon={Clock3} darkMode={darkMode}>
                    <ReadOnlyValue label="Central trial policy" value={subscription.trialConfiguration.centralTrialPolicyConfigured ? "Configured" : "Not configured"} darkMode={darkMode} note={subscription.trialConfiguration.perSubscriptionTrialDatesSupported ? "Trial end dates are recorded per subscription; no global trial defaults are configured." : "No trial support recorded."} />
                  </Card>
                </div>
                <p className={`text-xs ${muted(darkMode)}`}>
                  Plan management remains in Subscription Plans. No prices, payment records, or renewal settings can be changed here.
                </p>
              </>
            )}
          </div>
        )
      )}

      {activeTab === "preferences" && (
        loading ? <LoadingPanel darkMode={darkMode} label="Loading platform preferences" /> : (
          <div className="space-y-4">
            <Card title="Global defaults" icon={Globe2} darkMode={darkMode} description="These settings are platform-wide and are distinct from an administrator’s temporary dashboard theme selection.">
              <div className="grid gap-3 sm:grid-cols-2">
                <ReadOnlyValue label="Default currency" value={preferences?.defaultCurrency} darkMode={darkMode} note="Official AURON COLLECT plans are configured in INR. This does not change existing subscriptions." />
                <ReadOnlyValue label="Default language" value={preferences?.defaultLanguage} darkMode={darkMode} note="The current interface has no language selector." />
                <ReadOnlyValue label="Default timezone" value={preferences?.defaultTimezone} darkMode={darkMode} />
                <ReadOnlyValue label="Date format" value={preferences?.dateFormat || "Browser locale"} darkMode={darkMode} />
                <ReadOnlyValue label="Number format" value={preferences?.numberFormat || "Browser locale"} darkMode={darkMode} />
                <ReadOnlyValue label="Dashboard theme" value={branding?.platformTheme === "light" ? "Light" : "Navy · dark"} darkMode={darkMode} note="This saved platform theme is separate from any temporary per-session display state." />
              </div>
              <p className={`mt-4 text-xs ${muted(darkMode)}`}>
                Preferences are managed in the Platform Information, Branding, and Application Settings sections. Organisation-specific preferences remain unchanged.
              </p>
            </Card>
            <div className={`rounded-xl border p-4 ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
              <LockKeyhole className="mr-2 inline text-red-400" size={16} aria-hidden="true" />
              <span className="text-sm">No administrator or organisation preferences are stored in browser localStorage by this module.</span>
            </div>
          </div>
        )
      )}
    </div>
  );
}
