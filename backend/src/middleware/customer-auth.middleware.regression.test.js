import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import test from "node:test";
import prisma from "../config/prisma.js";
import customerAuthMiddleware from "./customer-auth.middleware.js";

test("existing customer session cookie continues to authenticate the Customer Portal", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalFindFirst = prisma.customerPortalAccount.findFirst;
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("base64url");
  prisma.customerPortalAccount.findFirst = async () => ({
    id: "customer-account-test",
    customerId: "customer-test",
    email: "customer@example.test",
    fullName: "Portal Customer",
    sessionVersion: 3,
    customer: {
      organisationId: "customer-organisation-test",
      type: "BUSINESS",
      status: "ACTIVE",
      organisation: { status: "ACTIVE" },
    },
  });

  const app = express();
  app.get("/api/customer-portal/profile", customerAuthMiddleware, (req, res) =>
    res.status(200).json({ customer: req.customer }),
  );
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });

  try {
    const token = jwt.sign({
      tokenType: "CUSTOMER_PORTAL",
      accountId: "customer-account-test",
      customerId: "customer-test",
      sessionVersion: 3,
    }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/customer-portal/profile`,
      { headers: { Cookie: `auron_customer_session=${token}` } },
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.customer.accountId, "customer-account-test");
    assert.equal(body.customer.organisationId, "customer-organisation-test");
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    prisma.customerPortalAccount.findFirst = originalFindFirst;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
