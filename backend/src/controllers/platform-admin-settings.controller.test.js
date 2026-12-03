import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformAdminSettingsController } from "./platform-admin-settings.controller.js";

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

const noRows = {
  platformSettings: {
    findUnique: async () => null,
    upsert: async () => { throw new Error("Unexpected settings write"); },
  },
  platformAdmin: { count: async () => 0 },
  subscriptionPlan: { findMany: async () => [] },
};

const makeController = (overrides = {}, env) => {
  const db = {
    ...noRows,
    ...overrides,
  };
  return createPlatformAdminSettingsController({
    db,
    ...(env ? { env } : {}),
  });
};

test("settings read uses confirmed brand defaults without creating or changing organisation settings", async () => {
  let settingsReads = 0;
  const controller = makeController({
    platformSettings: {
      ...noRows.platformSettings,
      findUnique: async ({ where }) => {
        settingsReads += 1;
        assert.deepEqual(where, { id: "platform" });
        return null;
      },
    },
  });
  const res = response();
  await controller.getPlatformSettings({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.settings.platformInformation.companyName, "Alpha Auron Private Limited");
  assert.equal(res.body.settings.platformInformation.productName, "AURON COLLECT");
  assert.equal(res.body.settings.platformInformation.logoUrl, "/auron-logo.png");
  assert.equal(res.body.settings.platformInformation.companyAddress, null);
  assert.equal(res.body.settings.applicationPreferences.defaultCurrency, "INR");
  assert.equal(res.body.capabilities.maintenanceModeSupported, false);
  assert.equal(res.body.capabilities.globalLogoUploadSupported, false);
  assert.equal(settingsReads, 1);
});

test("platform information writes are transactional and audit changed field names only", async () => {
  const writes = [];
  const auditEvents = [];
  const updated = {
    companyName: "Alpha Auron Private Limited",
    officialContactEmail: "contact@example.test",
    updatedAt: new Date("2026-12-03T00:00:00.000Z"),
  };
  const controller = makeController({
    $transaction: async (callback) => callback({
      platformSettings: {
        upsert: async (args) => {
          writes.push(args);
          return updated;
        },
      },
      platformAuditLog: {
        create: async ({ data }) => auditEvents.push(data),
      },
    }),
  });
  const res = response();
  await controller.updatePlatformInformation({
    platformAdmin: { id: "admin-1" },
    body: {
      companyName: "Alpha Auron Private Limited",
      officialContactEmail: "contact@example.test",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].where, { id: "platform" });
  assert.equal(writes[0].update.officialContactEmail, "contact@example.test");
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].platformAdminId, "admin-1");
  assert.equal(auditEvents[0].action, "PLATFORM_SETTINGS_UPDATED");
  assert.deepEqual(auditEvents[0].metadata, {
    section: "platform-information",
    updatedFields: ["companyName", "officialContactEmail"],
  });
  assert.equal(JSON.stringify(auditEvents).includes("contact@example.test"), false);
});

test("input validation rejects unknown fields, malformed values, and unsupported preferences before writes", async () => {
  let transactionCount = 0;
  const controller = makeController({
    $transaction: async () => {
      transactionCount += 1;
      throw new Error("Unexpected transaction");
    },
  });
  const invalidCases = [
    [controller.updatePlatformInformation, { arbitrary: "value" }],
    [controller.updatePlatformInformation, { officialContactEmail: "not-an-email" }],
    [controller.updatePlatformInformation, { primaryColor: "red" }],
    [controller.updatePlatformInformation, { website: "javascript:alert(1)" }],
    [controller.updateApplicationPreferences, { defaultTimezone: "Not/AZone" }],
    [controller.updateApplicationPreferences, { dateFormat: "DD-MM-YYYY" }],
    [controller.updateApplicationPreferences, { numberFormat: "xx-XX" }],
  ];

  for (const [handler, body] of invalidCases) {
    const res = response();
    await handler({ platformAdmin: { id: "admin-1" }, body }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.success, false);
  }
  assert.equal(transactionCount, 0);
});

test("platform preferences persist only supported display values", async () => {
  let savedData;
  const controller = makeController({
    $transaction: async (callback) => callback({
      platformSettings: {
        upsert: async ({ create }) => {
          savedData = create;
          return create;
        },
      },
      platformAuditLog: { create: async () => ({ id: "audit-1" }) },
    }),
  });
  const res = response();
  await controller.updateApplicationPreferences({
    platformAdmin: { id: "admin-1" },
    body: {
      defaultTimezone: "Asia/Kolkata",
      dateFormat: "DD/MM/YYYY",
      numberFormat: "en-IN",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(savedData.defaultTimezone, "Asia/Kolkata");
  assert.equal(res.body.settings.applicationPreferences.dateFormat, "DD/MM/YYYY");
  assert.equal(res.body.settings.applicationPreferences.numberFormat, "en-IN");
  assert.equal(res.body.settings.applicationPreferences.defaultCurrency, "INR");
});

test("audit write failure aborts settings update and returns a generic error", async () => {
  const originalError = console.error;
  const logged = [];
  console.error = (...values) => logged.push(values);
  try {
    const controller = makeController({
      $transaction: async (callback) => callback({
        platformSettings: { upsert: async () => ({ id: "platform" }) },
        platformAuditLog: {
          create: async () => {
            const error = new Error("database detail");
            error.code = "P1001";
            throw error;
          },
        },
      }),
    });
    const res = response();
    await controller.updatePlatformInformation({
      platformAdmin: { id: "admin-1" },
      body: { companyName: "Alpha Auron Private Limited" },
    }, res);
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.success, false);
    assert.equal(JSON.stringify(res.body).includes("database detail"), false);
    assert.deepEqual(logged, [["Platform settings update failed:", "P1001"]]);
  } finally {
    console.error = originalError;
  }
});

test("security status reflects enforced MFA and existing controls without returning secrets", async () => {
  const counts = [];
  const controller = makeController({
    platformAdmin: {
      count: async ({ where }) => {
        counts.push(where);
        return where.mfaEnabled ? 3 : 4;
      },
    },
  });
  const res = response();
  await controller.getSecurityConfiguration({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.security.mfa.mandatory, true);
  assert.equal(res.body.security.session.absoluteLifetimeMinutes, 15);
  assert.equal(res.body.security.loginSecurity.failedAttemptsBeforeLockout, 5);
  assert.equal(res.body.security.accountSecurity.activeAdministratorsWithoutMfa, 1);
  assert.deepEqual(counts, [
    { isActive: true },
    { isActive: true, mfaEnabled: true },
  ]);
  const body = JSON.stringify(res.body);
  for (const secretName of ["PLATFORM_ADMIN_JWT_SECRET", "PLATFORM_ADMIN_MFA_ENCRYPTION_KEY", "mfaSecretEncrypted"]) {
    assert.equal(body.includes(secretName), false);
  }
});

test("email status exposes safe transport metadata and never returns credentials or environment values", async () => {
  const environment = {
    NODE_ENV: "production",
    SMTP_HOST: "smtp.gmail.com",
    SMTP_PORT: "587",
    SMTP_USER: "smtp-user-secret",
    SMTP_PASS: "smtp-password-secret",
    EMAIL_FROM: "AURON COLLECT <billing@example.test>",
    PLATFORM_ADMIN_JWT_SECRET: "jwt-secret-value",
  };
  const controller = makeController({}, environment);
  const res = response();
  await controller.getEmailConfiguration({}, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.email.host, "smtp.gmail.com");
  assert.equal(res.body.email.port, 587);
  assert.equal(res.body.email.senderDisplayName, "AURON COLLECT");
  assert.equal(res.body.email.senderEmail, "billing@example.test");
  assert.equal(res.body.email.configurationStatus, "VALID");
  assert.equal(res.body.email.productionEmailAvailable, true);
  const body = JSON.stringify(res.body);
  for (const secret of ["smtp-user-secret", "smtp-password-secret", "jwt-secret-value"]) {
    assert.equal(body.includes(secret), false);
  }
});

test("incomplete email configuration reports variable names only", async () => {
  const controller = makeController({}, { NODE_ENV: "production", SMTP_PASS: "do-not-return" });
  const res = response();
  await controller.getEmailConfiguration({}, res);

  assert.equal(res.body.email.configurationStatus, "INCOMPLETE");
  assert.ok(res.body.email.missingConfigurationVariables.includes("SMTP_HOST"));
  assert.equal(JSON.stringify(res.body).includes("do-not-return"), false);
});

test("subscription configuration projects persisted plans and existing renewal rules read-only", async () => {
  let query;
  const controller = makeController({
    subscriptionPlan: {
      findMany: async (args) => {
        query = args;
        return [
          {
            id: "starter-db",
            code: "STARTER",
            name: "Old persisted label",
            monthlyPrice: "1.00",
            yearlyPrice: null,
            currency: "USD",
            isActive: true,
            pricingStatus: "APPROVED",
          },
          {
            id: "custom-db",
            code: "CUSTOM",
            name: "Custom",
            monthlyPrice: "10.00",
            yearlyPrice: "100.00",
            currency: "USD",
            isActive: true,
            pricingStatus: "APPROVED",
          },
        ];
      },
    },
  });
  const res = response();
  await controller.getSubscriptionConfiguration({}, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(query.orderBy, [{ createdAt: "desc" }, { id: "asc" }]);
  const starter = res.body.subscription.plans.find((plan) => plan.code === "STARTER");
  assert.equal(starter.name, "Starter");
  assert.equal(starter.monthlyPrice, "999.00");
  assert.equal(starter.currency, "INR");
  assert.equal(starter.active, true);
  assert.ok(res.body.subscription.plans.some((plan) => plan.code === "ENTERPRISE"));
  assert.deepEqual(res.body.subscription.supportedBillingCurrencies, ["INR", "USD"]);
  assert.deepEqual(res.body.subscription.supportedBillingCycles, ["MONTHLY", "YEARLY"]);
  assert.equal(res.body.subscription.renewal.maxAttempts, 3);
  assert.equal(res.body.subscription.trialConfiguration.centralTrialPolicyConfigured, false);
  assert.equal(res.body.subscription.editableHere, false);
});
