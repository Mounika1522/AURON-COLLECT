import React from "react";

const portalBranding = {
  business: {
    label: "Business Portal",
    heading: "Manage Your Business. Track Every Invoice. Collect Faster.",
  },
  customer: {
    label: "Customer Portal",
    heading: "Your Invoices. Your Payments. All in One Place.",
  },
  "platform-admin": {
    label: "Platform Administration",
    heading: "Alpha Auron Platform Administration",
  },
};

const productTagline = "Track Every Invoice. Follow Up Smarter. Collect Faster.";

export default function PortalLoginBranding({ portal }) {
  const branding = portalBranding[portal] || portalBranding.business;

  return (
    <aside
      className={`portal-auth-branding portal-auth-branding--${portal}`}
      aria-labelledby={`portal-auth-branding-${portal}`}
    >
      <span className="portal-auth-branding__light" aria-hidden="true" />
      <span className="portal-auth-branding__network" aria-hidden="true" />
      <span className="portal-auth-branding__particles" aria-hidden="true" />
      <img
        src="/auron-logo.png"
        alt=""
        aria-hidden="true"
        className="portal-auth-branding__watermark"
      />

      <div className="portal-auth-branding__content">
        <div className="flex items-center gap-3">
          <img
            src="/auron-logo.png"
            alt="Alpha Auron logo"
            className="h-12 w-12 shrink-0 object-contain sm:h-14 sm:w-14"
          />
          <div>
            <p className="text-sm font-black tracking-[0.14em] text-white sm:text-base">
              AURON COLLECT
            </p>
            <p className="mt-1 text-[11px] font-medium text-slate-300">
              by Alpha Auron Private Limited
            </p>
          </div>
        </div>

        <div className="mt-8 max-w-xl sm:mt-12">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-red-300">
            {branding.label}
          </p>
          <h2
            id={`portal-auth-branding-${portal}`}
            className="mt-3 text-3xl font-black leading-tight tracking-tight text-white sm:text-4xl xl:text-5xl"
          >
            {branding.heading}
          </h2>
          <p className="mt-5 max-w-lg text-sm leading-6 text-slate-300 sm:text-base sm:leading-7">
            {productTagline}
          </p>
        </div>

        <p className="mt-8 text-[11px] font-medium tracking-wide text-slate-400 sm:mt-12">
          Alpha Auron · AURON COLLECT
        </p>
      </div>
    </aside>
  );
}
