import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  BarChart3,
  BellRing,
  Check,
  CircleDollarSign,
  FileCheck2,
  Menu,
  ShieldCheck,
  Workflow,
  X
} from "lucide-react";
import ThemeToggle from "./ThemeToggle";
import CinematicIntro from "./CinematicIntro";

const navigation = [
  ["product", "Product"],
  ["benefits", "Benefits"],
  ["workflow", "How it works"],
  ["pricing", "Pricing"],
  ["contact", "Contact"]
];

const features = [
  {
    icon: FileCheck2,
    title: "Invoice control",
    description: "Keep customer invoices, due dates, balances, and payment records together in one workspace."
  },
  {
    icon: BellRing,
    title: "Thoughtful follow-ups",
    description: "Plan reminders and follow-up tasks around due dates, with delivery status recorded for your team."
  },
  {
    icon: Workflow,
    title: "A clear collection workflow",
    description: "Move from ageing review to customer conversations, promises, and next actions without losing context."
  },
  {
    icon: CircleDollarSign,
    title: "Payments and receipts",
    description: "Record receipts against invoices and keep a clear view of what has been collected and what remains."
  },
  {
    icon: BarChart3,
    title: "Portfolio visibility",
    description: "Review ageing, collections, and receivables trends with reports designed for daily decisions."
  },
  {
    icon: ShieldCheck,
    title: "Team-ready access",
    description: "Give owners, administrators, and employees access to the business workflows suited to their role."
  }
];

const workflowSteps = [
  {
    number: "01",
    title: "Bring invoices into view",
    description: "Create or import invoices and see due dates and outstanding balances in one place."
  },
  {
    number: "02",
    title: "Make the next action clear",
    description: "Use reminders, tasks, and customer follow-ups to keep collection work moving."
  },
  {
    number: "03",
    title: "Record and review",
    description: "Track payments and receipts, then review portfolio activity and ageing reports."
  }
];

const benefits = [
  {
    icon: BarChart3,
    title: "Know what needs attention",
    description: "Use ageing, collection queues and reports to see what is due and what should move next."
  },
  {
    icon: Workflow,
    title: "Keep customer context close",
    description: "Connect customer records, invoices, tasks and promises in the same collections workspace."
  },
  {
    icon: CircleDollarSign,
    title: "Follow each payment to its record",
    description: "Allocate receipts and review statements alongside open balances and collection activity."
  }
];

const plans = [
  { name: "Starter", price: "₹999", description: "per month" },
  { name: "Growth", price: "₹2,499", description: "per month" },
  { name: "Business", price: "₹5,999", description: "per month" },
  { name: "Enterprise", price: "Custom", description: "Contact Sales" }
];

const businessSignupHref = "/?view=business-signup";
const currentYear = new Date().getFullYear();

const readInitialTheme = () => {
  if (typeof window === "undefined") return true;
  try {
    const saved = window.localStorage.getItem("auron_collect_theme");
    return saved ? saved === "dark" : true;
  } catch {
    return true;
  }
};

export default function PublicLandingPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(readInitialTheme);
  const landingPageRef = useRef(null);
  const mobileMenuButtonRef = useRef(null);

  const closeMenu = () => setMobileMenuOpen(false);

  useEffect(() => {
    try {
      window.localStorage.setItem("auron_collect_theme", darkMode ? "dark" : "light");
    } catch {
      // Theme selection remains usable when browser storage is unavailable.
    }
  }, [darkMode]);

  useEffect(() => {
    const landingPage = landingPageRef.current;
    if (
      !landingPage ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true ||
      !("IntersectionObserver" in window)
    ) {
      return undefined;
    }

    const revealTargets = landingPage.querySelectorAll("[data-landing-reveal]");
    if (!revealTargets.length) return undefined;

    const observer = new IntersectionObserver((entries, currentObserver) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          currentObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -24px 0px" });

    landingPage.classList.add("landing-reveal-enabled");
    revealTargets.forEach((target) => observer.observe(target));

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        mobileMenuButtonRef.current?.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileMenuOpen]);

  return (
    <>
      <CinematicIntro portal="public" />
      <div
        ref={landingPageRef}
        className="landing-page min-h-screen text-slate-900"
        data-theme={darkMode ? "dark" : "light"}
      >
      <header className="landing-nav sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-[4.5rem] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <a href="/" className="flex shrink-0 items-center gap-3" aria-label="AURON COLLECT home">
            <img
              src="/auron-logo.png"
              alt="Auron Collect logo"
              className="h-10 w-10 object-contain"
            />
            <span className="leading-tight">
              <span className="block text-sm font-black tracking-[0.12em] text-[#102038]">
                AURON COLLECT
              </span>
              <span className="mt-1 block text-[10px] font-medium text-slate-500">
                by Alpha Auron
              </span>
            </span>
          </a>

          <nav aria-label="Main navigation" className="landing-main-nav hidden items-center gap-7 xl:flex">
            {navigation.map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                className="landing-nav-link text-sm font-semibold text-slate-600 transition hover:text-[#E50914]"
              >
                {label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-2 xl:flex">
            <ThemeToggle
              darkMode={darkMode}
              setDarkMode={setDarkMode}
              bgSurface={darkMode ? "border-white/15 bg-white/5" : "border-slate-300 bg-slate-100"}
            />
            <a
              href="/?view=customer-login"
              className="landing-cta rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
            >
              Customer Login
            </a>
            <a
              href="/?view=business-login"
              className="landing-cta rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-bold text-[#102038] transition hover:border-[#102038] hover:bg-slate-50"
            >
              Business Login
            </a>
            <a
              href={businessSignupHref}
              className="landing-cta rounded-lg bg-[#E50914] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#bd0710] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E50914]"
            >
              Business Sign Up
            </a>
            <a
              href="/?view=admin-login"
              aria-label="Alpha Auron Admin Login"
              title="Alpha Auron Admin Login"
              className="landing-nav-link rounded-lg px-2 py-2 text-xs font-semibold text-slate-500 transition hover:text-[#E50914]"
            >
              Admin Login
            </a>
          </div>

          <div className="flex items-center gap-2 xl:hidden">
            <ThemeToggle
              darkMode={darkMode}
              setDarkMode={setDarkMode}
              bgSurface={darkMode ? "border-white/15 bg-white/5" : "border-slate-300 bg-slate-100"}
            />
            <button
              ref={mobileMenuButtonRef}
              type="button"
              className="landing-menu-trigger grid h-10 w-10 place-items-center rounded-lg border border-slate-200 text-[#102038] xl:hidden"
              aria-label={mobileMenuOpen ? "Close navigation" : "Open navigation"}
              aria-controls="landing-mobile-navigation"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((open) => !open)}
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        <nav
          id="landing-mobile-navigation"
          aria-label="Mobile navigation"
          aria-hidden={!mobileMenuOpen}
          inert={!mobileMenuOpen}
          data-open={mobileMenuOpen}
          className="landing-mobile-menu border-t border-slate-200 bg-white px-4 py-4 xl:hidden"
        >
          <div className="mx-auto grid max-w-7xl gap-1">
            {navigation.map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={closeMenu}
                className="landing-nav-link rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {label}
              </a>
            ))}
            <a
              href="/?view=business-login"
              onClick={closeMenu}
              className="landing-cta mt-2 rounded-lg border border-slate-300 px-3 py-2.5 text-center text-sm font-bold text-[#102038]"
            >
              Business Login
            </a>
            <a
              href="/?view=business-signup"
              onClick={closeMenu}
              className="landing-cta rounded-lg bg-[#E50914] px-3 py-2.5 text-center text-sm font-bold text-white"
            >
              Business Sign Up
            </a>
            <a
              href="/?view=customer-login"
              onClick={closeMenu}
              className="landing-cta rounded-lg px-3 py-2.5 text-center text-sm font-semibold text-slate-700"
            >
              Customer Login
            </a>
            <a
              href="/?view=admin-login"
              onClick={closeMenu}
              className="landing-cta rounded-lg px-3 py-2.5 text-center text-xs font-semibold text-slate-500"
            >
              Alpha Auron Admin Login
            </a>
          </div>
        </nav>
      </header>

      <main>
        <section className="landing-hero relative isolate overflow-hidden bg-[#0B1729]">
          <div className="landing-hero__gradient absolute inset-0 -z-10" aria-hidden="true" />
          <span className="landing-hero__glow" aria-hidden="true" />
          <span className="landing-hero__network" aria-hidden="true" />
          <span className="landing-hero__particles" aria-hidden="true" />
          <img
            src="/auron-logo.png"
            alt=""
            aria-hidden="true"
            className="landing-hero__watermark"
          />
          <div className="relative z-10 mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:px-8 lg:py-28">
            <div className="landing-hero-copy page-enter max-w-2xl">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold tracking-wide text-slate-200">
                <span className="h-2 w-2 rounded-full bg-[#E50914]" />
                RECEIVABLES, MADE MORE MANAGEABLE
              </div>
              <p className="landing-hero__brand mb-3 text-sm font-bold uppercase tracking-[0.18em] text-red-300">
                AURON COLLECT by Alpha Auron
              </p>
              <h1 className="landing-hero__title max-w-3xl text-4xl font-black leading-[1.08] tracking-tight text-white sm:text-5xl lg:text-7xl">
                AURON COLLECT
              </h1>
              <p className="landing-hero__subtitle mt-4 max-w-3xl text-xl font-bold leading-tight tracking-tight text-white sm:text-2xl lg:text-3xl">
                Track Every Invoice. Follow Up Smarter. Collect Faster.
              </p>
              <p className="landing-hero__description mt-6 max-w-xl text-base leading-7 text-slate-300 sm:text-lg sm:leading-8">
                Bring invoices, follow-ups, payments, and collection reporting into one focused workspace for your business team.
              </p>
              <div className="landing-hero__actions mt-8 flex flex-col gap-3 sm:flex-row">
                <a
                  href={businessSignupHref}
                  data-auron-magnetic
                  className="landing-cta inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#E50914] px-6 py-3 text-sm font-extrabold text-white shadow-lg shadow-red-950/30 transition hover:bg-[#bd0710]"
                >
                  <span>Create a Business Account</span>
                  <ArrowRight className="h-4 w-4" />
                </a>
                <a
                  href="/?view=business-login"
                  className="landing-cta inline-flex min-h-12 items-center justify-center rounded-xl border border-white/25 px-6 py-3 text-sm font-bold text-white transition hover:border-white/50 hover:bg-white/5"
                >
                  Business Login
                </a>
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-slate-400">
                <span className="inline-flex items-center gap-2"><Check className="h-4 w-4 text-red-300" /> Invoices and ageing</span>
                <span className="inline-flex items-center gap-2"><Check className="h-4 w-4 text-red-300" /> Follow-up workflows</span>
                <span className="inline-flex items-center gap-2"><Check className="h-4 w-4 text-red-300" /> Payments and reporting</span>
              </div>
            </div>

            <div className="landing-showcase relative mx-auto w-full max-w-xl page-enter lg:justify-self-end">
              <div className="pointer-events-none absolute -inset-5 rounded-[2rem] bg-[#E50914]/10 blur-2xl" />
              <div data-auron-spotlight className="landing-showcase-card relative rounded-3xl border border-white/10 bg-[#111F33] p-4 shadow-2xl shadow-black/30 sm:p-6">
                <span className="landing-showcase-float landing-showcase-float--one" aria-hidden="true">
                  <FileCheck2 className="h-4 w-4" />
                </span>
                <span className="landing-showcase-float landing-showcase-float--two" aria-hidden="true">
                  <CircleDollarSign className="h-4 w-4" />
                </span>
                <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-5">
                  <div>
                    <p className="text-xs font-semibold text-slate-400">A clearer collections workspace</p>
                    <h2 className="mt-1 text-lg font-bold text-white">From invoice to next action</h2>
                  </div>
                  <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-300">
                    Business Portal
                  </span>
                </div>
                <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
                  {[
                    ["Invoices", "Review balances"],
                    ["Follow-ups", "Plan next steps"],
                    ["Collections", "Record outcomes"]
                  ].map(([label, detail], index) => (
                    <div key={label} className="min-w-0 rounded-xl border border-white/10 bg-[#0B1729] p-3 sm:p-4">
                      <span className={`mb-3 grid h-8 w-8 place-items-center rounded-lg ${index === 1 ? "bg-[#E50914]/15 text-red-300" : "bg-white/10 text-slate-200"}`}>
                        {index === 0 ? <FileCheck2 className="h-4 w-4" /> : index === 1 ? <BellRing className="h-4 w-4" /> : <CircleDollarSign className="h-4 w-4" />}
                      </span>
                      <p className="truncate text-xs font-bold text-white sm:text-sm">{label}</p>
                      <p className="mt-1 text-[10px] leading-4 text-slate-400 sm:text-xs">{detail}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.035] p-4">
                  <div className="mb-4 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">A practical daily flow</span>
                    <Workflow className="h-4 w-4 text-red-300" />
                  </div>
                  <div className="space-y-3">
                    {["Invoice recorded", "Follow-up planned", "Payment reconciled"].map((item, index) => (
                      <div key={item} className="flex items-center gap-3">
                        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-bold ${index === 2 ? "bg-emerald-400/15 text-emerald-300" : "bg-white/10 text-slate-300"}`}>
                          {index === 2 ? <Check className="h-3.5 w-3.5" /> : `0${index + 1}`}
                        </span>
                        <span className="text-xs font-medium text-slate-300">{item}</span>
                        <span className="ml-auto h-px flex-1 bg-white/10" />
                        <span className="text-[10px] text-slate-500">Workflow</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <p className="mt-4 text-center text-[11px] text-slate-500">
                One workspace for the work between an invoice and its collection.
              </p>
            </div>
          </div>
          <a href="#product" className="landing-cta landing-cta--inline absolute bottom-5 left-1/2 hidden -translate-x-1/2 items-center gap-2 text-xs font-semibold text-slate-400 transition hover:text-white lg:inline-flex">
            Explore AURON COLLECT <ArrowDown className="h-3.5 w-3.5" />
          </a>
        </section>

        <section id="product" className="landing-watermark landing-watermark--product scroll-mt-24 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <div className="mx-auto max-w-3xl text-center" data-landing-reveal>
              <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#E50914]">A focused business workspace</p>
              <h2 className="mt-3 text-3xl font-black tracking-tight text-[#102038] sm:text-4xl">
                Keep every collection action moving forward.
              </h2>
              <p className="mt-4 text-base leading-7 text-slate-600">
                AURON COLLECT helps teams see what is due, coordinate follow-ups, and understand collection activity without losing the customer and invoice context.
              </p>
            </div>
            <div className="mt-11 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {features.map(({ icon: Icon, title, description }, index) => (
                <article
                  key={title}
                  data-landing-reveal
                  data-auron-spotlight
                  className="landing-feature-card rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                  style={{ "--landing-reveal-delay": `${index * 45}ms` }}
                >
                  <span className="landing-feature-icon grid h-11 w-11 place-items-center rounded-xl bg-[#E50914]/10 text-[#E50914]">
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="mt-5 text-base font-extrabold text-[#102038]">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="benefits" className="landing-benefits-band scroll-mt-24 border-y border-slate-200 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <div className="mx-auto max-w-3xl text-center" data-landing-reveal>
              <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#E50914]">Benefits for your team</p>
              <h2 className="mt-3 text-3xl font-black tracking-tight text-[#102038] sm:text-4xl">
                Keep every collection decision connected to its context.
              </h2>
              <p className="mt-4 text-base leading-7 text-slate-600">
                AURON COLLECT brings the records, follow-ups and payment activity your team already works with into one clear flow.
              </p>
            </div>
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {benefits.map(({ icon: Icon, title, description }, index) => (
                <article
                  key={title}
                  data-landing-reveal
                  data-auron-spotlight
                  className="landing-benefit-card rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                  style={{ "--landing-reveal-delay": `${index * 65}ms` }}
                >
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#E50914]/10 text-[#E50914]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-5 text-base font-extrabold text-[#102038]">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-watermark landing-watermark--workflow border-y border-slate-200 bg-slate-50 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:items-center">
            <div data-landing-reveal>
              <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#E50914]">Designed around the work</p>
              <h2 className="mt-3 text-3xl font-black tracking-tight text-[#102038] sm:text-4xl">
                A simple path from receivable to resolution.
              </h2>
              <p className="mt-4 max-w-lg text-sm leading-7 text-slate-600">
                See the status of collection work and give the team a clear next step at every stage.
              </p>
              <a
                href={businessSignupHref}
                className="landing-cta landing-cta--inline mt-7 inline-flex items-center gap-2 text-sm font-extrabold text-[#E50914] transition hover:gap-3"
              >
                Get started with your business <ArrowRight className="h-4 w-4" />
              </a>
            </div>
            <div id="workflow" className="scroll-mt-24 space-y-3">
              {workflowSteps.map(({ number, title, description }, index) => (
                <article
                  key={number}
                  data-landing-reveal
                  data-auron-spotlight
                  className="landing-workflow-card flex gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:gap-5 sm:p-6"
                  style={{ "--landing-reveal-delay": `${index * 65}ms` }}
                >
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#102038] text-sm font-black text-white">
                    {number}
                  </span>
                  <div>
                    <h3 className="text-sm font-extrabold text-[#102038] sm:text-base">{title}</h3>
                    <p className="mt-1.5 text-sm leading-6 text-slate-600">{description}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="landing-watermark landing-watermark--pricing scroll-mt-24 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <div className="mx-auto max-w-2xl text-center" data-landing-reveal>
              <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-[#E50914]">Plans and pricing</p>
              <h2 className="mt-3 text-3xl font-black tracking-tight text-[#102038] sm:text-4xl">
                Clear plans for your collections operation.
              </h2>
              <p className="mt-4 text-sm leading-6 text-slate-600">
                Choose from the official AURON COLLECT plans. Enterprise pricing is tailored through Contact Sales.
              </p>
            </div>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {plans.map(({ name, price, description }, index) => (
                <article
                  key={name}
                  data-landing-reveal
                  data-auron-spotlight
                  className={`landing-pricing-card relative flex min-h-56 flex-col rounded-2xl border p-6 ${
                    index === 1
                      ? "landing-pricing-card--featured border-[#E50914] bg-[#102038] text-white shadow-xl shadow-slate-900/10"
                      : "border-slate-200 bg-white text-[#102038] shadow-sm"
                  }`}
                  style={{ "--landing-reveal-delay": `${index * 55}ms` }}
                >
                  <h3 className="text-base font-extrabold">{name}</h3>
                  <p className={`mt-5 text-3xl font-black tracking-tight ${index === 1 ? "text-white" : "text-[#102038]"}`}>
                    {price}
                  </p>
                  <p className={`mt-1 text-xs font-medium ${index === 1 ? "text-slate-300" : "text-slate-500"}`}>
                    {description}
                  </p>
                  <a
                    href={name === "Enterprise" ? "#contact" : businessSignupHref}
                    className={`landing-cta mt-auto inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-extrabold transition ${
                      index === 1
                        ? "bg-[#E50914] text-white hover:bg-[#bd0710]"
                        : "border border-slate-300 text-[#102038] hover:border-[#E50914] hover:text-[#E50914]"
                    }`}
                  >
                    {name === "Enterprise" ? "Contact Sales" : "Business Sign Up"}
                    {name === "Enterprise" && <ArrowRight className="h-3.5 w-3.5" />}
                  </a>
                </article>
              ))}
            </div>
            <p className="mt-5 text-center text-xs text-slate-500">
              Starter ₹999/month · Growth ₹2,499/month · Business ₹5,999/month · Enterprise custom pricing
            </p>
          </div>
        </section>

        <section id="contact" className="scroll-mt-24 px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8">
          <div className="landing-contact-card mx-auto max-w-7xl overflow-hidden rounded-3xl bg-[#102038] px-6 py-10 text-white sm:px-10 sm:py-12 lg:px-14" data-landing-reveal>
            <div className="relative z-10 grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
              <div className="max-w-2xl">
                <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-red-300">Enterprise · Contact Sales</p>
                <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
                  Let’s talk about your collections workflow.
                </h2>
                <p className="mt-4 text-sm leading-7 text-slate-300">
                  Contact Alpha Auron to discuss custom Enterprise pricing and a rollout that fits your organisation.
                </p>
              </div>
              <a
                href="https://alphaauron.com"
                target="_blank"
                rel="noreferrer"
                className="landing-cta inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-extrabold text-[#102038] transition hover:bg-slate-100"
              >
                Contact Alpha Auron <ArrowRight className="h-4 w-4" />
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer border-t border-slate-200 bg-slate-50 px-4 py-9 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <a href="/" className="landing-footer-brand flex items-center gap-3" aria-label="AURON COLLECT home">
            <img src="/auron-logo.png" alt="" className="h-9 w-9 object-contain" />
            <span>
              <span className="block text-xs font-black tracking-[0.12em] text-[#102038]">AURON COLLECT</span>
              <span className="mt-1 block text-[10px] text-slate-500">by Alpha Auron Private Limited</span>
            </span>
          </a>
          <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-5 gap-y-2 text-xs font-semibold text-slate-600">
            <a href="/?view=business-login" className="landing-footer-link hover:text-[#E50914]">Business Login</a>
            <a href="/?view=business-signup" className="landing-footer-link hover:text-[#E50914]">Business Sign Up</a>
            <a href="/?view=customer-login" className="landing-footer-link hover:text-[#E50914]">Customer Login</a>
            <a href="/?view=admin-login" className="landing-footer-link hover:text-[#E50914]">Alpha Auron Admin Login</a>
          </nav>
        </div>
        <div className="mx-auto mt-7 max-w-7xl border-t border-slate-200 pt-5 text-[11px] text-slate-500">
          © {currentYear} Alpha Auron Private Limited. All rights reserved.
        </div>
      </footer>
      </div>
    </>
  );
}

