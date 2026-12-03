import assert from "node:assert/strict";
import React from "react";
import { after, afterEach, before, test } from "node:test";
import { JSDOM } from "jsdom";
import reactPlugin from "@vitejs/plugin-react";
import { createServer } from "vite";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/platform-admin/profile",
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

const { cleanup, fireEvent, render, screen } =
  await import("@testing-library/react");

let vite;
let PlatformAdminProfile;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [reactPlugin()],
    root: process.cwd(),
    appType: "custom",
    server: { middlewareMode: true, hmr: false },
  });
  ({ default: PlatformAdminProfile } = await vite.ssrLoadModule(
    "/src/components/PlatformAdminProfile.jsx",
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

const profile = {
  id: "profile-1",
  displayName: "Admin User",
  email: "admin@example.test",
  role: "PLATFORM_ADMIN",
  accountStatus: "ACTIVE",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  lastLoginAt: "2026-12-03T08:00:00.000Z",
  mfaEnabled: true,
  profileImageSupported: false,
  emailEditable: false,
  roleEditable: false,
};

const security = {
  accountStatus: "ACTIVE",
  mfa: { mandatory: true, enrolled: true },
  password: {
    status: "SET",
    algorithm: "bcrypt",
    workFactor: 12,
    policy: { minimumCharacters: 12, maximumUtf8Bytes: 72, requiredCharacterClasses: 3 },
  },
  recoveryCodes: { remaining: 7 },
  currentSession: {
    active: true,
    createdAt: "2026-12-03T08:00:00.000Z",
    expiresAt: "2026-12-03T08:15:00.000Z",
  },
  otherActiveSessions: 1,
  deviceInformationTracked: false,
  loginAttemptHistoryTracked: false,
};

const baseSessions = [
  {
    sessionRef: "current-session",
    current: true,
    createdAt: "2026-12-03T08:00:00.000Z",
    expiresAt: "2026-12-03T08:15:00.000Z",
    lastActivityAt: "2026-12-03T08:05:00.000Z",
  },
  {
    sessionRef: "other-session",
    current: false,
    createdAt: "2026-12-02T08:00:00.000Z",
    expiresAt: "2026-12-02T08:15:00.000Z",
    lastActivityAt: "2026-12-02T08:05:00.000Z",
  },
];

const recoveryCodes = [
  "AAAABBBB-CCCCDDDD-EEEEFFFF-11112222",
  "33334444-55556666-77778888-9999AAAA",
];

const pathFromUrl = (url) => {
  const value = String(url);
  return value.slice(value.indexOf("/api/"));
};

const mockApi = (requests, { failProfile = false } = {}) => async (url, options = {}) => {
  const path = pathFromUrl(url);
  const method = options.method || "GET";
  requests.push({ path, method, body: options.body ? JSON.parse(options.body) : null });
  if (path === "/api/platform-admin/profile" && method === "GET") {
    return failProfile ? errorResponse("Profile unavailable.") : successResponse({ success: true, profile });
  }
  if (path === "/api/platform-admin/profile" && method === "PATCH") {
    const updated = { ...profile, displayName: JSON.parse(options.body).displayName };
    return successResponse({ success: true, profile: updated, message: "Profile updated." });
  }
  if (path === "/api/platform-admin/profile/security") {
    return successResponse({ success: true, security });
  }
  if (path === "/api/platform-admin/profile/sessions") {
    return successResponse({ success: true, sessions: baseSessions, deviceInformationTracked: false });
  }
  if (path === "/api/platform-admin/profile/activity") {
    return successResponse({
      success: true,
      activity: [],
      loginAttemptHistoryAvailable: false,
      unavailableEvents: ["successful logins", "failed login attempts", "MFA verification events"],
    });
  }
  if (path === "/api/platform-admin/profile/password") {
    return successResponse({ success: true, requiresReauthentication: true, message: "Password changed. Sign in again." });
  }
  if (path === "/api/platform-admin/profile/mfa/re-enrollment/start") {
    return successResponse({
      success: true,
      qrCodeDataUrl: "data:image/png;base64,qr",
      manualEntryKey: "JBSWY3DPEHPK3PXP",
    });
  }
  if (path === "/api/platform-admin/profile/mfa/re-enrollment/verify") {
    return successResponse({ success: true, recoveryCodes, message: "Authenticator updated." });
  }
  if (path === "/api/platform-admin/profile/mfa/re-enrollment/cancel") {
    return successResponse({ success: true });
  }
  if (path === "/api/platform-admin/auth/mfa/recovery-codes/regenerate") {
    return successResponse({ success: true, recoveryCodes });
  }
  if (path === "/api/platform-admin/profile/sessions/revoke-others") {
    return successResponse({ success: true, revokedCount: 1, message: "Other sessions were revoked." });
  }
  return errorResponse(`Unexpected request: ${method} ${path}`);
};

const renderProfile = (props = {}) =>
  render(React.createElement(PlatformAdminProfile, { darkMode: true, ...props }));

test("shows persisted profile and honestly reports unavailable authentication history", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockApi(requests);
  try {
    renderProfile();
    await screen.findByDisplayValue("Admin User");
    assert.ok(screen.getByText("admin@example.test"));
    fireEvent.click(screen.getByRole("tab", { name: /Security Activity/ }));
    assert.ok(screen.getByText(/Historical successful logins, failed attempts and MFA verification events are not persisted/));
    assert.ok(screen.getByText("No persisted profile security events yet"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("saves only the supported display name field", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockApi(requests);
  try {
    renderProfile();
    await screen.findByDisplayValue("Admin User");
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Updated Admin" } });
    fireEvent.click(screen.getByRole("button", { name: /Save display name/ }));
    await screen.findByText("Profile updated.");
    const update = requests.find((entry) => entry.path === "/api/platform-admin/profile" && entry.method === "PATCH");
    assert.deepEqual(update.body, { displayName: "Updated Admin" });
    assert.equal(screen.getByText("admin@example.test").tagName, "P");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("password changes use the current-password workflow and require a fresh sign-in", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  const onLogout = async () => {};
  globalThis.fetch = mockApi(requests);
  try {
    renderProfile({ onLogout });
    await screen.findByDisplayValue("Admin User");
    fireEvent.click(screen.getByRole("tab", { name: /Password & Authentication/ }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "Current-Password-1!" } });
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "New-Strong-Password-12!" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "New-Strong-Password-12!" } });
    fireEvent.click(screen.getByRole("button", { name: /Change password/ }));
    await screen.findByText("Password changed. Sign in again.");
    const change = requests.find((entry) => entry.path === "/api/platform-admin/profile/password");
    assert.equal(change.body.currentPassword, "Current-Password-1!");
    assert.equal(change.body.newPassword, "New-Strong-Password-12!");
    assert.ok(screen.getByRole("button", { name: "Continue to sign in" }));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MFA replacement is verified before completion and recovery codes require acknowledgement", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockApi(requests);
  try {
    renderProfile();
    await screen.findByDisplayValue("Admin User");
    fireEvent.click(screen.getByRole("tab", { name: /Multi-Factor Authentication/ }));
    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "Current-Password-1!" } });
    fireEvent.change(screen.getByLabelText("Current authenticator code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /Configure new authenticator/ }));
    await screen.findByAltText("QR code for the new Platform Admin authenticator");
    assert.ok(screen.getByText("JBSWY3DPEHPK3PXP"));
    fireEvent.change(screen.getByLabelText("Code from the new authenticator"), { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: /Verify and replace/ }));
    await screen.findByText("Authenticator updated.");
    assert.ok(screen.getByText(recoveryCodes[0]));
    assert.equal(requests.some((entry) => entry.path === "/api/platform-admin/profile/mfa/re-enrollment/verify"), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("session revocation requires confirmation and a fresh authenticator code", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = mockApi(requests);
  try {
    renderProfile();
    await screen.findByDisplayValue("Admin User");
    fireEvent.click(screen.getByRole("tab", { name: /Session Security/ }));
    await screen.findByText("Active session 1");
    fireEvent.click(screen.getByRole("button", { name: "Revoke other sessions" }));
    fireEvent.change(screen.getByLabelText("Authenticator code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm revocation" }));
    await screen.findByText("Other sessions were revoked.");
    const revoke = requests.find((entry) => entry.path === "/api/platform-admin/profile/sessions/revoke-others");
    assert.deepEqual(revoke.body, { totpCode: "123456" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("profile API failures are visible with a retry action", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockApi([], { failProfile: true });
  try {
    renderProfile();
    await screen.findByText("Profile unavailable.");
    assert.ok(screen.getByRole("button", { name: "Retry" }));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
