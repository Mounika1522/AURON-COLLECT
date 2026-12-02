import express from "express";
import multer from "multer";
import authMiddleware from "../middleware/auth.middleware.js";
import {
  getLogo,
  getSettings,
  saveLogo,
  updateSettings,
} from "../controllers/organisation-settings.controller.js";

const router = express.Router();
const allowedLogoTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const uploadLogo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!allowedLogoTypes.has(file.mimetype)) {
      return callback(new Error("Only PNG, JPEG, or WebP logo files are allowed."));
    }
    return callback(null, true);
  },
});

const handleLogoUpload = (req, res, next) => {
  uploadLogo.single("logo")(req, res, (error) => {
    if (!error) return next();

    const status = error instanceof multer.MulterError &&
      error.code === "LIMIT_FILE_SIZE"
      ? 413
      : 400;
    return res.status(status).json({
      success: false,
      message: status === 413
        ? "Logo file must be 2 MB or smaller."
        : error.message,
    });
  });
};

router.use(authMiddleware);

router.get("/logo", getLogo);
router.get("/", getSettings);
router.patch("/", updateSettings);
router.post("/logo", handleLogoUpload, saveLogo);

export default router;
