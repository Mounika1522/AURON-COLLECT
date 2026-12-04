import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import test, { after, afterEach, before } from "node:test";
import prisma from "../config/prisma.js";
import {
  CUSTOMER_AUTH_COOKIE,
  STAFF_AUTH_COOKIE,
} from "../services/auth-cookie.service.js";
import supportRoutes from "./support.routes.js";

const originalJwtSecret = process.env.JWT_SECRET;
const originalFindFirst = prisma.user.findFirst;
const originalSupportTicket = prisma.supportTicket;
let activeBusinessAccount = true;
let server;
let baseUrl;

const staffToken = () => jwt.sign({
  userId: "business-user-1",
  organisationId: "organisation-1",
  sessionVersion: 0,
}, process.env.JWT_SECRET, { expiresIn: "5m" });

before(async () => {
  process.env.JWT_SECRET = crypto.randomBytes(48).toString("base64url");
  prisma.user.findFirst = async () => ({
    id: "business-user-1",
    name: "Business User",
    email: "business@example.test",
    role: "USER",
    organisationId: "organisation-1",
    sessionVersion: 0,
    isActive: activeBusinessAccount,
    organisation: { status: "ACTIVE" },
  });
  prisma.supportTicket = {
    findMany: async () => [],
    count: async () => 0,
  };

  const app = express();
  app.use(express.json());
  app.use("/api/support", supportRoutes);
  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server?.close((error) => error ? reject(error) : resolve());
  });
  prisma.user.findFirst = originalFindFirst;
  if (originalSupportTicket === undefined) delete prisma.supportTicket;
  else prisma.supportTicket = originalSupportTicket;
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;
});

afterEach(() => {
  activeBusinessAccount = true;
});

test("Business Support rejects unauthenticated and customer-portal sessions", async () => {
  const unauthenticated = await fetch(`${baseUrl}/api/support/tickets`);
  assert.equal(unauthenticated.status, 401);

  const customerOnly = await fetch(`${baseUrl}/api/support/tickets`, {
    headers: { Cookie: `${CUSTOMER_AUTH_COOKIE}=customer-session` },
  });
  assert.equal(customerOnly.status, 401);
});

test("Business Support requires an active staff account and scopes listing to its organisation", async () => {
  const token = staffToken();
  activeBusinessAccount = false;
  const inactive = await fetch(`${baseUrl}/api/support/tickets`, {
    headers: { Cookie: `${STAFF_AUTH_COOKIE}=${token}` },
  });
  assert.equal(inactive.status, 401);

  activeBusinessAccount = true;
  const response = await fetch(`${baseUrl}/api/support/tickets`, {
    headers: { Cookie: `${STAFF_AUTH_COOKIE}=${token}` },
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.tickets, []);
  assert.equal(body.pagination.total, 0);
});

test("business ticket creation validates the body before any write", async () => {
  const token = staffToken();
  const response = await fetch(`${baseUrl}/api/support/tickets`, {
    method: "POST",
    headers: {
      Cookie: `${STAFF_AUTH_COOKIE}=${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      subject: "Not allowed to set requester",
      description: "A user cannot select an identity.",
      category: "OTHER",
      requesterId: "another-user",
    }),
  });
  assert.equal(response.status, 400);
});
