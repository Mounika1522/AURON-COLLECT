export const PLATFORM_ADMIN_PERMISSIONS = Object.freeze([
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

const permissionSet = new Set(PLATFORM_ADMIN_PERMISSIONS);
const fullAccessPermissions = Object.freeze([...PLATFORM_ADMIN_PERMISSIONS]);

export const getPlatformAdminPermissions = (admin) => {
  if (!admin || typeof admin !== "object") return [];
  if (String(admin.role || "").trim().toUpperCase() === "PLATFORM_ADMIN") {
    return [...fullAccessPermissions];
  }
  if (!Array.isArray(admin.permissions)) return [];

  return [...new Set(
    admin.permissions.filter(
      (permission) =>
        typeof permission === "string" && permissionSet.has(permission),
    ),
  )];
};

export const hasPlatformAdminPermission = (admin, permission) =>
  permissionSet.has(permission) &&
  getPlatformAdminPermissions(admin).includes(permission);
