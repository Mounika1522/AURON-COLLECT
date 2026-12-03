export const PLATFORM_ADMIN_MODULES = Object.freeze([
  { id: "dashboard", slug: "dashboard", label: "Dashboard Overview", permission: "dashboard.read" },
  { id: "organisations", slug: "organisations", label: "Organisations", permission: "organisations.read" },
  { id: "users", slug: "users", label: "Business Users", permission: "users.read" },
  { id: "plans", slug: "plans", label: "Subscription Plans", permission: "plans.read" },
  { id: "subscriptions", slug: "subscriptions", label: "Subscriptions", permission: "subscriptions.read" },
  { id: "finance", slug: "finance", label: "Payments & Revenue", permission: "finance.read" },
  { id: "billing", slug: "billing", label: "Billing & Invoices", permission: "finance.read" },
  { id: "reports", slug: "reports", label: "Platform Reports", permission: "reports.read" },
  { id: "audit", slug: "audit", label: "Audit Logs", permission: "audit.read" },
  { id: "notifications", slug: "notifications", label: "Notifications", permission: "notifications.read" },
  { id: "settings", slug: "settings", label: "Platform Settings", permission: "settings.read" },
  { id: "profile", slug: "profile", label: "Admin Profile & Security", permission: "profile.read" },
  { id: "support", slug: "support", label: "Support Management", permission: "support.read" },
]);

export const isPlatformAdminPath = (pathname = "") =>
  pathname === "/platform-admin" || pathname.startsWith("/platform-admin/");

export const getPlatformAdminPath = (moduleId) => {
  const module = PLATFORM_ADMIN_MODULES.find((item) => item.id === moduleId);
  return module ? `/platform-admin/${module.slug}` : null;
};

export const resolvePlatformAdminModule = (pathname = "") => {
  if (pathname === "/platform-admin") {
    return PLATFORM_ADMIN_MODULES[0];
  }

  if (!isPlatformAdminPath(pathname)) {
    return null;
  }

  const slug = pathname.slice("/platform-admin/".length);
  if (!slug || slug.includes("/")) {
    return null;
  }

  return PLATFORM_ADMIN_MODULES.find((item) => item.slug === slug) || null;
};

export const canViewPlatformAdminModule = (admin, moduleId) => {
  const module = PLATFORM_ADMIN_MODULES.find((item) => item.id === moduleId);
  if (!module || !admin) return false;
  if (String(admin.role || "").trim().toUpperCase() === "PLATFORM_ADMIN") {
    return true;
  }
  return Array.isArray(admin.permissions) && admin.permissions.includes(module.permission);
};
