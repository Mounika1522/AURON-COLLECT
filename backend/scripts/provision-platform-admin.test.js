import assert from "node:assert/strict";
import crypto from "node:crypto";
import test, { after } from "node:test";
import prisma from "../src/config/prisma.js";
import { provisionFirstPlatformAdmin } from "./provision-platform-admin.js";

const environmentKeys = [
  "PLATFORM_ADMIN_BOOTSTRAP_EMAIL",
  "PLATFORM_ADMIN_BOOTSTRAP_APPROVED_EMAIL",
  "PLATFORM_ADMIN_BOOTSTRAP_PASSWORD",
  "PLATFORM_ADMIN_BOOTSTRAP_CONFIRMATION",
  "PLATFORM_ADMIN_ALLOWED_EMAIL_DOMAINS",
  "PLATFORM_ADMIN_JWT_SECRET",
  "PLATFORM_ADMIN_MFA_ENCRYPTION_KEY",
];
const originalEnvironment = Object.fromEntries(
  environmentKeys.map((key) => [key, process.env[key]]),
);
const originalTransaction = prisma.$transaction;

const configureBootstrap = () => {
  process.env.PLATFORM_ADMIN_BOOTSTRAP_EMAIL = "owner@alpha.example";
  process.env.PLATFORM_ADMIN_BOOTSTRAP_APPROVED_EMAIL = "owner@alpha.example";
  process.env.PLATFORM_ADMIN_BOOTSTRAP_PASSWORD = "Strong-Admin-Password-94!";
  process.env.PLATFORM_ADMIN_BOOTSTRAP_CONFIRMATION =
    "CREATE_FIRST_PLATFORM_ADMIN";
  process.env.PLATFORM_ADMIN_ALLOWED_EMAIL_DOMAINS = "alpha.example";
  process.env.PLATFORM_ADMIN_JWT_SECRET = crypto.randomBytes(48).toString("base64url");
  process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY =
    crypto.randomBytes(32).toString("base64");
};

after(() => {
  prisma.$transaction = originalTransaction;
  for (const [key, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("initial provisioning requires explicit approval before database access", async () => {
  configureBootstrap();
  delete process.env.PLATFORM_ADMIN_BOOTSTRAP_APPROVED_EMAIL;
  let transactionStarted = false;
  prisma.$transaction = async () => {
    transactionStarted = true;
  };

  await assert.rejects(
    provisionFirstPlatformAdmin(),
    /PLATFORM_ADMIN_BOOTSTRAP_APPROVED_EMAIL is required/,
  );
  assert.equal(transactionStarted, false);
});

test("initial provisioning refuses to create a duplicate administrator", async () => {
  configureBootstrap();
  let createCalled = false;
  prisma.$transaction = async (callback, options) => {
    assert.equal(options.isolationLevel, "Serializable");
    return callback({
      platformAdmin: {
        count: async () => 1,
        create: async () => {
          createCalled = true;
        },
      },
    });
  };

  await assert.rejects(
    provisionFirstPlatformAdmin(),
    /Initial platform administrator provisioning is already complete/,
  );
  assert.equal(createCalled, false);
});
