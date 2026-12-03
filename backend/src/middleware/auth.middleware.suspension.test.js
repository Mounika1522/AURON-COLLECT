import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import test from "node:test";
import { createAuthMiddleware } from "./auth.middleware.js";

const invoke = async (middleware, token) => {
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
  await middleware(
    { headers: { cookie: `auron_staff_session=${token}` } },
    response,
    () => {
      result.next = true;
    },
  );
  return result;
};

test("existing staff sessions are denied when their organisation is suspended", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const secret = "staff-suspension-middleware-test-secret";
  process.env.JWT_SECRET = secret;
  let query;
  const middleware = createAuthMiddleware({
    user: {
      findFirst: async (args) => {
        query = args;
        return {
          id: "staff-a",
          name: "Staff A",
          email: "staff-a@example.test",
          role: "ADMIN",
          organisationId: "org-a",
          isActive: true,
          sessionVersion: 4,
          organisation: { status: "SUSPENDED" },
        };
      },
    },
  });
  const token = jwt.sign({
    userId: "staff-a",
    organisationId: "org-a",
    sessionVersion: 4,
  }, secret, { expiresIn: "1h" });

  try {
    const result = await invoke(middleware, token);
    assert.equal(result.status, 403);
    assert.equal(result.body.code, "ORGANISATION_SUSPENDED");
    assert.equal(result.next, false);
    assert.deepEqual(query.where, {
      id: "staff-a",
      organisationId: "org-a",
    });
    assert.equal(query.select.isActive, true);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("active organisation staff sessions retain their tenant identity", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const secret = "active-staff-middleware-test-secret";
  process.env.JWT_SECRET = secret;
  const middleware = createAuthMiddleware({
    user: {
      findFirst: async () => ({
        id: "staff-a",
        name: "Staff A",
        email: "staff-a@example.test",
        role: "ADMIN",
        organisationId: "org-a",
        isActive: true,
        sessionVersion: 4,
        organisation: { status: "ACTIVE" },
      }),
    },
  });
  const token = jwt.sign({
    userId: "staff-a",
    organisationId: "org-a",
    sessionVersion: 4,
  }, secret, { expiresIn: "1h" });

  try {
    const result = await invoke(middleware, token);
    assert.equal(result.next, true);
    assert.equal(result.status, null);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test("inactive business users cannot use an otherwise valid staff session", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const secret = "inactive-staff-middleware-test-secret";
  process.env.JWT_SECRET = secret;
  const middleware = createAuthMiddleware({
    user: {
      findFirst: async () => ({
        id: "staff-a",
        name: "Staff A",
        email: "staff-a@example.test",
        role: "OWNER",
        organisationId: "org-a",
        isActive: false,
        sessionVersion: 4,
        organisation: { status: "ACTIVE" },
      }),
    },
  });
  const token = jwt.sign({
    userId: "staff-a",
    organisationId: "org-a",
    sessionVersion: 4,
  }, secret, { expiresIn: "1h" });

  try {
    const result = await invoke(middleware, token);
    assert.equal(result.status, 401);
    assert.equal(result.body.message, "User account not found or access revoked");
    assert.equal(result.next, false);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
