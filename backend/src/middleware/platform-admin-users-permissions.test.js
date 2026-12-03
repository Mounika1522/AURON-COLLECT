import assert from "node:assert/strict";
import test from "node:test";
import { requirePlatformAdminPermission } from "./platform-admin-auth.middleware.js";

const invoke = (middleware, platformAdmin) => {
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
  middleware({ platformAdmin }, response, () => {
    result.next = true;
  });
  return result;
};

test("business-user reads require completed MFA and users.read", () => {
  assert.equal(
    invoke(
      requirePlatformAdminPermission("users.read"),
      { role: "AUDITOR", permissions: ["users.read"], mfaVerifiedAt: null },
    ).status,
    401,
  );
  assert.equal(
    invoke(
      requirePlatformAdminPermission("users.read"),
      { role: "AUDITOR", permissions: [], mfaVerifiedAt: new Date() },
    ).status,
    403,
  );
  assert.equal(
    invoke(
      requirePlatformAdminPermission("users.read"),
      { role: "AUDITOR", permissions: ["users.read"], mfaVerifiedAt: new Date() },
    ).next,
    true,
  );
});

test("business-user status changes require completed MFA and users.manage", () => {
  assert.equal(
    invoke(
      requirePlatformAdminPermission("users.manage"),
      { role: "AUDITOR", permissions: ["users.manage"], mfaVerifiedAt: null },
    ).status,
    401,
  );
  assert.equal(
    invoke(
      requirePlatformAdminPermission("users.manage"),
      { role: "AUDITOR", permissions: ["users.read"], mfaVerifiedAt: new Date() },
    ).status,
    403,
  );
  assert.equal(
    invoke(
      requirePlatformAdminPermission("users.manage"),
      { role: "AUDITOR", permissions: ["users.manage"], mfaVerifiedAt: new Date() },
    ).next,
    true,
  );
});
