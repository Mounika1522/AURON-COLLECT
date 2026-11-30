import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import test from "node:test";
import prisma from "../config/prisma.js";
import { login } from "./auth.controller.js";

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
