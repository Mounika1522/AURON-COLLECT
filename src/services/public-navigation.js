import { isPlatformAdminPath } from "./platform-admin-navigation.js";

export const resolvePublicRoute = ({
  search = "",
  staffResetToken = "",
  pathname = "",
} = {}) => {
  const params = new URLSearchParams(search);
  const view = params.get("view");

  if (isPlatformAdminPath(pathname)) {
    return { page: "admin-auth", authTab: "staff" };
  }

  if (view === "admin-login") {
    return { page: "admin-auth", authTab: "staff" };
  }

  if (staffResetToken) {
    return { page: "auth", authTab: "staff" };
  }

  if (
    view === "customer-login" ||
    params.has("customerReset") ||
    params.has("customerPortal")
  ) {
    return { page: "auth", authTab: "customer" };
  }

  if (view === "business-signup") {
    return { page: "auth", authTab: "register" };
  }

  if (view === "business-login") {
    return { page: "auth", authTab: "staff" };
  }

  return { page: "landing", authTab: "staff" };
};
