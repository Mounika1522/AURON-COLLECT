import assert from "node:assert/strict";
import test from "node:test";
import { resolvePublicRoute } from "./public-navigation.js";

test("the public root opens the landing page without authentication", () => {
  assert.deepEqual(resolvePublicRoute(), {
    page: "landing",
    authTab: "staff"
  });
});

test("business entry points open the existing staff login and registration forms", () => {
  assert.deepEqual(resolvePublicRoute({ search: "?view=business-login" }), {
    page: "auth",
    authTab: "staff"
  });
  assert.deepEqual(resolvePublicRoute({ search: "?view=business-signup" }), {
    page: "auth",
    authTab: "register"
  });
});

test("customer login and emailed portal links open existing customer authentication", () => {
  for (const search of [
    "?view=customer-login",
    "?customerPortal=1",
    "?customerReset=reset-token"
  ]) {
    assert.deepEqual(resolvePublicRoute({ search }), {
      page: "auth",
      authTab: "customer"
    });
  }
});

test("admin login opens its independent authentication page", () => {
  assert.deepEqual(
    resolvePublicRoute({ search: "?view=admin-login&customerPortal=1" }),
    { page: "admin-auth", authTab: "staff" }
  );
});

test("staff password reset links continue to open the existing staff authentication flow", () => {
  assert.deepEqual(
    resolvePublicRoute({ search: "?view=business-signup", staffResetToken: "reset-token" }),
    { page: "auth", authTab: "staff" }
  );
});
