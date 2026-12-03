import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import sharp from "sharp";
import test from "node:test";
import { renderBrandedPdf } from "./branded-pdf.service.js";
import { loadOrganisationDocumentBranding } from "./organisation-document-branding.service.js";

const tinyPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lfgAAAAASUVORK5CYII=",
  "base64"
);

test("document branding is organisation-scoped, refreshes after settings changes, and renders tenant logos", async () => {
  const organisations = new Map([
    ["org-a", { id: "org-a", name: "Organisation A" }],
    ["org-b", { id: "org-b", name: "Organisation B" }]
  ]);
  const settings = new Map([
    ["org-a", {
      legalName: "A Holdings",
      gstin: "36AAACA8899L1Z4",
      businessEmail: "accounts-a@example.test",
      businessPhone: "+91 9000000001",
      website: "https://a.example.test",
      businessAddress: "1 Alpha Street",
      primaryColor: "#123456",
      secondaryColor: "#ABCDEF",
      logoStorageKey: "logo-a"
    }],
    ["org-b", {
      legalName: "B Trading",
      gstin: null,
      businessEmail: "accounts-b@example.test",
      businessPhone: null,
      website: null,
      registeredAddress: "2 Beta Street",
      primaryColor: "#654321",
      secondaryColor: "#FEDCBA",
      logoStorageKey: "logo-b"
    }]
  ]);
  const readLogoCalls = [];
  const db = {
    organisation: {
      findUnique: async ({ where }) => organisations.get(where.id) || null
    },
    organisationSettings: {
      findUnique: async ({ where }) => settings.get(where.organisationId) || null
    }
  };
  const readLogo = async (storageKey, organisationId) => {
    readLogoCalls.push({ storageKey, organisationId });
    return { buffer: tinyPng, mimeType: "image/png" };
  };
  const load = (organisationId) =>
    loadOrganisationDocumentBranding(organisationId, { db, readLogo });
  const brandA = await load("org-a");
  const brandB = await load("org-b");

  assert.equal(brandA.organisationName, "A Holdings");
  assert.equal(brandA.gstin, "36AAACA8899L1Z4");
  assert.equal(brandA.address, "1 Alpha Street");
  assert.equal(brandA.primaryColor, "#123456");
  assert.equal(brandB.organisationName, "B Trading");
  assert.equal(brandB.gstin, null);
  assert.equal(brandB.address, "2 Beta Street");
  assert.equal(brandB.primaryColor, "#654321");
  assert.deepEqual(readLogoCalls, [
    { storageKey: "logo-a", organisationId: "org-a" },
    { storageKey: "logo-b", organisationId: "org-b" }
  ]);

  const render = (branding) => renderBrandedPdf({
    organisationName: branding.organisationName,
    branding,
    title: "Customer Statement",
    columns: [{ key: "reference", label: "Reference" }],
    rows: [{ reference: "INV-001" }]
  });
  const pdfA = await render(brandA);
  const pdfB = await render(brandB);
  assert.equal(pdfA.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.equal(pdfB.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.match(pdfA.toString("latin1"), /\/Subtype\s*\/Image/);
  assert.match(pdfB.toString("latin1"), /\/Subtype\s*\/Image/);
  assert.notEqual(
    createHash("sha256").update(pdfA).digest("hex"),
    createHash("sha256").update(pdfB).digest("hex")
  );
  assert.equal(pdfA.includes(Buffer.from("ALPHA AURON")), false);

  settings.set("org-a", {
    ...settings.get("org-a"),
    legalName: "A Holdings Updated",
    primaryColor: "#AABBCC"
  });
  const refreshed = await load("org-a");
  assert.equal(refreshed.organisationName, "A Holdings Updated");
  assert.equal(refreshed.primaryColor, "#AABBCC");
});

test("document branding rejects cross-organisation logo storage references", async () => {
  const db = {
    organisation: {
      findUnique: async () => ({ id: "org-a", name: "Organisation A" })
    },
    organisationSettings: {
      findUnique: async () => ({
        logoStorageKey: "org-b/logo.png",
        primaryColor: "#123456",
        secondaryColor: "#ABCDEF"
      })
    }
  };
  let requestedOrganisation;
  await assert.rejects(
    loadOrganisationDocumentBranding("org-a", {
      db,
      readLogo: async (_key, organisationId) => {
        requestedOrganisation = organisationId;
        throw new Error("Logo storage reference does not belong to this organisation.");
      }
    }),
    /does not belong to this organisation/
  );
  assert.equal(requestedOrganisation, "org-a");
});

test("document branding converts supported WebP logos for PDF rendering", async () => {
  const webp = await sharp({
    create: {
      width: 1,
      height: 1,
      channels: 4,
      background: { r: 18, g: 52, b: 86, alpha: 1 }
    }
  }).webp().toBuffer();
  const branding = await loadOrganisationDocumentBranding("org-webp", {
    db: {
      organisation: {
        findUnique: async () => ({ id: "org-webp", name: "WebP Organisation" })
      },
      organisationSettings: {
        findUnique: async () => ({
          logoStorageKey: "logo.webp",
          primaryColor: "#123456"
        })
      }
    },
    readLogo: async () => ({ buffer: webp, mimeType: "image/webp" })
  });

  assert.equal(branding.logoMimeType, "image/png");
  assert.equal((await sharp(branding.logo).metadata()).format, "png");
  const pdf = await renderBrandedPdf({
    organisationName: branding.organisationName,
    branding,
    title: "Invoice",
    columns: [{ key: "reference", label: "Reference" }],
    rows: [{ reference: "INV-WEBP" }]
  });
  assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.match(pdf.toString("latin1"), /\/Subtype\s*\/Image/);
});
