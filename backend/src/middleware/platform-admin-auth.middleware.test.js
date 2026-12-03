import assert from "node:assert/strict";
import test from "node:test";
import {
  rejectAuthorizationHeader,
  requirePlatformAdminPermission,
} from "./platform-admin-auth.middleware.js";

const invoke = (middleware, request = {}) => {
  const result = { status: null, body: null, next: false };
  const response = {
    status(status) {
      result.status = status;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    },
  };
  middleware(request, response, () => {
    result.next = true;
  });
  return result;
};

test("platform permission middleware denies missing MFA and ungranted permissions", () => {
  const missingMfa = invoke(
    requirePlatformAdminPermission("organisations.read"),
    { platformAdmin: { role: "AUDITOR", permissions: [], mfaVerifiedAt: null } },
  );
  assert.equal(missingMfa.status, 401);

  const missingPermission = invoke(
    requirePlatformAdminPermission("organisations.read"),
    { platformAdmin: { role: "AUDITOR", permissions: [], mfaVerifiedAt: new Date() } },
  );
  assert.equal(missingPermission.status, 403);
});

test("platform permission middleware accepts an explicitly granted permission", () => {
  const result = invoke(
    requirePlatformAdminPermission("organisations.read"),
    {
      platformAdmin: {
        role: "AUDITOR",
        permissions: ["organisations.read"],
        mfaVerifiedAt: new Date(),
      },
    },
  );
  assert.equal(result.next, true);
  assert.equal(result.status, null);
});

test("organisation detail and lifecycle permissions are independently denied by default", () => {
  for (const permission of [
    "dashboard.read",
    "organisations.read",
    "organisations.manage",
    "users.read",
    "subscriptions.read",
    "audit.read",
  ]) {
    const denied = invoke(
      requirePlatformAdminPermission(permission),
      {
        platformAdmin: {
          role: "AUDITOR",
          permissions: [],
          mfaVerifiedAt: new Date(),
        },
      },
    );
    assert.equal(denied.status, 403, `${permission} must be granted explicitly`);

    const allowed = invoke(
      requirePlatformAdminPermission(permission),
      {
        platformAdmin: {
          role: "AUDITOR",
          permissions: [permission],
          mfaVerifiedAt: new Date(),
        },
      },
    );
    assert.equal(allowed.next, true, `${permission} should be accepted when granted`);
  }
});

test("platform routes reject all Authorization headers instead of accepting Bearer tokens", () => {
  const rejected = invoke(rejectAuthorizationHeader, {
    headers: { authorization: "Bearer arbitrary-token" },
  });
  assert.equal(rejected.status, 401);

  const allowed = invoke(rejectAuthorizationHeader, { headers: {} });
  assert.equal(allowed.next, true);
});
