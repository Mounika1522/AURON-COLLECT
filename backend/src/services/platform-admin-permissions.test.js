import assert from "node:assert/strict";
import test from "node:test";
import {
  getPlatformAdminPermissions,
  hasPlatformAdminPermission,
  PLATFORM_ADMIN_PERMISSIONS,
} from "./platform-admin-permissions.js";

test("the centralized permission catalog contains every approved permission", () => {
  assert.deepEqual(PLATFORM_ADMIN_PERMISSIONS, [
    "dashboard.read",
    "organisations.read",
    "organisations.manage",
    "users.read",
    "users.manage",
    "plans.read",
    "plans.manage",
    "subscriptions.read",
    "subscriptions.manage",
    "finance.read",
    "reports.read",
    "audit.read",
    "notifications.read",
    "notifications.manage",
    "settings.read",
    "settings.manage",
    "profile.read",
    "security.manage",
    "support.read",
    "support.manage",
  ]);
});

test("the explicit PLATFORM_ADMIN role maps to the complete permission catalog", () => {
  assert.deepEqual(
    getPlatformAdminPermissions({ role: "PLATFORM_ADMIN", permissions: [] }),
    [...PLATFORM_ADMIN_PERMISSIONS],
  );
  assert.equal(
    hasPlatformAdminPermission(
      { role: "PLATFORM_ADMIN", permissions: [] },
      "organisations.manage",
    ),
    true,
  );
});

test("scoped administrators receive only recognized, explicitly granted permissions", () => {
  const admin = {
    role: "AUDITOR",
    permissions: [
      "audit.read",
      "reports.read",
      "plans.manage",
      "admin:*",
      "unknown.permission",
      "audit.read",
    ],
  };

  assert.deepEqual(getPlatformAdminPermissions(admin), [
    "audit.read",
    "reports.read",
    "plans.manage",
  ]);
  assert.equal(hasPlatformAdminPermission(admin, "audit.read"), true);
  assert.equal(hasPlatformAdminPermission(admin, "settings.manage"), false);
  assert.equal(hasPlatformAdminPermission(admin, "unknown.permission"), false);
});

test("missing, malformed, and ungranted permissions deny access by default", () => {
  assert.deepEqual(getPlatformAdminPermissions(null), []);
  assert.deepEqual(getPlatformAdminPermissions({ role: "UNKNOWN", permissions: "*" }), []);
  assert.equal(hasPlatformAdminPermission(null, "dashboard.read"), false);
  assert.equal(
    hasPlatformAdminPermission(
      { role: "UNKNOWN", permissions: ["dashboard.read"] },
      "unknown.permission",
    ),
    false,
  );
});
