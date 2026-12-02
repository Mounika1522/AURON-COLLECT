import assert from "node:assert/strict";
import test from "node:test";
import {
  clearCustomerAuthCookie,
  clearPlatformAdminAuthCookie,
  createCookieOriginGuard,
  getRequestCookie,
  setPlatformAdminAuthCookie,
  setStaffAuthCookie
} from "./auth-cookie.service.js";

test("auth cookies are HttpOnly, SameSite Lax, and Secure outside local/test environments", () => {
  const originalEnvironment = process.env.NODE_ENV;
  const calls = [];
  const response = {
    cookie(name, value, options) {
      calls.push({ method: "cookie", name, value, options });
      return this;
    },
    clearCookie(name, options) {
      calls.push({ method: "clearCookie", name, options });
      return this;
    }
  };

  try {
    process.env.NODE_ENV = "production";
    setStaffAuthCookie(response, "staff-jwt");
    clearCustomerAuthCookie(response);
  } finally {
    if (originalEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment;
  }

  assert.deepEqual(calls.map(({ method, name }) => [method, name]), [
    ["cookie", "auron_staff_session"],
    ["clearCookie", "auron_customer_session"]
  ]);
  for (const { options } of calls) {
    assert.equal(options.httpOnly, true);
    assert.equal(options.secure, true);
    assert.equal(options.sameSite, "lax");
    assert.equal(options.path, "/api");
  }
});

test("platform admin cookie is strict, route-scoped, HttpOnly, and Secure in production", () => {
  const originalEnvironment = process.env.NODE_ENV;
  const calls = [];
  const response = {
    cookie(name, value, options) {
      calls.push({ method: "cookie", name, value, options });
      return this;
    },
    clearCookie(name, options) {
      calls.push({ method: "clearCookie", name, options });
      return this;
    }
  };

  try {
    process.env.NODE_ENV = "production";
    setPlatformAdminAuthCookie(response, "platform-jwt");
    clearPlatformAdminAuthCookie(response);
  } finally {
    if (originalEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment;
  }

  assert.deepEqual(calls.map(({ method, name }) => [method, name]), [
    ["cookie", "auron_platform_admin_session"],
    ["clearCookie", "auron_platform_admin_session"]
  ]);
  for (const { options } of calls) {
    assert.equal(options.httpOnly, true);
    assert.equal(options.secure, true);
    assert.equal(options.sameSite, "strict");
    assert.equal(options.path, "/api/platform-admin");
    assert.equal(options.maxAge, 15 * 60 * 1000);
  }
});

test("auth cookie parsing returns only the named cookie value", () => {
  assert.equal(getRequestCookie({
    headers: { cookie: "theme=dark; auron_staff_session=abc.def; other=value" }
  }, "auron_staff_session"), "abc.def");
  assert.equal(getRequestCookie({ headers: {} }, "auron_staff_session"), null);
});

test("cookie origin guard rejects foreign and origin-less cookie mutations", () => {
  const guard = createCookieOriginGuard(["https://app.example.test"]);
  const invoke = (request) => {
    const result = { status: null, body: null, next: false };
    const response = {
      status(status) {
        result.status = status;
        return this;
      },
      json(body) {
        result.body = body;
        return this;
      }
    };

    guard({
      method: "POST",
      headers: {},
      get(name) {
        return name === "origin" ? request.origin : undefined;
      },
      ...request
    }, response, () => {
      result.next = true;
    });

    return result;
  };

  assert.equal(invoke({
    origin: "https://evil.example",
    headers: {}
  }).status, 403);
  assert.equal(invoke({
    origin: undefined,
    headers: { cookie: "auron_customer_session=customer-jwt" }
  }).status, 403);
  assert.equal(invoke({
    origin: undefined,
    headers: { cookie: "auron_platform_admin_session=platform-jwt" }
  }).status, 403);
  assert.equal(invoke({
    origin: "https://app.example.test",
    headers: { cookie: "auron_customer_session=customer-jwt" }
  }).next, true);
});
