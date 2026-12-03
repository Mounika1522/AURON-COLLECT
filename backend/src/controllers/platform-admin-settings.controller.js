import prisma from "../config/prisma.js";
import {
  getMissingSmtpConfiguration,
  isSmtpConfigurationPresent,
} from "../config/runtime-safety.js";
import {
  PLATFORM_ADMIN_ACCOUNT_LOCKOUT_MS,
  PLATFORM_ADMIN_AUTH_RATE_LIMIT,
  PLATFORM_ADMIN_LOGIN_FAILURE_LIMIT,
  PLATFORM_ADMIN_MFA_RATE_LIMIT,
  PLATFORM_ADMIN_RATE_LIMIT_WINDOW_MS,
  PLATFORM_ADMIN_SESSION_TTL_MS,
  PLATFORM_ADMIN_SETUP_TTL_MS,
} from "../services/platform-admin-auth.service.js";
import { writePlatformAuditLog } from "../services/platform-admin-audit.service.js";
import { MAX_RENEWAL_ATTEMPTS, RENEWAL_RETRY_DELAY_DAYS } from "../services/subscription-auto-renewal.service.js";
import {
  OFFICIAL_SUBSCRIPTION_PLANS,
  projectSubscriptionPlanForCatalog,
} from "../services/official-subscription-plans.js";

const PLATFORM_SETTINGS_ID = "platform";
const INFORMATION_FIELDS = [
  "companyName",
  "productName",
  "companyAddress",
  "officialContactEmail",
  "officialContactPhone",
  "website",
  "tagline",
  "footerText",
  "primaryColor",
  "secondaryColor",
];
const PREFERENCE_FIELDS = [
  "platformTheme",
  "defaultTimezone",
  "dateFormat",
  "numberFormat",
];
const DATE_FORMATS = new Set(["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"]);
const NUMBER_FORMATS = new Set(["en-IN", "en-US"]);

const SOURCE_DEFAULTS = Object.freeze({
  companyName: "Alpha Auron Private Limited",
  productName: "AURON COLLECT",
  logoUrl: "/auron-logo.png",
  tagline: "Track Every Invoice. Follow Up Smarter. Collect Faster.",
  footerText: "Alpha Auron · AURON COLLECT",
  primaryColor: "#E50914",
  secondaryColor: "#94A3B8",
  platformTheme: "dark",
  defaultTimezone: "Asia/Kolkata",
});

export class PlatformSettingsError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = "PlatformSettingsError";
    this.status = status;
  }
}

const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const hasControlCharacters = (value) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

const validatePayload = (body, allowedFields, label) => {
  if (!isPlainObject(body)) {
    throw new PlatformSettingsError(`${label} must be an object.`);
  }
  const keys = Object.keys(body);
  if (!keys.length) {
    throw new PlatformSettingsError(`${label} must include at least one supported field.`);
  }
  if (keys.some((key) => !allowedFields.includes(key))) {
    throw new PlatformSettingsError(`${label} contains unsupported fields.`);
  }
};

const parseText = (
  value,
  field,
  { required = false, maxLength = 200, allowEmpty = false } = {},
) => {
  if (value === null && !required) return null;
  if (typeof value !== "string" || hasControlCharacters(value)) {
    throw new PlatformSettingsError(`${field} must be a valid string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new PlatformSettingsError(`${field} must be ${maxLength} characters or fewer.`);
  }
  if (!trimmed && required) {
    throw new PlatformSettingsError(`${field} is required.`);
  }
  return trimmed || (allowEmpty ? "" : null);
};

const parseSettingsPatch = (body, fields, label) => {
  validatePayload(body, fields, label);
  const patch = {};
  for (const [field, value] of Object.entries(body)) {
    switch (field) {
      case "companyName":
      case "productName":
        patch[field] = parseText(value, field, {
          required: true,
          maxLength: field === "companyName" ? 160 : 100,
        });
        break;
      case "companyAddress":
        patch[field] = parseText(value, field, { maxLength: 500 });
        break;
      case "officialContactEmail": {
        const email = parseText(value, field, { maxLength: 254 });
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new PlatformSettingsError(`${field} must be a valid email address.`);
        }
        patch[field] = email;
        break;
      }
      case "officialContactPhone": {
        const phone = parseText(value, field, { maxLength: 32 });
        if (phone && !/^\+?[0-9 ()-]{7,30}$/.test(phone)) {
          throw new PlatformSettingsError(`${field} must be a valid phone number.`);
        }
        patch[field] = phone;
        break;
      }
      case "website": {
        const website = parseText(value, field, { maxLength: 2048 });
        if (website) {
          let parsed;
          try {
            parsed = new URL(website);
          } catch {
            throw new PlatformSettingsError("website must be a valid HTTPS or HTTP URL.");
          }
          if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) {
            throw new PlatformSettingsError("website must be a valid HTTPS or HTTP URL.");
          }
        }
        patch[field] = website;
        break;
      }
      case "tagline":
        patch[field] = parseText(value, field, { maxLength: 240, allowEmpty: true });
        break;
      case "footerText":
        patch[field] = parseText(value, field, { maxLength: 240, allowEmpty: true });
        break;
      case "primaryColor":
      case "secondaryColor": {
        const color = parseText(value, field, { required: true, maxLength: 7 });
        if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
          throw new PlatformSettingsError(`${field} must be a six-digit hexadecimal colour.`);
        }
        patch[field] = color.toUpperCase();
        break;
      }
      case "platformTheme": {
        const theme = parseText(value, field, { required: true, maxLength: 16 });
        if (!["dark", "light"].includes(theme)) {
          throw new PlatformSettingsError("platformTheme must be dark or light.");
        }
        patch[field] = theme;
        break;
      }
      case "defaultTimezone": {
        const timezone = parseText(value, field, { required: true, maxLength: 80 });
        try {
          new Intl.DateTimeFormat("en", { timeZone: timezone });
        } catch {
          throw new PlatformSettingsError("defaultTimezone must be a supported IANA timezone.");
        }
        patch[field] = timezone;
        break;
      }
      case "dateFormat": {
        const dateFormat = parseText(value, field, { maxLength: 20 });
        if (dateFormat && !DATE_FORMATS.has(dateFormat)) {
          throw new PlatformSettingsError("dateFormat is not supported.");
        }
        patch[field] = dateFormat;
        break;
      }
      case "numberFormat": {
        const numberFormat = parseText(value, field, { maxLength: 20 });
        if (numberFormat && !NUMBER_FORMATS.has(numberFormat)) {
          throw new PlatformSettingsError("numberFormat is not supported.");
        }
        patch[field] = numberFormat;
        break;
      }
      default:
        throw new PlatformSettingsError(`${field} is not supported.`);
    }
  }
  return patch;
};

const nullable = (value) => value ?? null;

const serializeSettings = (row) => ({
  platformInformation: {
    companyName: row?.companyName ?? SOURCE_DEFAULTS.companyName,
    productName: row?.productName ?? SOURCE_DEFAULTS.productName,
    companyAddress: nullable(row?.companyAddress),
    officialContactEmail: nullable(row?.officialContactEmail),
    officialContactPhone: nullable(row?.officialContactPhone),
    website: nullable(row?.website),
    logoUrl: SOURCE_DEFAULTS.logoUrl,
    tagline: row?.tagline ?? SOURCE_DEFAULTS.tagline,
    footerText: row?.footerText ?? SOURCE_DEFAULTS.footerText,
  },
  branding: {
    primaryColor: row?.primaryColor ?? SOURCE_DEFAULTS.primaryColor,
    secondaryColor: row?.secondaryColor ?? SOURCE_DEFAULTS.secondaryColor,
    platformTheme: row?.platformTheme ?? SOURCE_DEFAULTS.platformTheme,
    logoUploadSupported: false,
  },
  applicationPreferences: {
    defaultTimezone: row?.defaultTimezone ?? SOURCE_DEFAULTS.defaultTimezone,
    dateFormat: nullable(row?.dateFormat),
    numberFormat: nullable(row?.numberFormat),
    defaultCurrency: "INR",
    defaultLanguage: "English",
    currencyEditable: false,
    languageEditable: false,
  },
  updatedAt: row?.updatedAt || null,
});

const failureResponse = (res, error, context) => {
  if (error instanceof PlatformSettingsError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }
  console.error(`${context} failed:`, error?.code || error?.name || "UnknownError");
  return res.status(500).json({
    success: false,
    message: "Unable to load or save platform settings.",
  });
};

const safeHost = (value) =>
  typeof value === "string" && /^[A-Za-z0-9.-]{1,253}$/.test(value.trim())
    ? value.trim()
    : null;

const safePort = (value) => {
  if (typeof value !== "string" || !/^\d{1,5}$/.test(value.trim())) return null;
  const port = Number(value);
  return port >= 1 && port <= 65535 ? port : null;
};

const parseSender = (value) => {
  if (typeof value !== "string" || hasControlCharacters(value)) {
    return { displayName: null, email: null };
  }
  const trimmed = value.trim();
  const bracketed = /^(.*?)\s*<([^<>]+)>$/.exec(trimmed);
  const displayName = bracketed?.[1]?.replace(/^["']|["']$/g, "").trim() || null;
  const email = (bracketed?.[2] || trimmed).trim();
  if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
    return { displayName: null, email: null };
  }
  return {
    displayName: displayName?.slice(0, 120) || null,
    email,
  };
};

const planConfiguration = (plans) => {
  const projected = plans.map(projectSubscriptionPlanForCatalog);
  const currencies = [...new Set(projected.map((plan) =>
    String(plan.currency || "").toUpperCase(),
  ).filter(Boolean))].sort();
  const billingCycles = new Set(["MONTHLY"]);
  if (projected.some((plan) =>
    plan.isActive &&
    plan.pricingStatus === "APPROVED" &&
    plan.yearlyPrice != null,
  )) {
    billingCycles.add("YEARLY");
  }
  return {
    plans: projected.map((plan) => ({
      id: plan.id,
      code: plan.code,
      name: plan.name,
      monthlyPrice: plan.monthlyPrice == null ? null : String(plan.monthlyPrice),
      yearlyPrice: plan.yearlyPrice == null ? null : String(plan.yearlyPrice),
      currency: String(plan.currency || "").toUpperCase(),
      active: Boolean(plan.isActive),
      pricingStatus: plan.pricingStatus || null,
    })),
    supportedBillingCurrencies: currencies,
    supportedBillingCycles: [...billingCycles],
    renewal: {
      enabled: true,
      maxAttempts: MAX_RENEWAL_ATTEMPTS,
      retryDelayDays: RENEWAL_RETRY_DELAY_DAYS,
    },
    trialConfiguration: {
      perSubscriptionTrialDatesSupported: true,
      centralTrialPolicyConfigured: false,
    },
    editableHere: false,
  };
};

export const createPlatformAdminSettingsController = ({
  db = prisma,
  env = process.env,
} = {}) => {
  const getPlatformSettings = async (_req, res) => {
    try {
      const row = await db.platformSettings.findUnique({
        where: { id: PLATFORM_SETTINGS_ID },
      });
      return res.status(200).json({
        success: true,
        settings: serializeSettings(row),
        capabilities: {
          maintenanceModeSupported: false,
          systemFeatureFlagsSupported: false,
          globalLogoUploadSupported: false,
          companyInformationEditable: true,
          platformPreferencesEditable: true,
        },
      });
    } catch (error) {
      return failureResponse(res, error, "Platform settings read");
    }
  };

  const saveSettings = (fields, section) => async (req, res) => {
    try {
      const patch = parseSettingsPatch(req.body, fields, section);
      const updated = await db.$transaction(async (tx) => {
        const row = await tx.platformSettings.upsert({
          where: { id: PLATFORM_SETTINGS_ID },
          create: { id: PLATFORM_SETTINGS_ID, ...patch },
          update: patch,
        });
        await writePlatformAuditLog(tx, {
          platformAdminId: req.platformAdmin.id,
          action: "PLATFORM_SETTINGS_UPDATED",
          entityType: "PLATFORM_SETTINGS",
          entityId: PLATFORM_SETTINGS_ID,
          metadata: {
            section,
            updatedFields: Object.keys(patch).sort(),
          },
        });
        return row;
      });
      return res.status(200).json({
        success: true,
        message: "Platform settings updated.",
        settings: serializeSettings(updated),
      });
    } catch (error) {
      return failureResponse(res, error, "Platform settings update");
    }
  };

  const getSecurityConfiguration = async (_req, res) => {
    try {
      const [activeAdmins, mfaEnabledAdmins] = await Promise.all([
        db.platformAdmin.count({ where: { isActive: true } }),
        db.platformAdmin.count({ where: { isActive: true, mfaEnabled: true } }),
      ]);
      return res.status(200).json({
        success: true,
        security: {
          mfa: { mandatory: true, enforcedForSessions: true },
          session: {
            absoluteLifetimeMinutes: PLATFORM_ADMIN_SESSION_TTL_MS / 60_000,
            mfaEnrollmentLifetimeMinutes: PLATFORM_ADMIN_SETUP_TTL_MS / 60_000,
          },
          loginSecurity: {
            failedAttemptsBeforeLockout: PLATFORM_ADMIN_LOGIN_FAILURE_LIMIT,
            lockoutMinutes: PLATFORM_ADMIN_ACCOUNT_LOCKOUT_MS / 60_000,
            authenticationRateLimit: {
              requests: PLATFORM_ADMIN_AUTH_RATE_LIMIT,
              windowMinutes: PLATFORM_ADMIN_RATE_LIMIT_WINDOW_MS / 60_000,
            },
            mfaRateLimit: {
              requests: PLATFORM_ADMIN_MFA_RATE_LIMIT,
              windowMinutes: PLATFORM_ADMIN_RATE_LIMIT_WINDOW_MS / 60_000,
            },
          },
          passwordSecurity: {
            hashAlgorithm: "bcrypt",
            hashWorkFactor: 12,
            bootstrapPolicy: {
              minimumCharacters: 12,
              maximumUtf8Bytes: 72,
              requiredCharacterClasses: 3,
              availableCharacterClasses: 4,
            },
          },
          accountSecurity: {
            activeAdministrators: activeAdmins,
            activeAdministratorsWithMfa: mfaEnabledAdmins,
            activeAdministratorsWithoutMfa: Math.max(0, activeAdmins - mfaEnabledAdmins),
          },
          editableHere: false,
        },
      });
    } catch (error) {
      return failureResponse(res, error, "Platform security configuration");
    }
  };

  const getEmailConfiguration = async (_req, res) => {
    try {
      const missingVariables = getMissingSmtpConfiguration(env);
      const configured = isSmtpConfigurationPresent(env);
      const sender = parseSender(env.EMAIL_FROM);
      return res.status(200).json({
        success: true,
        email: {
          provider: "SMTP",
          host: safeHost(env.SMTP_HOST),
          port: safePort(env.SMTP_PORT),
          senderDisplayName: sender.displayName,
          senderEmail: sender.email,
          configurationStatus: configured ? "VALID" : "INCOMPLETE",
          missingConfigurationVariables: missingVariables,
          productionEmailAvailable: env.NODE_ENV === "production" && configured,
          transportSecurity: "TLS 1.2 or newer",
          channel: "EMAIL",
          editableHere: false,
          secretValuesReturned: false,
        },
      });
    } catch (error) {
      return failureResponse(res, error, "Platform email configuration");
    }
  };

  const getSubscriptionConfiguration = async (_req, res) => {
    try {
      const plans = await db.subscriptionPlan.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          code: true,
          name: true,
          monthlyPrice: true,
          yearlyPrice: true,
          currency: true,
          isActive: true,
          pricingStatus: true,
        },
      });
      const existingCodes = new Set(plans.map((plan) => plan.code));
      const withOfficialCatalog = [
        ...plans,
        ...Object.values(OFFICIAL_SUBSCRIPTION_PLANS)
          .filter((official) => !existingCodes.has(official.code))
          .map((official) => ({
            ...official,
            id: null,
            isActive: false,
            pricingStatus: "NOT_PERSISTED",
          })),
      ];
      return res.status(200).json({
        success: true,
        subscription: planConfiguration(withOfficialCatalog),
      });
    } catch (error) {
      return failureResponse(res, error, "Platform subscription configuration");
    }
  };

  return {
    getPlatformSettings,
    updatePlatformInformation: saveSettings(INFORMATION_FIELDS, "platform-information"),
    updateApplicationPreferences: saveSettings(PREFERENCE_FIELDS, "application-preferences"),
    getSecurityConfiguration,
    getEmailConfiguration,
    getSubscriptionConfiguration,
  };
};

export const {
  getPlatformSettings,
  updatePlatformInformation,
  updateApplicationPreferences,
  getSecurityConfiguration,
  getEmailConfiguration,
  getSubscriptionConfiguration,
} = createPlatformAdminSettingsController();
