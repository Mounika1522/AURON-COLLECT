import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const portalDetails = {
  public: {
    label: "Official Website",
    storageKey: "auron_public_intro_seen",
  },
  customer: {
    label: "Customer Workspace",
    storageKey: "auron_customer_intro_seen",
  },
  business: {
    label: "Business Management",
    storageKey: "auron_business_intro_seen",
  },
  "platform-admin": {
    label: "Platform Administration",
    storageKey: "auron_platform_admin_intro_seen",
  },
};

const INTRO_DURATION_MS = 3000;
const REDUCED_MOTION_DURATION_MS = 900;

const hasSeenIntro = (storageKey) => {
  if (typeof window === "undefined") return false;

  try {
    return window.sessionStorage.getItem(storageKey) === "true";
  } catch {
    return false;
  }
};

const markIntroSeen = (storageKey) => {
  try {
    window.sessionStorage.setItem(storageKey, "true");
  } catch {
    // The mounted component state still prevents replay during this visit.
  }
};

function IntroOverlay({ label, onSkip }) {
  return (
    <div
      className="cinematic-intro"
      role="dialog"
      aria-modal="false"
      aria-label={`${label} AURON COLLECT introduction`}
    >
      <span className="cinematic-intro__grid" aria-hidden="true" />
      <span className="cinematic-intro__orb cinematic-intro__orb--one" aria-hidden="true" />
      <span className="cinematic-intro__orb cinematic-intro__orb--two" aria-hidden="true" />
      <span className="cinematic-intro__particles" aria-hidden="true" />
      <span className="cinematic-intro__portal-reveal" aria-hidden="true" />
      <div className="cinematic-intro__content">
        <div className="cinematic-intro__logo">
          <span className="cinematic-intro__halo" aria-hidden="true" />
          <span className="cinematic-intro__sweep" aria-hidden="true" />
          <img src="/auron-logo.png" alt="" />
        </div>
        <p className="cinematic-intro__brand">AURON COLLECT</p>
        <p className="cinematic-intro__portal">{label}</p>
        <p className="cinematic-intro__tagline">
          <span>Track Every Invoice.</span>
          <span>Follow Up Smarter.</span>
          <span>Collect Faster.</span>
        </p>
      </div>
      <button
        type="button"
        className="cinematic-intro__skip"
        onClick={onSkip}
      >
        Skip intro <span aria-hidden="true">→</span>
      </button>
    </div>
  );
}

export default function CinematicIntro({ portal }) {
  const details = portalDetails[portal];
  if (!details) {
    throw new Error(`Unknown AURON COLLECT intro portal: ${portal}`);
  }

  const [visible, setVisible] = useState(
    () => !hasSeenIntro(details.storageKey),
  );

  useEffect(() => {
    if (!visible) return undefined;

    markIntroSeen(details.storageKey);

    const prefersReducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    )?.matches === true;
    const timeoutId = window.setTimeout(
      () => setVisible(false),
      prefersReducedMotion ? REDUCED_MOTION_DURATION_MS : INTRO_DURATION_MS,
    );
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setVisible(false);
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [details.storageKey, portal, visible]);

  if (!visible) return null;

  const overlay = (
    <IntroOverlay label={details.label} onSkip={() => setVisible(false)} />
  );

  return typeof document === "undefined"
    ? overlay
    : createPortal(overlay, document.body);
}
