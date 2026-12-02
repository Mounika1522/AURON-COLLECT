import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import test from "node:test";
import prisma from "../config/prisma.js";
import { login, register } from "./auth.controller.js";

const createResponse = () => ({
  statusCode: null,
  body: null,
  cookies: [],
  clearedCookies: [],
  status(statusCode) {
    this.statusCode = statusCode;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
  cookie(name, value, options) {
    this.cookies.push({ name, value, options });
    return this;
  },
  clearCookie(name, options) {
    this.clearedCookies.push({ name, options });
    return this;
  },
});

test("staff login validates fields and rejects bad or inactive accounts without setting cookies", async () => {
  const password = "Staff-Auth-Test-Password-94!";
  const passwordHash = await bcrypt.hash(password, 4);
  const users = new Map([
    ["active@example.com", {
      id: "staff-active",
      name: "Active Staff",
      email: "active@example.com",
      password: passwordHash,
      role: "ADMIN",
      organisationId: "org-test",
      sessionVersion: 0,
      isActive: true,
      organisation: { status: "ACTIVE" },
    }],
    ["inactive@example.com", {
      id: "staff-inactive",
      name: "Inactive Staff",
      email: "inactive@example.com",
      password: passwordHash,
      role: "ADMIN",
      organisationId: "org-test",
      sessionVersion: 0,
      isActive: false,
      organisation: { status: "ACTIVE" },
    }],
    ["suspended@example.com", {
      id: "staff-suspended",
      name: "Suspended Staff",
      email: "suspended@example.com",
      password: passwordHash,
      role: "ADMIN",
      organisationId: "org-suspended",
      sessionVersion: 0,
      isActive: true,
      organisation: { status: "SUSPENDED" },
    }],
  ]);
  const originalFindFirst = prisma.user.findFirst;
  prisma.user.findFirst = async ({ where }) => users.get(where.email) || null;

  const originalJwtSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "staff-login-controller-test-secret";

  const invokeLogin = async (body) => {
    const response = createResponse();
    await login({ body }, response);
    return response;
  };

  try {
    const missingEmail = await invokeLogin({ password });
    assert.equal(missingEmail.statusCode, 400);
    assert.equal(missingEmail.body.message, "Please enter your email.");

    const missingPassword = await invokeLogin({ email: "active@example.com" });
    assert.equal(missingPassword.statusCode, 400);
    assert.equal(missingPassword.body.message, "Please enter your password.");

    const failedResponses = await Promise.all([
      invokeLogin({ email: "active@example.com", password: "wrong-password" }),
      invokeLogin({ email: "missing@example.com", password }),
      invokeLogin({ email: "inactive@example.com", password }),
    ]);

    for (const response of failedResponses) {
      assert.equal(response.statusCode, 401);
      assert.equal(response.body.message, "Invalid email or password.");
      assert.deepEqual(response.cookies, []);
      assert.deepEqual(response.clearedCookies, []);
    }

    const suspendedLogin = await invokeLogin({
      email: "suspended@example.com",
      password,
    });
    assert.equal(suspendedLogin.statusCode, 403);
    assert.equal(suspendedLogin.body.code, "ORGANISATION_SUSPENDED");
    assert.deepEqual(suspendedLogin.cookies, []);

    const successfulLogin = await invokeLogin({
      email: "active@example.com",
      password,
    });

    assert.equal(successfulLogin.statusCode, 200);
    assert.equal(successfulLogin.body.user.id, "staff-active");
    assert.equal(successfulLogin.cookies.length, 1);
    assert.equal(successfulLogin.cookies[0].name, "auron_staff_session");
    assert.equal(Object.hasOwn(successfulLogin.body, "token"), false);
  } finally {
    prisma.user.findFirst = originalFindFirst;
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
  }
});

test("public business registration cannot assign a platform administrator role", async () => {
  const originalFindFirst = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const originalJwtSecret = process.env.JWT_SECRET;
  let createdUser;
  const organisation = { id: "registration-org", name: "Registration Org" };
  prisma.user.findFirst = async () => null;
  prisma.$transaction = async (callback) => callback({
    organisation: {
      create: async () => organisation,
    },
    organisationSettings: {
      create: async () => ({ id: "settings-id" }),
    },
    user: {
      create: async ({ data }) => {
        createdUser = { id: "registered-user", ...data, sessionVersion: 0 };
        return createdUser;
      },
    },
  });
  process.env.JWT_SECRET = "staff-registration-test-secret-with-enough-bytes";

  const response = createResponse();
  try {
    await register({
      body: {
        name: "Business Admin",
        email: "business-admin@example.com",
        password: "Business-Password-58!",
        organisationName: "Registration Org",
        role: "SUPER_ADMIN",
        organisationId: "attacker-controlled-org",
      },
    }, response);
    assert.equal(response.statusCode, 201);
    assert.equal(createdUser.role, "ADMIN");
    assert.equal(createdUser.organisationId, organisation.id);
  } finally {
    prisma.user.findFirst = originalFindFirst;
    prisma.$transaction = originalTransaction;
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
  }
});
