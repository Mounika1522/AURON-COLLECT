export const STAFF_AUTH_COOKIE = "auron_staff_session";
export const CUSTOMER_AUTH_COOKIE = "auron_customer_session";
export const PLATFORM_ADMIN_AUTH_COOKIE = "auron_platform_admin_session";

const cookieOptions = () => ({
  httpOnly: true,
  secure:
    process.env.NODE_ENV !== "development" &&
    process.env.NODE_ENV !== "test",
  sameSite: "lax",
  path: "/api"
});

const platformAdminCookieOptions = () => ({
  httpOnly: true,
  secure:
    process.env.NODE_ENV !== "development" &&
    process.env.NODE_ENV !== "test",
  sameSite: "strict",
  path: "/api/platform-admin",
  maxAge: 15 * 60 * 1000
});

export const setStaffAuthCookie = (res, token) =>
  res.cookie(STAFF_AUTH_COOKIE, token, cookieOptions());

export const setCustomerAuthCookie = (res, token) =>
  res.cookie(CUSTOMER_AUTH_COOKIE, token, cookieOptions());

export const clearStaffAuthCookie = (res) =>
  res.clearCookie(STAFF_AUTH_COOKIE, cookieOptions());

export const clearCustomerAuthCookie = (res) =>
  res.clearCookie(CUSTOMER_AUTH_COOKIE, cookieOptions());

export const setPlatformAdminAuthCookie = (res, token) =>
  res.cookie(PLATFORM_ADMIN_AUTH_COOKIE, token, platformAdminCookieOptions());

export const clearPlatformAdminAuthCookie = (res) =>
  res.clearCookie(PLATFORM_ADMIN_AUTH_COOKIE, platformAdminCookieOptions());

export const getRequestCookie = (req, name) => {
  const cookies = req.headers.cookie || "";
  const entry = cookies
    .split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${name}=`));

  return entry ? entry.slice(name.length + 1) : null;
};

export const createCookieOriginGuard = (allowedOrigins) =>
  (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      return next();
    }

    const origin = req.get("origin");
    const hasSessionCookie = Boolean(
      getRequestCookie(req, STAFF_AUTH_COOKIE) ||
      getRequestCookie(req, CUSTOMER_AUTH_COOKIE) ||
      getRequestCookie(req, PLATFORM_ADMIN_AUTH_COOKIE)
    );

    if (
      (origin && !allowedOrigins.includes(origin)) ||
      (!origin && hasSessionCookie)
    ) {
      return res.status(403).json({
        success: false,
        message: "Request origin is not allowed."
      });
    }

    return next();
  };
