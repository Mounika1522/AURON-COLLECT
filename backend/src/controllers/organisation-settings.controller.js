import prisma from "../config/prisma.js";
import {
  readOrganisationLogo,
  removeOrganisationLogo,
  saveOrganisationLogo,
} from "../services/organisation-logo-storage.js";
import {
  isSettingsSetupComplete,
  OrganisationSettingsError,
  serializeOrganisationSettings,
  validateSettingsPatch,
} from "../services/organisation-settings.service.js";

const ADMIN_ROLES = new Set(["OWNER", "ADMIN"]);
const LOGO_SIGNATURES = {
  "image/png": (buffer) =>
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ),
  "image/jpeg": (buffer) =>
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff,
  "image/webp": (buffer) =>
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP",
};

const sendFailure = (res, error) => {
  if (error instanceof OrganisationSettingsError) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
    });
  }

  console.error("Organisation settings request failed:", error);
  return res.status(500).json({
    success: false,
    message: "Unable to process organisation settings.",
  });
};

const ensureSettings = (db, organisationId) =>
  db.organisationSettings.upsert({
    where: { organisationId },
    create: { organisationId },
    update: {},
  });

export const createOrganisationSettingsController = ({
  db = prisma,
  storage = {
    save: saveOrganisationLogo,
    read: readOrganisationLogo,
    remove: removeOrganisationLogo,
  },
} = {}) => ({
  getSettings: async (req, res) => {
    try {
      const settings = await ensureSettings(db, req.user.organisationId);
      return res.json({
        success: true,
        settings: serializeOrganisationSettings(settings),
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  updateSettings: async (req, res) => {
    try {
      const organisationId = req.user.organisationId;
      const patch = validateSettingsPatch(req.body, req.user.role);
      const current = await ensureSettings(db, organisationId);
      const next = {
        ...current,
        ...patch,
      };
      const settings = await db.organisationSettings.update({
        where: { organisationId },
        data: {
          ...patch,
          setupComplete: isSettingsSetupComplete(next),
        },
      });

      return res.json({
        success: true,
        message: "Organisation settings saved.",
        settings: serializeOrganisationSettings(settings),
      });
    } catch (error) {
      return sendFailure(res, error);
    }
  },

  saveLogo: async (req, res) => {
    let storageKey;
    try {
      if (!ADMIN_ROLES.has(String(req.user.role || "").toUpperCase())) {
        throw new OrganisationSettingsError(
          "Only organisation owners and administrators can change the logo.",
          403,
        );
      }

      const file = req.file;
      if (!file?.buffer || !LOGO_SIGNATURES[file.mimetype]?.(file.buffer)) {
        throw new OrganisationSettingsError(
          "Logo must be a valid PNG, JPEG, or WebP image.",
        );
      }

      const organisationId = req.user.organisationId;
      storageKey = await storage.save(
        organisationId,
        file.buffer,
        file.mimetype,
      );
      await ensureSettings(db, organisationId);
      const updated = await db.organisationSettings.update({
        where: { organisationId },
        data: { logoStorageKey: storageKey },
      });

      return res.status(201).json({
        success: true,
        message: "Organisation logo uploaded.",
        settings: serializeOrganisationSettings(updated),
      });
    } catch (error) {
      if (storageKey) {
        try {
          await storage.remove(storageKey, req.user.organisationId);
        } catch (cleanupError) {
          console.error("Unable to clean up failed organisation logo upload:", cleanupError);
        }
      }
      return sendFailure(res, error);
    }
  },

  getLogo: async (req, res) => {
    try {
      const settings = await db.organisationSettings.findUnique({
        where: { organisationId: req.user.organisationId },
        select: { logoStorageKey: true },
      });
      if (!settings?.logoStorageKey) {
        return res.status(404).json({
          success: false,
          message: "No organisation logo has been uploaded.",
        });
      }

      const logo = await storage.read(
        settings.logoStorageKey,
        req.user.organisationId,
      );
      res.set("Content-Type", logo.mimeType);
      res.set("X-Content-Type-Options", "nosniff");
      res.set("Cache-Control", "private, max-age=300");
      return res.send(logo.buffer);
    } catch (error) {
      if (error.code === "ENOENT") {
        return res.status(404).json({
          success: false,
          message: "Organisation logo is unavailable.",
        });
      }
      return sendFailure(res, error);
    }
  },
});

const controller = createOrganisationSettingsController();

export const {
  getSettings,
  updateSettings,
  saveLogo,
  getLogo,
} = controller;
