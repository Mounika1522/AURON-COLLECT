import assert from "node:assert/strict";
import test from "node:test";
import {
  canViewPlatformAdminModule,
  getPlatformAdminPath,
  isPlatformAdminPath,
  PLATFORM_ADMIN_MODULES,
  resolvePlatformAdminModule,
} from "./platform-admin-navigation.js";
import { resolvePublicRoute } from "./public-navigation.js";

test("the Platform Admin sidebar exposes the thirteen approved modules", () => {
  assert.deepEqual(
    PLATFORM_ADMIN_MODULES.map(({ id }) => id),
    [
      "dashboard",
      "organisations",
      "users",
      "plans",
      "subscriptions",
      "finance",
      "billing",
      "reports",
      "audit",
      "notifications",
      "settings",
      "profile",
      "support",
    ],
  );
  assert.equal(new Set(PLATFORM_ADMIN_MODULES.map(({ slug }) => slug)).size, 13);
});

test("all Platform Admin paths resolve inside the guarded admin route", () => {
  assert.equal(resolvePublicRoute({ pathname: "/platform-admin" }).page, "admin-auth");
  assert.equal(resolvePlatformAdminModule("/platform-admin")?.id, "dashboard");

  for (const module of PLATFORM_ADMIN_MODULES) {
    const path = getPlatformAdminPath(module.id);
    assert.equal(isPlatformAdminPath(path), true);
    assert.equal(resolvePlatformAdminModule(path)?.id, module.id);
    assert.equal(resolvePublicRoute({ pathname: path }).page, "admin-auth");
  }

  assert.equal(isPlatformAdminPath("/platform-adminish"), false);
  assert.equal(resolvePlatformAdminModule("/platform-admin/unknown"), null);
});

test("module navigation respects the authenticated Platform Admin grants", () => {
  assert.equal(
    canViewPlatformAdminModule({ role: "PLATFORM_ADMIN" }, "finance"),
    true,
  );
  assert.equal(
    canViewPlatformAdminModule(
      { role: "ANALYST", permissions: ["reports.read"] },
      "reports",
    ),
    true,
  );
  assert.equal(
    canViewPlatformAdminModule(
      { role: "ANALYST", permissions: ["reports.read"] },
      "finance",
    ),
    false,
  );
  assert.equal(canViewPlatformAdminModule(null, "dashboard"), false);
  assert.equal(
    canViewPlatformAdminModule(
      { role: "SUPPORT_AGENT", permissions: ["support.read"] },
      "support",
    ),
    true,
  );
  assert.equal(
    canViewPlatformAdminModule(
      { role: "SUPPORT_AGENT", permissions: ["support.manage"] },
      "support",
    ),
    false,
  );
});
