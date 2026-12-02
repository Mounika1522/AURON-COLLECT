import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import test from "node:test";
import { createCustomerAuthMiddleware } from "./customer-auth.middleware.js";

test("existing customer sessions are denied when their organisation is suspended", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const secret = "customer-suspension-middleware-test-secret";
  process.env.JWT_SECRET = secret;
  let query;
  const middleware = createCustomerAuthMiddleware({
    customerPortalAccount: {
      findFirst: async (args) => {
        query = args;
        return {
          id: "customer-account-a",
          customerId: "customer-a",
          email: "customer@example.test",
          fullName: "Customer A",
          sessionVersion: 3,
          customer: {
            organisationId: "org-a",
            type: "BUSINESS",
            status: "ACTIVE",
            organisation: { status: "SUSPENDED" },
          },
        };
      },
    },
  });
  const token = jwt.sign({
    tokenType: "CUSTOMER_PORTAL",
    accountId: "customer-account-a",
    customerId: "customer-a",
    sessionVersion: 3,
  }, secret, { expiresIn: "1h" });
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

  try {
    await middleware(
      { headers: { cookie: `auron_customer_session=${token}` } },
      response,
      () => {
        result.next = true;
      },
    );
    assert.equal(result.status, 403);
    assert.equal(result.body.code, "ORGANISATION_SUSPENDED");
    assert.equal(result.next, false);
    assert.equal(query.where.id, "customer-account-a");
    assert.equal(query.where.customerId, "customer-a");
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
