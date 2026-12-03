import React, { useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Clock3,
  KeyRound,
  LockKeyhole,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  UserRound,
} from "lucide-react";
import {
  cancelPlatformAdminMfaReenrollment,
  changePlatformAdminPassword,
  getPlatformAdminProfile,
  getPlatformAdminSecurityActivity,
  getPlatformAdminSecurityOverview,
  getPlatformAdminSessions,
  regeneratePlatformAdminProfileRecoveryCodes,
  revokeOtherPlatformAdminSessions,
  startPlatformAdminMfaReenrollment,
  updatePlatformAdminProfile,
  verifyPlatformAdminMfaReenrollment,
} from "../services/platform-admin-profile";

const TABS = [
  { id: "profile", label: "Admin Profile", icon: UserRound },
  { id: "password", label: "Password & Authentication", icon: LockKeyhole },
  { id: "mfa", label: "Multi-Factor Authentication", icon: Smartphone },
  { id: "recovery", label: "Recovery Codes", icon: KeyRound },
  { id: "sessions", label: "Session Security", icon: ShieldCheck },
  { id: "activity", label: "Security Activity", icon: Activity },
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
const buttonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#E50914] px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50";

const formatDate = (value) => {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

const isPasswordValid = (value) => {
  if (typeof value !== "string" || Array.from(value).length < 12) return false;
  if (new TextEncoder().encode(value).length > 72) return false;
  return [
    /[a-z]/.test(value),
    /[A-Z]/.test(value),
    /\d/.test(value),
    /[^a-zA-Z0-9]/.test(value),
  ].filter(Boolean).length >= 3;
};

function Card({ title, icon: Icon, darkMode, description, children }) {
  return (
    <section className={`rounded-2xl border p-4 sm:p-5 ${surface(darkMode)}`}>
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-red-500/10 p-2 text-red-400">
          <Icon size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-black">{title}</h3>
          {description && <p className={`mt-1 text-sm ${muted(darkMode)}`}>{description}</p>}
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Status({ children, positive = true }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${positive ? "bg-emerald-500/10 text-emerald-400" : "bg-amber-500/10 text-amber-400"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${positive ? "bg-emerald-400" : "bg-amber-400"}`} />
      {children}
    </span>
  );
}

function Field({ label, value, onChange, darkMode, type = "text", maxLength, autoComplete }) {
  return (
    <label className="block">
      <span className={`mb-1.5 block text-xs font-semibold ${muted(darkMode)}`}>{label}</span>
      <input
        className={inputClass(darkMode)}
        type={type}
        value={value}
        onChange={onChange}
        maxLength={maxLength}
        autoComplete={autoComplete}
      />
    </label>
  );
}

function ReadOnlyValue({ label, value, darkMode }) {
  return (
    <div className={`min-w-0 rounded-xl border p-3 ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
      <p className={`text-xs ${muted(darkMode)}`}>{label}</p>
      <p className="mt-1 break-words text-sm font-semibold">{value || "Not available"}</p>
    </div>
  );
}

function Notice({ message, type = "success" }) {
  if (!message) return null;
  const color = type === "error"
    ? "border-red-500/30 bg-red-500/10 text-red-300"
    : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
  return <p className={`rounded-xl border px-4 py-3 text-sm ${color}`} role={type === "error" ? "alert" : "status"}>{message}</p>;
}

export default function PlatformAdminProfile({ darkMode = true, onLogout }) {
  const [activeTab, setActiveTab] = useState("profile");
  const [profile, setProfile] = useState(null);
  const [security, setSecurity] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [activity, setActivity] = useState([]);
  const [activityStatus, setActivityStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [profileDraft, setProfileDraft] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [passwords, setPasswords] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [reenrollment, setReenrollment] = useState(null);
  const [mfaStart, setMfaStart] = useState({ currentPassword: "", totpCode: "" });
  const [newTotpCode, setNewTotpCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [recoveryAcknowledged, setRecoveryAcknowledged] = useState(false);
  const [recoveryDialogOpen, setRecoveryDialogOpen] = useState(false);
  const [recoveryTotpCode, setRecoveryTotpCode] = useState("");
  const [sessionDialogOpen, setSessionDialogOpen] = useState(false);
  const [sessionTotpCode, setSessionTotpCode] = useState("");
  const [securityBusy, setSecurityBusy] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      getPlatformAdminProfile(),
      getPlatformAdminSecurityOverview(),
      getPlatformAdminSessions(),
      getPlatformAdminSecurityActivity(),
    ]).then(([profileResult, securityResult, sessionsResult, activityResult]) => {
      if (!active) return;
      const failures = [];
      if (profileResult.status === "fulfilled" && profileResult.value.success) {
        setProfile(profileResult.value.profile);
        setProfileDraft(profileResult.value.profile.displayName || "");
      } else {
        setProfile(null);
        failures.push(profileResult.status === "rejected"
          ? profileResult.reason.message
          : "The profile response was invalid.");
      }
      if (securityResult.status === "fulfilled" && securityResult.value.success) {
        setSecurity(securityResult.value.security);
      } else {
        setSecurity(null);
        failures.push(securityResult.status === "rejected"
          ? securityResult.reason.message
          : "The security response was invalid.");
      }
      if (sessionsResult.status === "fulfilled" && sessionsResult.value.success) {
        setSessions(sessionsResult.value.sessions);
      } else {
        setSessions([]);
        failures.push(sessionsResult.status === "rejected"
          ? sessionsResult.reason.message
          : "The session response was invalid.");
      }
      if (activityResult.status === "fulfilled" && activityResult.value.success) {
        setActivity(activityResult.value.activity);
        setActivityStatus(activityResult.value);
      } else {
        setActivity([]);
        setActivityStatus(null);
        failures.push(activityResult.status === "rejected"
          ? activityResult.reason.message
          : "The activity response was invalid.");
      }
      setLoadError(failures.join(" "));
      setLoading(false);
    }).catch((requestError) => {
      if (!active) return;
      setLoadError(requestError.message || "Unable to load Platform Admin security.");
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const refresh = () => {
    setError("");
    setSuccess("");
    setLoadError("");
    setLoading(true);
    setRefreshKey((value) => value + 1);
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    setProfileSaving(true);
    try {
      const response = await updatePlatformAdminProfile({
        displayName: profileDraft.trim() || null,
      });
      setProfile(response.profile);
      setProfileDraft(response.profile.displayName || "");
      setSuccess(response.message || "Profile updated.");
    } catch (requestError) {
      setError(requestError.message || "Unable to update your profile.");
    } finally {
      setProfileSaving(false);
    }
  };

  const changePassword = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (!isPasswordValid(passwords.newPassword)) {
      setError("Use at least 12 characters, at most 72 UTF-8 bytes, and 3 of 4 character types.");
      return;
    }
    if (passwords.newPassword !== passwords.confirmPassword) {
      setError("The new password and confirmation do not match.");
      return;
    }
    setPasswordSaving(true);
    try {
      const response = await changePlatformAdminPassword(passwords);
      setPasswords({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setPasswordChanged(true);
      setSuccess(response.message || "Password changed. Sign in again.");
    } catch (requestError) {
      setError(requestError.message || "Unable to change your password.");
    } finally {
      setPasswordSaving(false);
    }
  };

  const beginMfaReenrollment = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    setMfaBusy(true);
    try {
      const response = await startPlatformAdminMfaReenrollment(mfaStart);
      setReenrollment({
        qrCodeDataUrl: response.qrCodeDataUrl,
        manualEntryKey: response.manualEntryKey,
      });
      setMfaStart({ currentPassword: "", totpCode: "" });
      setSuccess("Scan this new key and verify it before your current authenticator is replaced.");
    } catch (requestError) {
      setError(requestError.message || "Unable to start MFA re-enrollment.");
    } finally {
      setMfaBusy(false);
    }
  };

  const verifyMfaReenrollment = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    setMfaBusy(true);
    try {
      const response = await verifyPlatformAdminMfaReenrollment(newTotpCode);
      setRecoveryCodes(response.recoveryCodes || []);
      setRecoveryAcknowledged(false);
      setReenrollment(null);
      setNewTotpCode("");
      setActiveTab("recovery");
      refresh();
      setSuccess(response.message || "Authenticator updated. Save your new recovery codes.");
    } catch (requestError) {
      setError(requestError.message || "The new authenticator code could not be verified.");
    } finally {
      setMfaBusy(false);
    }
  };

  const cancelMfa = async () => {
    setMfaBusy(true);
    setError("");
    try {
      await cancelPlatformAdminMfaReenrollment();
      setReenrollment(null);
      setNewTotpCode("");
      setSuccess("MFA re-enrollment cancelled. Your existing authenticator remains active.");
    } catch (requestError) {
      setError(requestError.message || "Unable to cancel MFA re-enrollment.");
    } finally {
      setMfaBusy(false);
    }
  };

  const regenerateCodes = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    setSecurityBusy(true);
    try {
      const response = await regeneratePlatformAdminProfileRecoveryCodes(recoveryTotpCode);
      setRecoveryCodes(response.recoveryCodes || []);
      setRecoveryAcknowledged(false);
      setRecoveryTotpCode("");
      setRecoveryDialogOpen(false);
      refresh();
      setSuccess("Recovery codes regenerated. Save these codes; they will not be shown again.");
    } catch (requestError) {
      setError(requestError.message || "Unable to regenerate recovery codes.");
    } finally {
      setSecurityBusy(false);
    }
  };

  const revokeOtherSessions = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    setSecurityBusy(true);
    try {
      const response = await revokeOtherPlatformAdminSessions(sessionTotpCode);
      setSessionTotpCode("");
      setSessionDialogOpen(false);
      refresh();
      setSuccess(response.message || "Other sessions were revoked.");
    } catch (requestError) {
      setError(requestError.message || "Unable to revoke other sessions.");
    } finally {
      setSecurityBusy(false);
    }
  };

  if (loading) {
    return (
      <section className={`space-y-4 rounded-2xl border p-5 ${surface(darkMode)}`} role="status" aria-label="Loading profile and security">
        {[1, 2, 3].map((item) => <div key={item} className="h-14 animate-pulse rounded-xl bg-slate-500/10" />)}
      </section>
    );
  }

  if (!profile && loadError) {
    return (
      <section className={`rounded-2xl border p-5 ${surface(darkMode)}`}>
        <Notice message={loadError} type="error" />
        <button type="button" className={`${buttonClass} mt-4`} onClick={refresh}>
          <RefreshCw size={15} aria-hidden="true" /> Retry
        </button>
      </section>
    );
  }

  const tabPanelClass = "mt-5 space-y-4";
  const dirty = profileDraft !== (profile?.displayName || "");

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black">Admin Profile &amp; Security</h2>
          <p className={`mt-1 text-sm ${muted(darkMode)}`}>
            Manage your Platform Admin identity, credentials and active sessions.
          </p>
        </div>
        <button type="button" onClick={refresh} className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${darkMode ? "border-white/10" : "border-slate-300"}`}>
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </button>
      </header>

      {loadError && <Notice message={loadError} type="error" />}
      <Notice message={error} type="error" />
      <Notice message={success} />

      {security && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ReadOnlyValue label="Account status" value={<Status positive={security.accountStatus === "ACTIVE"}>{security.accountStatus}</Status>} darkMode={darkMode} />
          <ReadOnlyValue label="Mandatory MFA" value={<Status positive={security.mfa.enrolled}>{security.mfa.enrolled ? "Enabled" : "Enrollment required"}</Status>} darkMode={darkMode} />
          <ReadOnlyValue label="Recovery codes remaining" value={String(security.recoveryCodes.remaining)} darkMode={darkMode} />
          <ReadOnlyValue label="Current session" value={<Status positive={security.currentSession.active}>{security.currentSession.active ? "Active" : "Inactive"}</Status>} darkMode={darkMode} />
        </div>
      )}

      <nav className="flex gap-2 overflow-x-auto pb-1" aria-label="Profile and security sections" role="tablist">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            type="button"
            key={id}
            role="tab"
            aria-selected={activeTab === id}
            className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-semibold ${activeTab === id ? "border-red-500/50 bg-red-500/10 text-red-300" : `${darkMode ? "border-white/10" : "border-slate-200"} ${muted(darkMode)}`}`}
            onClick={() => {
              setActiveTab(id);
              setError("");
              setSuccess("");
            }}
          >
            <Icon size={15} aria-hidden="true" /> {label}
          </button>
        ))}
      </nav>

      {activeTab === "profile" && (
        <div className={tabPanelClass} role="tabpanel">
          <Card title="Administrator profile" icon={UserRound} darkMode={darkMode} description="Only your display name is editable. Account email, role and permissions are managed through separate approved workflows.">
            <form className="space-y-4" onSubmit={saveProfile}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Display name" value={profileDraft} onChange={(event) => setProfileDraft(event.target.value)} darkMode={darkMode} maxLength={120} />
                <ReadOnlyValue label="Registered email" value={profile.email} darkMode={darkMode} />
                <ReadOnlyValue label="Account role" value={profile.role} darkMode={darkMode} />
                <ReadOnlyValue label="Account status" value={profile.accountStatus} darkMode={darkMode} />
                <ReadOnlyValue label="Account created" value={formatDate(profile.createdAt)} darkMode={darkMode} />
                <ReadOnlyValue label="Profile last updated" value={formatDate(profile.updatedAt)} darkMode={darkMode} />
                <ReadOnlyValue label="Most recent authenticated session" value={formatDate(profile.lastLoginAt)} darkMode={darkMode} />
                <ReadOnlyValue label="Profile image" value="Not supported by the current Platform Admin architecture" darkMode={darkMode} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" className={buttonClass} disabled={!dirty || profileSaving}>
                  <Save size={15} aria-hidden="true" /> {profileSaving ? "Saving…" : "Save display name"}
                </button>
                <button type="button" className={`min-h-10 rounded-xl border px-4 text-sm font-semibold ${darkMode ? "border-white/10" : "border-slate-300"}`} disabled={!dirty || profileSaving} onClick={() => setProfileDraft(profile.displayName || "")}>Cancel</button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {activeTab === "password" && (
        <div className={tabPanelClass} role="tabpanel">
          <Card title="Change password" icon={LockKeyhole} darkMode={darkMode} description={`At least ${security?.password.policy.minimumCharacters || 12} characters, no more than ${security?.password.policy.maximumUtf8Bytes || 72} UTF-8 bytes, and 3 of 4 character types. All existing sessions will be revoked.`}>
            {passwordChanged ? (
              <div className="space-y-3">
                <p role="status" className="text-sm text-emerald-300">Password changed. Sign in again with your new password.</p>
                <button type="button" className={buttonClass} onClick={() => onLogout?.()}>Continue to sign in</button>
              </div>
            ) : (
              <form className="max-w-xl space-y-3" onSubmit={changePassword}>
                <Field label="Current password" type="password" autoComplete="current-password" value={passwords.currentPassword} onChange={(event) => setPasswords((current) => ({ ...current, currentPassword: event.target.value }))} darkMode={darkMode} />
                <Field label="New password" type="password" autoComplete="new-password" value={passwords.newPassword} onChange={(event) => setPasswords((current) => ({ ...current, newPassword: event.target.value }))} darkMode={darkMode} />
                <Field label="Confirm new password" type="password" autoComplete="new-password" value={passwords.confirmPassword} onChange={(event) => setPasswords((current) => ({ ...current, confirmPassword: event.target.value }))} darkMode={darkMode} />
                <button type="submit" className={buttonClass} disabled={passwordSaving}>
                  <LockKeyhole size={15} aria-hidden="true" /> {passwordSaving ? "Changing…" : "Change password"}
                </button>
              </form>
            )}
          </Card>
          <Card title="Authentication controls" icon={ShieldCheck} darkMode={darkMode}>
            <div className="grid gap-3 sm:grid-cols-2">
              <ReadOnlyValue label="Password hashing" value={`${security?.password.algorithm || "bcrypt"} · work factor ${security?.password.workFactor || 12}`} darkMode={darkMode} />
              <ReadOnlyValue label="MFA policy" value="Mandatory for every Platform Admin session" darkMode={darkMode} />
            </div>
          </Card>
        </div>
      )}

      {activeTab === "mfa" && (
        <div className={tabPanelClass} role="tabpanel">
          <Card title="Authenticator application" icon={Smartphone} darkMode={darkMode} description="MFA is mandatory. Your existing authenticator remains active until the replacement code is verified.">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Status positive={security?.mfa.enrolled}>{security?.mfa.enrolled ? "Enrolled and enforced" : "Enrollment unavailable"}</Status>
              <span className={`text-xs ${muted(darkMode)}`}>Stored authenticator secrets are never displayed.</span>
            </div>
            {!reenrollment ? (
              <form className="max-w-xl space-y-3" onSubmit={beginMfaReenrollment}>
                <p className={`text-sm ${muted(darkMode)}`}>To replace your authenticator, confirm your current password and a fresh code from the current authenticator.</p>
                <Field label="Current password" type="password" autoComplete="current-password" value={mfaStart.currentPassword} onChange={(event) => setMfaStart((current) => ({ ...current, currentPassword: event.target.value }))} darkMode={darkMode} />
                <Field label="Current authenticator code" value={mfaStart.totpCode} onChange={(event) => setMfaStart((current) => ({ ...current, totpCode: event.target.value.replace(/\D/g, "").slice(0, 6) }))} darkMode={darkMode} maxLength={6} autoComplete="one-time-code" />
                <button type="submit" className={buttonClass} disabled={mfaBusy || !security?.mfa.enrolled}>
                  <RefreshCw size={15} aria-hidden="true" /> {mfaBusy ? "Starting…" : "Configure new authenticator"}
                </button>
              </form>
            ) : (
              <div className="max-w-xl space-y-4">
                <p className={`text-sm ${muted(darkMode)}`}>Scan the QR code. The manual key is shown only during this enrollment attempt; keep it private.</p>
                <img className="rounded-xl bg-white p-2" src={reenrollment.qrCodeDataUrl} alt="QR code for the new Platform Admin authenticator" />
                <div className={`break-all rounded-xl border p-3 font-mono text-sm ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
                  {reenrollment.manualEntryKey}
                </div>
                <form className="space-y-3" onSubmit={verifyMfaReenrollment}>
                  <Field label="Code from the new authenticator" value={newTotpCode} onChange={(event) => setNewTotpCode(event.target.value.replace(/\D/g, "").slice(0, 6))} darkMode={darkMode} maxLength={6} autoComplete="one-time-code" />
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" className={buttonClass} disabled={mfaBusy || newTotpCode.length !== 6}>
                      <CheckCircle2 size={15} aria-hidden="true" /> {mfaBusy ? "Verifying…" : "Verify and replace"}
                    </button>
                    <button type="button" className={`min-h-10 rounded-xl border px-4 text-sm font-semibold ${darkMode ? "border-white/10" : "border-slate-300"}`} disabled={mfaBusy} onClick={cancelMfa}>Cancel</button>
                  </div>
                </form>
              </div>
            )}
          </Card>
        </div>
      )}

      {activeTab === "recovery" && (
        <div className={tabPanelClass} role="tabpanel">
          <Card title="Recovery codes" icon={KeyRound} darkMode={darkMode} description="Only hashed recovery codes are stored. Codes are revealed once when generated and cannot be retrieved later.">
            <div className="mb-4"><Status positive={Number(security?.recoveryCodes.remaining) > 0}>{security?.recoveryCodes.remaining ?? "—"} remaining</Status></div>
            {recoveryCodes.length > 0 && !recoveryAcknowledged && (
              <div className={`mb-4 space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4`}>
                <p className="text-sm font-bold text-amber-300">Save these new codes now. They will disappear after confirmation or when you leave this page.</p>
                <ol className="grid gap-2 sm:grid-cols-2">
                  {recoveryCodes.map((code) => <li key={code} className="rounded-lg bg-black/10 px-3 py-2 font-mono text-xs">{code}</li>)}
                </ol>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={recoveryAcknowledged} onChange={(event) => setRecoveryAcknowledged(event.target.checked)} />
                  I have saved these recovery codes securely.
                </label>
                <button type="button" className={buttonClass} disabled={!recoveryAcknowledged} onClick={() => setRecoveryCodes([])}>Done</button>
              </div>
            )}
            {!recoveryDialogOpen ? (
              <button type="button" className={buttonClass} onClick={() => setRecoveryDialogOpen(true)}>
                Regenerate recovery codes
              </button>
            ) : (
              <form className="max-w-xl space-y-3 rounded-xl border border-amber-500/30 p-4" onSubmit={regenerateCodes} role="dialog" aria-modal="true" aria-label="Confirm recovery code regeneration">
                <p className="text-sm">All previously issued unused recovery codes will be invalidated. Confirm with a fresh authenticator code.</p>
                <Field label="Authenticator code" value={recoveryTotpCode} onChange={(event) => setRecoveryTotpCode(event.target.value.replace(/\D/g, "").slice(0, 6))} darkMode={darkMode} maxLength={6} autoComplete="one-time-code" />
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className={buttonClass} disabled={securityBusy || recoveryTotpCode.length !== 6}>{securityBusy ? "Regenerating…" : "Confirm regeneration"}</button>
                  <button type="button" className={`min-h-10 rounded-xl border px-4 text-sm font-semibold ${darkMode ? "border-white/10" : "border-slate-300"}`} onClick={() => { setRecoveryDialogOpen(false); setRecoveryTotpCode(""); }}>Cancel</button>
                </div>
              </form>
            )}
          </Card>
        </div>
      )}

      {activeTab === "sessions" && (
        <div className={tabPanelClass} role="tabpanel">
          <Card title="Active Platform Admin sessions" icon={Clock3} darkMode={darkMode} description="Only persisted session timestamps are shown. Device, browser and IP details are not tracked.">
            {sessions.length === 0 ? (
              <p className={`text-sm ${muted(darkMode)}`}>No active session records are available.</p>
            ) : (
              <div className="space-y-3">
                {sessions.map((session, index) => (
                  <div key={session.sessionRef} className={`grid gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_auto] ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
                    <div>
                      <p className="text-sm font-bold">{session.current ? "Current session" : `Active session ${index}`}</p>
                      <p className={`mt-1 text-xs ${muted(darkMode)}`}>Started {formatDate(session.createdAt)} · Last active {formatDate(session.lastActivityAt)}</p>
                    </div>
                    <p className={`text-xs ${muted(darkMode)}`}>Expires {formatDate(session.expiresAt)}</p>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4">
              {!sessionDialogOpen ? (
                <button type="button" className="min-h-10 rounded-xl border border-red-500/40 px-4 text-sm font-bold text-red-400 disabled:opacity-50" disabled={!sessions.some((session) => !session.current)} onClick={() => setSessionDialogOpen(true)}>
                  Revoke other sessions
                </button>
              ) : (
                <form className="max-w-xl space-y-3 rounded-xl border border-amber-500/30 p-4" onSubmit={revokeOtherSessions} role="dialog" aria-modal="true" aria-label="Confirm session revocation">
                  <p className="text-sm">Other active sessions will be revoked; this session will remain active. Confirm with a fresh authenticator code.</p>
                  <Field label="Authenticator code" value={sessionTotpCode} onChange={(event) => setSessionTotpCode(event.target.value.replace(/\D/g, "").slice(0, 6))} darkMode={darkMode} maxLength={6} autoComplete="one-time-code" />
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" className={buttonClass} disabled={securityBusy || sessionTotpCode.length !== 6}>{securityBusy ? "Revoking…" : "Confirm revocation"}</button>
                    <button type="button" className={`min-h-10 rounded-xl border px-4 text-sm font-semibold ${darkMode ? "border-white/10" : "border-slate-300"}`} onClick={() => { setSessionDialogOpen(false); setSessionTotpCode(""); }}>Cancel</button>
                  </div>
                </form>
              )}
            </div>
          </Card>
        </div>
      )}

      {activeTab === "activity" && (
        <div className={tabPanelClass} role="tabpanel">
          <Card title="Security activity" icon={Activity} darkMode={darkMode} description="Events shown here come from persisted Platform Audit Logs and are read-only.">
            {activityStatus && !activityStatus.loginAttemptHistoryAvailable && (
              <p className={`mb-4 rounded-xl border p-3 text-sm ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
                Historical successful logins, failed attempts and MFA verification events are not persisted by the current authentication system.
              </p>
            )}
            {activity.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 p-5 text-center">
                <p className="font-semibold">No persisted profile security events yet</p>
                <p className={`mt-1 text-sm ${muted(darkMode)}`}>New profile and security changes will appear here.</p>
              </div>
            ) : (
              <ol className="space-y-2">
                {activity.map((event) => (
                  <li key={event.id} className={`flex flex-wrap items-start justify-between gap-2 rounded-xl border p-3 ${darkMode ? "border-white/10 bg-[#0B1729]" : "border-slate-200 bg-slate-50"}`}>
                    <div>
                      <p className="text-sm font-bold">{event.action.replace(/^PLATFORM_ADMIN_/, "").replaceAll("_", " ")}</p>
                      <p className={`mt-1 text-xs ${muted(darkMode)}`}>{event.entityType}</p>
                    </div>
                    <time className={`text-xs ${muted(darkMode)}`} dateTime={event.createdAt}>{formatDate(event.createdAt)}</time>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      )}

      {recoveryCodes.length > 0 && recoveryAcknowledged && (
        <p className="sr-only" role="status">Recovery codes have been acknowledged and removed from the page.</p>
      )}
    </div>
  );
}
