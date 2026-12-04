import React, { useEffect, useState } from "react";
import {
  getPlatformAdminSession,
  loginPlatformAdmin,
  logoutPlatformAdmin,
  startPlatformAdminMfaEnrollment,
  verifyPlatformAdminMfaEnrollment,
} from "../services/platform-admin-auth";
import PlatformAdminDashboard from "./PlatformAdminDashboard";
import PortalLoginBranding from "./PortalLoginBranding";
import CinematicIntro from "./CinematicIntro";
import ThemeToggle from "./ThemeToggle";

const panelClass =
  "portal-auth-form-card w-full max-w-lg rounded-3xl border border-white/10 bg-[#111F33] p-6 shadow-2xl sm:p-9";
const inputClass =
  "mt-2 min-h-11 w-full rounded-xl border border-white/15 bg-[#0B1729] px-3 text-sm text-white outline-none transition focus:border-red-400";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-xl bg-[#E50914] px-5 py-3 text-sm font-bold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60";

function PlatformAdminAuth() {
  const [stage, setStage] = useState("checking");
  const [darkMode, setDarkMode] = useState(() => {
    try {
      const saved = window.localStorage.getItem("auron_collect_theme");
      return saved ? saved === "dark" : true;
    } catch {
      return true;
    }
  });
  const [admin, setAdmin] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [verificationMethod, setVerificationMethod] = useState("totp");
  const [verificationCode, setVerificationCode] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [enrollment, setEnrollment] = useState(null);
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem("auron_collect_theme", darkMode ? "dark" : "light");
    } catch {
      // Theme selection remains usable when browser storage is unavailable.
    }
  }, [darkMode]);

  useEffect(() => {
    let active = true;
    getPlatformAdminSession()
      .then((response) => {
        if (!active) return;
        setAdmin(response.admin);
        setStage("authenticated");
      })
      .catch((requestError) => {
        if (!active) return;
        setStage("login");
        if (requestError.status !== 401) {
          setError(requestError.message || "Unable to verify platform admin session.");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const submitLogin = async (event) => {
    event.preventDefault();
    setError("");
    setIsBusy(true);
    try {
      const credentials = { email, password };
      if (verificationCode) {
        credentials[
          verificationMethod === "totp" ? "totpCode" : "recoveryCode"
        ] = verificationCode;
      }
      const response = await loginPlatformAdmin(credentials);
      setPassword("");
      setVerificationCode("");
      if (response.mfaSetupRequired) {
        setSetupToken(response.setupToken);
        setStage("mfa-setup");
      } else {
        setAdmin(response.admin);
        setStage("authenticated");
      }
    } catch (requestError) {
      setError(requestError.message || "Sign-in failed.");
    } finally {
      setIsBusy(false);
    }
  };

  const startEnrollment = async () => {
    setError("");
    setIsBusy(true);
    try {
      setEnrollment(await startPlatformAdminMfaEnrollment(setupToken));
      setStage("mfa-verify");
    } catch (requestError) {
      setError(requestError.message || "Unable to start MFA enrollment.");
    } finally {
      setIsBusy(false);
    }
  };

  const verifyEnrollment = async (event) => {
    event.preventDefault();
    setError("");
    setIsBusy(true);
    try {
      const response = await verifyPlatformAdminMfaEnrollment(
        setupToken,
        verificationCode,
      );
      setAdmin(response.admin);
      setRecoveryCodes(response.recoveryCodes);
      setVerificationCode("");
      setSetupToken("");
      setStage("recovery-codes");
    } catch (requestError) {
      setError(requestError.message || "MFA verification failed.");
    } finally {
      setIsBusy(false);
    }
  };

  const signOut = async () => {
    setError("");
    setIsBusy(true);
    try {
      await logoutPlatformAdmin();
      setAdmin(null);
      setStage("login");
    } catch (requestError) {
      setError(requestError.message || "Unable to end this session.");
    } finally {
      setIsBusy(false);
    }
  };

  const copyRecoveryCodes = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join("\n"));
    } catch {
      setError("Copy was unavailable. Select and copy the codes manually.");
    }
  };

  if (stage === "authenticated") {
    return (
      <>
        <CinematicIntro portal="platform-admin" />
        <PlatformAdminDashboard
          admin={admin}
          onLogout={signOut}
          isLoggingOut={isBusy}
          logoutError={error}
        />
      </>
    );
  }

  return (
    <main
      className="portal-auth-screen platform-admin-auth flex min-h-screen flex-col px-4 py-5 text-white sm:px-8 sm:py-7"
      data-theme={darkMode ? "dark" : "light"}
    >
      <div className="portal-auth-topbar mx-auto flex w-full max-w-7xl items-center justify-end gap-3">
        <ThemeToggle
          darkMode={darkMode}
          setDarkMode={setDarkMode}
          bgSurface={darkMode ? "border-white/15 bg-white/5" : "border-slate-300 bg-white/80"}
        />
        <a href="/" className="text-xs font-semibold text-slate-300 transition hover:text-white">
          Website
        </a>
      </div>

      <div className="portal-auth-layout mx-auto grid w-full max-w-7xl flex-1 items-center gap-6 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(24rem,0.9fr)] lg:gap-10 xl:gap-16">
        <PortalLoginBranding portal="platform-admin" />
        <div className="portal-auth-form-column w-full">
          <section className={panelClass}>
            {stage === "checking" && (
              <p role="status" className="text-sm text-slate-300">
                Verifying platform administrator session…
              </p>
            )}

            {stage === "login" && (
              <>
                <h1 className="text-2xl font-black">Platform Admin Login</h1>
                <p className="mt-2 text-sm leading-6 text-slate-300">
                  This sign-in is separate from Business and Customer Portal accounts.
                </p>
                <form onSubmit={submitLogin} className="mt-6 space-y-4">
                  <label className="block text-sm font-semibold">
                    Company email
                    <input
                      autoComplete="username"
                      className={inputClass}
                      type="email"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                    />
                  </label>
                  <label className="block text-sm font-semibold">
                    Password
                    <input
                      autoComplete="current-password"
                      className={inputClass}
                      type="password"
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </label>
                  <div>
                    <label className="block text-sm font-semibold">
                      {verificationMethod === "totp" ? "Authenticator code" : "Recovery code"}
                      <input
                        autoComplete="one-time-code"
                        className={inputClass}
                        inputMode={verificationMethod === "totp" ? "numeric" : "text"}
                        value={verificationCode}
                        onChange={(event) => setVerificationCode(event.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="mt-2 text-xs font-semibold text-slate-300 underline underline-offset-4 hover:text-white"
                      onClick={() => {
                        setVerificationMethod((method) =>
                          method === "totp" ? "recovery" : "totp",
                        );
                        setVerificationCode("");
                      }}
                    >
                      Use {verificationMethod === "totp" ? "a recovery code" : "an authenticator code"}
                    </button>
                  </div>
                  {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
                  <button type="submit" data-auron-effects className={`${buttonClass} w-full`} disabled={isBusy}>
                    {isBusy ? "Signing in…" : "Sign in"}
                  </button>
                </form>
              </>
            )}

            {stage === "mfa-setup" && (
              <>
                <h1 className="text-2xl font-black">Set up multi-factor authentication</h1>
                <p className="mt-3 text-sm leading-6 text-slate-300">
                  A platform session is not issued until authenticator setup is verified.
                  Continue with a company-approved authenticator app.
                </p>
                {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
                <button type="button" data-auron-effects className={`${buttonClass} mt-6 w-full`} onClick={startEnrollment} disabled={isBusy}>
                  {isBusy ? "Preparing setup…" : "Set up authenticator"}
                </button>
              </>
            )}

            {stage === "mfa-verify" && enrollment && (
              <>
                <h1 className="text-2xl font-black">Verify your authenticator</h1>
                <p className="mt-3 text-sm leading-6 text-slate-300">
                  Scan this QR code, then enter the current six-digit code. The setup key is shown only during enrollment.
                </p>
                <img
                  src={enrollment.qrCodeDataUrl}
                  alt="Authenticator setup QR code"
                  className="mx-auto mt-5 h-56 w-56 rounded-xl bg-white p-2"
                />
                <p className="mt-4 break-all rounded-lg bg-[#0B1729] p-3 text-center font-mono text-xs text-slate-200">
                  {enrollment.manualEntryKey}
                </p>
                <form onSubmit={verifyEnrollment} className="mt-5 space-y-4">
                  <label className="block text-sm font-semibold">
                    Six-digit code
                    <input
                      autoComplete="one-time-code"
                      className={inputClass}
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      required
                      value={verificationCode}
                      onChange={(event) => setVerificationCode(event.target.value)}
                    />
                  </label>
                  {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
                  <button type="submit" data-auron-effects className={`${buttonClass} w-full`} disabled={isBusy}>
                    {isBusy ? "Verifying…" : "Verify and enable MFA"}
                  </button>
                </form>
              </>
            )}

            {stage === "recovery-codes" && (
              <>
                <h1 className="text-2xl font-black">Save your recovery codes</h1>
                <p className="mt-3 text-sm leading-6 text-slate-300">
                  Each code works once. Store these securely; they will not be shown again.
                </p>
                <ol className="mt-5 grid grid-cols-2 gap-2 rounded-xl bg-[#0B1729] p-4 font-mono text-xs">
                  {recoveryCodes.map((code) => <li key={code}>{code}</li>)}
                </ol>
                <button type="button" data-auron-effects className={`${buttonClass} mt-4 w-full`} onClick={copyRecoveryCodes}>
                  Copy recovery codes
                </button>
                {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
                <button
                  type="button"
                  className="mt-4 w-full text-sm font-semibold text-slate-300 underline underline-offset-4 hover:text-white"
                  onClick={() => {
                    setRecoveryCodes([]);
                    setStage("authenticated");
                  }}
                >
                  I have saved these codes
                </button>
              </>
            )}

          </section>
        </div>
      </div>
    </main>
  );
}

export default PlatformAdminAuth;
