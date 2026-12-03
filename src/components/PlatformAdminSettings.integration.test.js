import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/settings",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: dom.window.navigator,
});

const { cleanup, fireEvent, render, screen, waitFor } =
  await import("@testing-library/react");

let vite;
let PlatformAdminSettings;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminSettings } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminSettings.jsx",
  ));
});

after(async () => {
  await vite.close();
  dom.window.close();
});

afterEach(() => cleanup());

const successResponse = (payload) => ({
  ok: true,
  status: 200,
  json: async () => payload,
});

const errorResponse = (message) => ({
  ok: false,
  status: 500,
  json: async () => ({ success: false, message }),
});

const makeSettings = (overrides = {}) => ({
  success: true,
  settings: {
    platformInformation: {
      companyName: "Alpha Auron Private Limited",
      productName: "AURON COLLECT",
      companyAddress: null,
      officialContactEmail: null,
      officialContactPhone: null,
      website: null,
      logoUrl: "/auron-logo.png",
      tagline: "Track Every Invoice. Follow Up Smarter. Collect Faster.",
      footerText: "Alpha Auron · AURON COLLECT",
    },
    branding: {
      primaryColor: "#E50914",
      secondaryColor: "#94A3B8",
      platformTheme: "dark",
      logoUploadSupported: false,
    },
    applicationPreferences: {
      defaultTimezone: "Asia/Kolkata",
      dateFormat: null,
      numberFormat: null,
      defaultCurrency: "INR",
      defaultLanguage: "English",
      currencyEditable: false,
      languageEditable: false,
    },
    updatedAt: null,
  },
  capabilities: {
    maintenanceModeSupported: false,
    systemFeatureFlagsSupported: false,
    globalLogoUploadSupported: false,
    companyInformationEditable: true,
    platformPreferencesEditable: true,
  },
  ...overrides,
});

const securityPayload = {
  success: true,
  security: {
    mfa: { mandatory: true, enforcedForSessions: true },
    session: { absoluteLifetimeMinutes: 15, mfaEnrollmentLifetimeMinutes: 10 },
    loginSecurity: {
      failedAttemptsBeforeLockout: 5,
      lockoutMinutes: 15,
      authenticationRateLimit: { requests: 10, windowMinutes: 15 },
      mfaRateLimit: { requests: 10, windowMinutes: 15 },
    },
    passwordSecurity: {
      hashAlgorithm: "bcrypt",
      hashWorkFactor: 12,
      bootstrapPolicy: {
        minimumCharacters: 12,
        maximumUtf8Bytes: 72,
        requiredCharacterClasses: 3,
        availableCharacterClasses: 4,
      },
    },
    accountSecurity: {
      activeAdministrators: 2,
      activeAdministratorsWithMfa: 2,
      activeAdministratorsWithoutMfa: 0,
    },
    editableHere: false,
  },
};

const emailPayload = {
  success: true,
  email: {
    provider: "SMTP",
    host: "smtp.gmail.com",
    port: 587,
    senderDisplayName: "AURON COLLECT",
    senderEmail: "billing@example.test",
    configurationStatus: "VALID",
    missingConfigurationVariables: [],
    productionEmailAvailable: true,
    transportSecurity: "TLS 1.2 or newer",
    channel: "EMAIL",
    editableHere: false,
    secretValuesReturned: false,
  },
};

const subscriptionPayload = {
  success: true,
  subscription: {
    plans: [
      { id: "starter", code: "STARTER", name: "Starter", monthlyPrice: "999.00", yearlyPrice: null, currency: "INR", active: true, pricingStatus: "APPROVED" },
      { id: "growth", code: "GROWTH", name: "Growth", monthlyPrice: "2499.00", yearlyPrice: null, currency: "INR", active: true, pricingStatus: "APPROVED" },
      { id: "business", code: "BUSINESS", name: "Business", monthlyPrice: "5999.00", yearlyPrice: null, currency: "INR", active: true, pricingStatus: "APPROVED" },
      { id: null, code: "ENTERPRISE", name: "Enterprise", monthlyPrice: null, yearlyPrice: null, currency: "INR", active: false, pricingStatus: "NOT_PERSISTED" },
    ],
    supportedBillingCurrencies: ["INR"],
    supportedBillingCycles: ["MONTHLY"],
    renewal: { enabled: true, maxAttempts: 3, retryDelayDays: 3 },
    trialConfiguration: {
      perSubscriptionTrialDatesSupported: true,
      centralTrialPolicyConfigured: false,
    },
    editableHere: false,
  },
};

const requestPath = (url) => {
  const value = String(url);
  return value.slice(value.indexOf("/api/"));
};

const mockApi = (requests = [], { failInitialSettings = false } = {}) => async (url, options = {}) => {
  const path = requestPath(url);
  requests.push({ path, method: options.method || "GET", body: options.body });
  if (path === "/api/platform-admin/settings") {
    return successResponse(makeSettings());
  }
  if (path === "/api/platform-admin/settings/security") return successResponse(securityPayload);
  if (path === "/api/platform-admin/settings/email") return successResponse(emailPayload);
  if (path === "/api/platform-admin/settings/subscriptions") return successResponse(subscriptionPayload);
  if (path === "/api/platform-admin/settings/platform-information") {
    if (failInitialSettings) return errorResponse("Settings update unavailable.");
    const body = JSON.parse(options.body);
    const { primaryColor, secondaryColor, platformTheme, ...informationPatch } = body;
    return successResponse({
      success: true,
      message: "Platform settings updated.",
      settings: {
        ...makeSettings().settings,
        platformInformation: {
          ...makeSettings().settings.platformInformation,
          ...informationPatch,
        },
        branding: {
          ...makeSettings().settings.branding,
          ...(primaryColor ? { primaryColor } : {}),
          ...(secondaryColor ? { secondaryColor } : {}),
          ...(platformTheme ? { platformTheme } : {}),
        },
      },
    });
  }
  if (path === "/api/platform-admin/settings/application-preferences") {
    const body = JSON.parse(options.body);
    return successResponse({
      success: true,
      message: "Platform settings updated.",
      settings: {
        ...makeSettings().settings,
        applicationPreferences: {
          ...makeSettings().settings.applicationPreferences,
          ...body,
        },
      },
    });
  }
  return errorResponse("Unknown settings endpoint.");
};

const renderModule = (props = {}) =>
  render(React.createElement(PlatformAdminSettings, { darkMode: true, ...props }));

test("settings load confirmed platform branding, never expose unsupported global controls", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockApi(requests);
  try {
    renderModule();
    await screen.findByDisplayValue("Alpha Auron Private Limited");
    assert.equal(screen.getByDisplayValue("AURON COLLECT").value, "AURON COLLECT");
    assert.equal(requests.length, 4);
    assert.equal(screen.queryByRole("button", { name: /upload logo/i }), null);
    fireEvent.click(screen.getByRole("tab", { name: "Application Settings" }));
    await screen.findByText(/Maintenance mode and system-wide feature flags are not configured/);
    assert.equal(screen.queryByRole("checkbox", { name: /maintenance/i }), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("platform information changes use the authorized PATCH API and report success", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockApi(requests);
  try {
    renderModule();
    await screen.findByDisplayValue("Alpha Auron Private Limited");
    fireEvent.change(screen.getByLabelText("Official contact email"), {
      target: { value: "platform@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByText("Platform settings updated.");
    const patch = requests.find(({ method, path }) =>
      method === "PATCH" && path === "/api/platform-admin/settings/platform-information",
    );
    assert.ok(patch);
    assert.equal(JSON.parse(patch.body).officialContactEmail, "platform@example.test");
    assert.equal(screen.getByDisplayValue("platform@example.test").value, "platform@example.test");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("branding and application preferences are saved separately and persisted theme updates the admin shell", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  let themeCallback;
  globalThis.fetch = mockApi(requests);
  try {
    renderModule({ onThemeChange: (value) => { themeCallback = value; } });
    await screen.findByDisplayValue("Alpha Auron Private Limited");
    assert.equal(themeCallback, true);
    fireEvent.click(screen.getByRole("tab", { name: "Branding & Appearance" }));
    fireEvent.change(screen.getByLabelText("Platform theme preference"), {
      target: { value: "light" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save branding" }));
    await screen.findByText("Platform settings updated.");
    assert.equal(themeCallback, false);

    fireEvent.click(screen.getByRole("tab", { name: "Application Settings" }));
    fireEvent.change(screen.getByLabelText("Platform date format"), {
      target: { value: "YYYY-MM-DD" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => assert.ok(requests.some(({ method, path, body }) =>
      method === "PATCH" &&
      path.endsWith("/application-preferences") &&
      JSON.parse(body).dateFormat === "YYYY-MM-DD",
    )));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("security, email, subscription, and preference sections show read-only persisted configuration", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockApi();
  try {
    renderModule();
    await screen.findByDisplayValue("Alpha Auron Private Limited");
    fireEvent.click(screen.getByRole("tab", { name: "Security Settings" }));
    await screen.findByText("Enforced");
    assert.equal(screen.getByText("5 failures · 15 minutes").textContent.includes("15"), true);

    fireEvent.click(screen.getByRole("tab", { name: "Email Configuration" }));
    await screen.findByText("smtp.gmail.com");
    assert.equal(screen.getByText("billing@example.test").textContent, "billing@example.test");
    assert.equal(document.body.textContent.includes("SMTP_PASS"), false);
    assert.equal(document.body.textContent.includes("smtp-password-secret"), false);
    assert.equal(screen.queryByRole("button", { name: /save email/i }), null);

    fireEvent.click(screen.getByRole("tab", { name: "Subscription Configuration" }));
    await screen.findByText("₹999.00");
    assert.equal(screen.getByText("₹2,499.00").textContent, "₹2,499.00");
    assert.equal(screen.getByText("₹5,999.00").textContent, "₹5,999.00");
    assert.equal(screen.getByText("Custom pricing").textContent, "Custom pricing");

    fireEvent.click(screen.getByRole("tab", { name: "Platform Preferences" }));
    await screen.findByText("English");
    assert.equal(screen.getByText(/does not change existing subscriptions/).textContent.includes("does not change"), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("API failures are visible and retry reloads the settings sections", async () => {
  const originalFetch = globalThis.fetch;
  let shouldFail = true;
  globalThis.fetch = async (url, options) => {
    const path = requestPath(url);
    if (shouldFail && path === "/api/platform-admin/settings") {
      return errorResponse("Settings API unavailable.");
    }
    return mockApi()(url, options);
  };
  try {
    renderModule();
    await screen.findByText("Settings API unavailable.");
    shouldFail = false;
    fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[0]);
    await screen.findByDisplayValue("Alpha Auron Private Limited");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
