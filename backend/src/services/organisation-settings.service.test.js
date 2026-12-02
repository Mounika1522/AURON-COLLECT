import assert from "node:assert/strict";
import test from "node:test";
import {
  isSettingsSetupComplete,
  OrganisationSettingsError,
  serializeOrganisationSettings,
  validateSettingsPatch,
} from "./organisation-settings.service.js";

test("settings input is normalized and the setup status is derived from business data", () => {
  const patch = validateSettingsPatch({
    legalName: "  Example Organisation  ",
    gstin: "36aaaca8899l1z4",
    businessEmail: " BILLING@EXAMPLE.COM ",
    website: "https://example.com",
    primaryColor: "#abcdef",
  }, "OWNER");

  assert.deepEqual(patch, {
    legalName: "Example Organisation",
    gstin: "36AAACA8899L1Z4",
    businessEmail: "billing@example.com",
    website: "https://example.com/",
    primaryColor: "#ABCDEF",
  });
  assert.equal(isSettingsSetupComplete({
    legalName: patch.legalName,
    businessEmail: patch.businessEmail,
    businessAddress: "1 Main Street",
  }), true);
});

test("invalid GSTINs, malformed fields, and protected mass-assignment fields are rejected", () => {
  for (const body of [
    { gstin: "not-a-gstin" },
    { website: "javascript:alert(1)" },
    { businessEmail: "not-an-email" },
    { escalationDays: 366 },
    { currency: null },
    { organisationId: "another-tenant" },
    { setupComplete: true },
    null,
    [],
  ]) {
    assert.throws(
      () => validateSettingsPatch(body, "OWNER"),
      OrganisationSettingsError,
    );
  }
});

test("employees cannot update organisation-wide settings", () => {
  assert.throws(
    () => validateSettingsPatch({ themeMode: "light" }, "USER"),
    (error) => error instanceof OrganisationSettingsError && error.status === 403,
  );
});

test("serialized settings omit the private logo storage key", () => {
  const response = serializeOrganisationSettings({
    id: "settings-a",
    legalName: "Example",
    logoStorageKey: "tenant-key/logo.png",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
  });

  assert.match(response.logoUrl, /^\/api\/organisation\/settings\/logo\?v=\d+$/);
  assert.equal("logoStorageKey" in response, false);
});
