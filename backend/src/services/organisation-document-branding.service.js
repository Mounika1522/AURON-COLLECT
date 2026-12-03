import sharp from "sharp";
import prisma from "../config/prisma.js";
import { readOrganisationLogo } from "./organisation-logo-storage.js";

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const PDF_IMAGE_TYPES = new Set(["image/png", "image/jpeg"]);

export const loadOrganisationDocumentBranding = async (
  organisationId,
  {
    db = prisma,
    readLogo = readOrganisationLogo
  } = {}
) => {
  if (typeof organisationId !== "string" || !organisationId.trim()) {
    throw new Error("Organisation ID is required to resolve document branding.");
  }

  const [organisation, settings] = await Promise.all([
    db.organisation.findUnique({
      where: { id: organisationId },
      select: { id: true, name: true }
    }),
    db.organisationSettings.findUnique({
      where: { organisationId },
      select: {
        legalName: true,
        gstin: true,
        businessEmail: true,
        businessPhone: true,
        website: true,
        registeredAddress: true,
        businessAddress: true,
        primaryColor: true,
        secondaryColor: true,
        logoStorageKey: true
      }
    })
  ]);

  if (!organisation) {
    throw new Error("Organisation not found while resolving document branding.");
  }

  let logo = null;
  let logoMimeType = null;
  if (settings?.logoStorageKey) {
    const storedLogo = await readLogo(settings.logoStorageKey, organisationId);
    if (!storedLogo?.buffer || !Buffer.isBuffer(storedLogo.buffer)) {
      throw new Error("Organisation logo is unavailable for document generation.");
    }
    logoMimeType = storedLogo.mimeType;
    if (logoMimeType === "image/webp") {
      logo = await sharp(storedLogo.buffer).png().toBuffer();
      logoMimeType = "image/png";
    } else {
      logo = storedLogo.buffer;
    }
    if (!PDF_IMAGE_TYPES.has(logoMimeType)) {
      throw new Error("Organisation logo must be PNG or JPEG to render in PDF documents.");
    }
  }

  const organisationName = settings?.legalName?.trim() || organisation.name;
  return {
    organisationId,
    organisationName,
    watermarkText: organisationName,
    gstin: settings?.gstin || null,
    businessEmail: settings?.businessEmail || null,
    businessPhone: settings?.businessPhone || null,
    website: settings?.website || null,
    address: settings?.businessAddress || settings?.registeredAddress || null,
    primaryColor: HEX_COLOUR.test(settings?.primaryColor || "")
      ? settings.primaryColor
      : "#E50914",
    secondaryColor: HEX_COLOUR.test(settings?.secondaryColor || "")
      ? settings.secondaryColor
      : "#64748B",
    logo,
    logoMimeType
  };
};
