import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import test from "node:test";
import prisma from "../config/prisma.js";
import { loginCustomer } from "./customer-auth.controller.js";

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

test("customer login preserves active organisations and rejects suspended organisations", async () => {
  const originalFindUnique = prisma.customerPortalAccount.findUnique;
  const originalSecret = process.env.JWT_SECRET;
  const password = "Customer-Portal-Password-94!";
  const passwordHash = await bcrypt.hash(password, 4);
  process.env.JWT_SECRET = "customer-suspension-login-test-secret";
  let organisationStatus = "ACTIVE";
  prisma.customerPortalAccount.findUnique = async () => ({
    id: "customer-account-a",
    customerId: "customer-a",
    email: "customer@example.test",
    fullName: "Customer A",
    passwordHash,
    sessionVersion: 0,
    emailVerifiedAt: new Date(),
    customer: {
      id: "customer-a",
      name: "Customer A",
      status: "ACTIVE",
      organisationId: "org-a",
      organisation: { status: organisationStatus },
    },
  });

  try {
    const activeResponse = createResponse();
    await loginCustomer({
      body: { email: "customer@example.test", password },
    }, activeResponse);
    assert.equal(activeResponse.statusCode, 200);
    assert.equal(activeResponse.cookies[0].name, "auron_customer_session");
    assert.deepEqual(activeResponse.clearedCookies.map(({ name }) => name), [
      "auron_staff_session",
    ]);

    organisationStatus = "SUSPENDED";
    const response = createResponse();
    await loginCustomer({
      body: { email: "customer@example.test", password },
    }, response);
    assert.equal(response.statusCode, 403);
    assert.equal(response.body.code, "ORGANISATION_SUSPENDED");
    assert.deepEqual(response.cookies, []);
    assert.deepEqual(response.clearedCookies, []);
  } finally {
    prisma.customerPortalAccount.findUnique = originalFindUnique;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
