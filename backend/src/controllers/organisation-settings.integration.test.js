import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import { after, before, test } from "node:test";
import prisma from "../config/prisma.js";
import { removeOrganisationLogo } from "../services/organisation-logo-storage.js";
import organisationSettingsRoutes from "../routes/organisation-settings.routes.js";

const app = express();
app.use(express.json());
app.use("/api/organisation/settings", organisationSettingsRoutes);

const users = new Map([
  ["owner-a", { id: "owner-a", role: "OWNER", organisationId: "org-a" }],
  ["admin-a", { id: "admin-a", role: "ADMIN", organisationId: "org-a" }],
  ["employee-a", { id: "employee-a", role: "USER", organisationId: "org-a" }],
  ["owner-b", { id: "owner-b", role: "OWNER", organisationId: "org-b" }],
]);
const settings = new Map();
const uploadedLogos = new Map();
const now = new Date("2026-12-02T00:00:00.000Z");
const defaultSettings = (organisationId) => ({
  id: `settings-${organisationId}`,
  organisationId,
  legalName: null,
  gstin: null,
  taxDetails: null,
  businessEmail: null,
  businessPhone: null,
  website: null,
  registeredAddress: null,
  businessAddress: null,
  currency: "INR (₹)",
  fiscalYear: null,
  paymentTerms: null,
  escalationEnabled: true,
  escalationDays: 15,
  primaryColor: "#E50914",
  secondaryColor: "#94A3B8",
  sidebarColor: "#102038",
  themeMode: "dark",
  logoStorageKey: null,
  setupComplete: false,
  createdAt: now,
  updatedAt: now,
});

const originalUserFindFirst = prisma.user.findFirst;
const originalSettingsUpsert = prisma.organisationSettings.upsert;
const originalSettingsUpdate = prisma.organisationSettings.update;
const originalSettingsFindUnique = prisma.organisationSettings.findUnique;
const originalJwtSecret = process.env.JWT_SECRET;
let server;
let baseUrl;

before(async () => {
  process.env.JWT_SECRET = "organisation-settings-test-secret";
  prisma.user.findFirst = async ({ where }) => {
    const user = users.get(where.id);
    if (!user || user.organisationId !== where.organisationId) return null;
    return {
      ...user,
      email: `${user.id}@example.invalid`,
      name: user.role,
      sessionVersion: 0,
    };
  };
  prisma.organisationSettings.upsert = async ({ where, create }) => {
    const organisationId = where.organisationId;
    if (!settings.has(organisationId)) {
      settings.set(organisationId, defaultSettings(create.organisationId));
    }
    return { ...settings.get(organisationId) };
  };
  prisma.organisationSettings.update = async ({ where, data }) => {
    const current = settings.get(where.organisationId);
    if (!current) throw new Error("Settings were not initialized.");
    const updated = { ...current, ...data, updatedAt: new Date() };
    settings.set(where.organisationId, updated);
    return { ...updated };
  };
  prisma.organisationSettings.findUnique = async ({ where, select }) => {
    const current = settings.get(where.organisationId);
    if (!current) return null;
    if (select) {
      return Object.fromEntries(
        Object.keys(select).map((field) => [field, current[field]]),
      );
    }
    return { ...current };
  };

  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
  for (const [organisationId, storageKey] of uploadedLogos) {
    await removeOrganisationLogo(storageKey, organisationId);
  }
  prisma.user.findFirst = originalUserFindFirst;
  prisma.organisationSettings.upsert = originalSettingsUpsert;
  prisma.organisationSettings.update = originalSettingsUpdate;
  prisma.organisationSettings.findUnique = originalSettingsFindUnique;
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;
});

const tokenFor = (userId) => {
  const user = users.get(userId);
  return jwt.sign({
    userId,
    organisationId: user.organisationId,
    sessionVersion: 0,
  }, process.env.JWT_SECRET);
};

const request = (method, path, userId, body) => {
  const headers = userId
    ? { Authorization: `Bearer ${tokenFor(userId)}` }
    : {};
  if (body === undefined) {
    return fetch(`${baseUrl}${path}`, { method, headers });
  }
  if (body instanceof FormData) {
    return fetch(`${baseUrl}${path}`, { method, headers, body });
  }
  headers["Content-Type"] = "application/json";
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: JSON.stringify(body),
  });
};

test("settings endpoints reject unauthenticated reads and writes", async () => {
  const read = await request("GET", "/api/organisation/settings");
  assert.equal(read.status, 401);
  const write = await request(
    "PATCH",
    "/api/organisation/settings",
    undefined,
    { legalName: "Unauthenticated" },
  );
  assert.equal(write.status, 401);
});

test("GET creates and retrieves settings scoped to the authenticated organisation", async () => {
  const created = await request("GET", "/api/organisation/settings", "owner-a");
  assert.equal(created.status, 200);
  const createdData = await created.json();
  assert.equal(createdData.success, true);
  assert.equal(createdData.settings.legalName, null);
  assert.equal(settings.has("org-a"), true);

  const retrieved = await request("GET", "/api/organisation/settings", "owner-a");
  assert.equal(retrieved.status, 200);
  assert.equal((await retrieved.json()).settings.id, "settings-org-a");
});

test("OWNER and ADMIN can persist allowed settings and setup completion", async () => {
  const ownerUpdate = await request(
    "PATCH",
    "/api/organisation/settings",
    "owner-a",
    {
      legalName: "Auron Tenant A",
      businessEmail: "accounts@example.invalid",
      registeredAddress: "1 Tenant Street",
      gstin: "36AAACA8899L1Z4",
      escalationDays: 15,
    },
  );
  assert.equal(ownerUpdate.status, 200);
  const ownerData = await ownerUpdate.json();
  assert.equal(ownerData.settings.legalName, "Auron Tenant A");
  assert.equal(ownerData.settings.setupComplete, true);

  const adminUpdate = await request(
    "PATCH",
    "/api/organisation/settings",
    "admin-a",
    { paymentTerms: "Net 30 Days" },
  );
  assert.equal(adminUpdate.status, 200);
  assert.equal((await adminUpdate.json()).settings.paymentTerms, "Net 30 Days");
});

test("an organisation cannot read or overwrite another organisation's settings", async () => {
  const otherTenant = await request("GET", "/api/organisation/settings", "owner-b");
  assert.equal(otherTenant.status, 200);
  await request("PATCH", "/api/organisation/settings", "owner-b", {
    legalName: "Private Tenant B",
  });

  const scopedRead = await request(
    "GET",
    "/api/organisation/settings?organisationId=org-b",
    "owner-a",
  );
  const scopedData = await scopedRead.json();
  assert.equal(scopedRead.status, 200);
  assert.equal(scopedData.settings.legalName, "Auron Tenant A");
  assert.notEqual(scopedData.settings.legalName, "Private Tenant B");

  const attemptedOverride = await request(
    "PATCH",
    "/api/organisation/settings",
    "owner-a",
    { organisationId: "org-b", legalName: "Overwritten" },
  );
  assert.equal(attemptedOverride.status, 400);
  assert.equal(settings.get("org-b").legalName, "Private Tenant B");
});

test("employees can read settings but cannot update organisation settings", async () => {
  const restricted = await request(
    "PATCH",
    "/api/organisation/settings",
    "employee-a",
    { themeMode: "light" },
  );
  assert.equal(restricted.status, 403);
  const read = await request("GET", "/api/organisation/settings", "employee-a");
  assert.equal(read.status, 200);
  assert.equal((await read.json()).settings.themeMode, "dark");
});

test("invalid GSTINs and malformed updates return safe validation errors", async () => {
  for (const body of [
    { gstin: "not-a-gstin" },
    { businessEmail: "bad-email" },
    { escalationDays: 366 },
    { setupComplete: true },
    { businessAddress: 4 },
  ]) {
    const response = await request(
      "PATCH",
      "/api/organisation/settings",
      "owner-a",
      body,
    );
    assert.equal(response.status, 400);
    assert.equal((await response.json()).success, false);
  }
});

test("logo uploads enforce MIME, file-size, and content-signature validation", async () => {
  const unsupportedType = new FormData();
  unsupportedType.append("logo", new Blob(["not an image"], { type: "image/svg+xml" }), "logo.svg");
  const unsupportedResponse = await request(
    "POST",
    "/api/organisation/settings/logo",
    "owner-a",
    unsupportedType,
  );
  assert.equal(unsupportedResponse.status, 400);

  const invalidImage = new FormData();
  invalidImage.append("logo", new Blob(["not a PNG"], { type: "image/png" }), "logo.png");
  const invalidImageResponse = await request(
    "POST",
    "/api/organisation/settings/logo",
    "owner-a",
    invalidImage,
  );
  assert.equal(invalidImageResponse.status, 400);

  const oversized = new FormData();
  oversized.append(
    "logo",
    new Blob([new Uint8Array(2 * 1024 * 1024 + 1)], { type: "image/png" }),
    "large.png",
  );
  const oversizedResponse = await request(
    "POST",
    "/api/organisation/settings/logo",
    "owner-a",
    oversized,
  );
  assert.equal(oversizedResponse.status, 413);
});

test("uploaded logos are stored privately and served only to their own organisation", async () => {
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const form = new FormData();
  form.append("logo", new Blob([pngSignature], { type: "image/png" }), "logo.png");
  const upload = await request(
    "POST",
    "/api/organisation/settings/logo",
    "owner-a",
    form,
  );
  assert.equal(upload.status, 201);
  const uploadData = await upload.json();
  assert.match(uploadData.settings.logoUrl, /^\/api\/organisation\/settings\/logo\?v=\d+$/);

  const storageKey = settings.get("org-a").logoStorageKey;
  assert.equal(typeof storageKey, "string");
  assert.equal("logoStorageKey" in uploadData.settings, false);
  uploadedLogos.set("org-a", storageKey);

  const ownerLogo = await request(
    "GET",
    "/api/organisation/settings/logo",
    "owner-a",
  );
  assert.equal(ownerLogo.status, 200);
  assert.equal(ownerLogo.headers.get("content-type"), "image/png");

  const otherTenantLogo = await request(
    "GET",
    "/api/organisation/settings/logo",
    "owner-b",
  );
  assert.equal(otherTenantLogo.status, 404);
});
