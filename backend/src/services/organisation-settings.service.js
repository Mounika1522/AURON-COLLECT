const ADMIN_ROLES = new Set(["OWNER", "ADMIN"]);
const WRITABLE_FIELDS = new Set([
  "legalName",
  "gstin",
  "taxDetails",
  "businessEmail",
  "businessPhone",
  "website",
  "registeredAddress",
  "businessAddress",
  "currency",
  "fiscalYear",
  "paymentTerms",
  "escalationEnabled",
  "escalationDays",
  "primaryColor",
  "secondaryColor",
  "sidebarColor",
  "themeMode",
]);

export class OrganisationSettingsError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "OrganisationSettingsError";
    this.status = status;
  }
}

const sanitizeText = (value, field, maxLength) => {
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new OrganisationSettingsError(`${field} must be a string.`);
  }

  const sanitized = Array.from(value)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 0x20 || character === "\t" ||
        character === "\n" || character === "\r";
    })
    .join("")
    .trim();
  if (sanitized.length > maxLength) {
    throw new OrganisationSettingsError(`${field} must be ${maxLength} characters or fewer.`);
  }
  return sanitized || null;
};

const validateWebsite = (value) => {
  const website = sanitizeText(value, "website", 2048);
  if (website === null) return null;

  let url;
  try {
    url = new URL(website);
  } catch {
    throw new OrganisationSettingsError("website must be a valid HTTP or HTTPS URL.");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password
  ) {
    throw new OrganisationSettingsError("website must be a valid HTTP or HTTPS URL.");
  }
  return url.toString();
};

export const validateSettingsPatch = (body, role) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new OrganisationSettingsError("A JSON object is required.");
  }

  const keys = Object.keys(body);
  if (!keys.length) {
    throw new OrganisationSettingsError("At least one setting must be provided.");
  }

  const unknownFields = keys.filter((key) => !WRITABLE_FIELDS.has(key));
  if (unknownFields.length) {
    throw new OrganisationSettingsError(
      `Unsupported or protected settings: ${unknownFields.join(", ")}.`,
    );
  }

  const normalizedRole = String(role || "").toUpperCase();
  if (!ADMIN_ROLES.has(normalizedRole)) {
    throw new OrganisationSettingsError(
      "Only organisation owners and administrators can change settings.",
      403,
    );
  }

  const patch = {};
  for (const [field, value] of Object.entries(body)) {
    switch (field) {
      case "legalName":
        patch[field] = sanitizeText(value, field, 200);
        break;
      case "gstin": {
        const gstin = sanitizeText(value, field, 15);
        const normalizedGstin = gstin?.toUpperCase() ?? null;
        if (
          normalizedGstin &&
          !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(normalizedGstin)
        ) {
          throw new OrganisationSettingsError("GSTIN is invalid.");
        }
        patch[field] = normalizedGstin;
        break;
      }
      case "taxDetails":
        patch[field] = sanitizeText(value, field, 2000);
        break;
      case "businessEmail": {
        const email = sanitizeText(value, field, 254)?.toLowerCase() ?? null;
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new OrganisationSettingsError("businessEmail must be a valid email address.");
        }
        patch[field] = email;
        break;
      }
      case "businessPhone": {
        const phone = sanitizeText(value, field, 30);
        if (phone && !/^[+()\d.\-\s]+$/.test(phone)) {
          throw new OrganisationSettingsError("businessPhone contains invalid characters.");
        }
        patch[field] = phone;
        break;
      }
      case "website":
        patch[field] = validateWebsite(value);
        break;
      case "registeredAddress":
      case "businessAddress":
        patch[field] = sanitizeText(value, field, 1000);
        break;
      case "currency": {
        const currency = sanitizeText(value, field, 20);
        if (!currency) {
          throw new OrganisationSettingsError("currency cannot be empty.");
        }
        if (!/^[A-Za-z]{3}(?:\s*\([^()\r\n]{1,10}\))?$/.test(currency)) {
          throw new OrganisationSettingsError("currency must be a three-letter currency code.");
        }
        patch[field] = currency.replace(/^[a-z]{3}/i, (code) => code.toUpperCase());
        break;
      }
      case "fiscalYear":
      case "paymentTerms":
        patch[field] = sanitizeText(value, field, 100);
        break;
      case "escalationEnabled":
        if (typeof value !== "boolean") {
          throw new OrganisationSettingsError("escalationEnabled must be a boolean.");
        }
        patch[field] = value;
        break;
      case "escalationDays":
        if (!Number.isInteger(value) || value < 1 || value > 365) {
          throw new OrganisationSettingsError("escalationDays must be an integer from 1 to 365.");
        }
        patch[field] = value;
        break;
      case "primaryColor":
      case "secondaryColor":
      case "sidebarColor":
        if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) {
          throw new OrganisationSettingsError(`${field} must be a six-digit hex colour.`);
        }
        patch[field] = value.toUpperCase();
        break;
      case "themeMode":
        if (!["dark", "light"].includes(value)) {
          throw new OrganisationSettingsError("themeMode must be dark or light.");
        }
        patch[field] = value;
        break;
      default:
        throw new OrganisationSettingsError(`Unsupported setting: ${field}.`);
    }
  }

  return patch;
};

export const isSettingsSetupComplete = (settings) =>
  Boolean(
    settings.legalName?.trim() &&
      (settings.businessEmail?.trim() || settings.businessPhone?.trim()) &&
      (settings.registeredAddress?.trim() || settings.businessAddress?.trim()),
  );

export const serializeOrganisationSettings = (settings) => ({
  id: settings.id,
  legalName: settings.legalName,
  gstin: settings.gstin,
  taxDetails: settings.taxDetails,
  businessEmail: settings.businessEmail,
  businessPhone: settings.businessPhone,
  website: settings.website,
  registeredAddress: settings.registeredAddress,
  businessAddress: settings.businessAddress,
  currency: settings.currency,
  fiscalYear: settings.fiscalYear,
  paymentTerms: settings.paymentTerms,
  escalationEnabled: settings.escalationEnabled,
  escalationDays: settings.escalationDays,
  primaryColor: settings.primaryColor,
  secondaryColor: settings.secondaryColor,
  sidebarColor: settings.sidebarColor,
  themeMode: settings.themeMode,
  setupComplete: settings.setupComplete,
  logoUrl: settings.logoStorageKey
    ? `/api/organisation/settings/logo?v=${new Date(settings.updatedAt).getTime()}`
    : "",
  createdAt: settings.createdAt,
  updatedAt: settings.updatedAt,
});
