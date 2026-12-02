import bcrypt from "bcryptjs";
import { pathToFileURL } from "node:url";
import prisma from "../src/config/prisma.js";
import { isStrongStaffPassword } from "../src/services/staff-password-policy.js";
import { normalizePlatformAdminEmail } from "../src/services/platform-admin-auth.service.js";

const requiredValue = (name) => {
  const value = process.env[name];
  if (!value?.trim()) throw new Error(`${name} is required.`);
  return value.trim();
};

const provisionFirstPlatformAdmin = async () => {
  const email = normalizePlatformAdminEmail(
    requiredValue("PLATFORM_ADMIN_BOOTSTRAP_EMAIL"),
  );
  const approvedEmail = normalizePlatformAdminEmail(
    requiredValue("PLATFORM_ADMIN_BOOTSTRAP_APPROVED_EMAIL"),
  );
  const password = process.env.PLATFORM_ADMIN_BOOTSTRAP_PASSWORD;
  if (!password) throw new Error("PLATFORM_ADMIN_BOOTSTRAP_PASSWORD is required.");
  const confirmation = requiredValue("PLATFORM_ADMIN_BOOTSTRAP_CONFIRMATION");
  const allowedDomains = requiredValue("PLATFORM_ADMIN_ALLOWED_EMAIL_DOMAINS")
    .split(",")
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);
  const domain = email.split("@")[1];

  if (
    email !== approvedEmail ||
    !allowedDomains.includes(domain) ||
    confirmation !== "CREATE_FIRST_PLATFORM_ADMIN" ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new Error("Platform administrator bootstrap approval was not verified.");
  }
  if (!isStrongStaffPassword(password)) {
    throw new Error("Bootstrap password does not meet the approved password policy.");
  }
  if (
    !process.env.PLATFORM_ADMIN_JWT_SECRET ||
    Buffer.byteLength(process.env.PLATFORM_ADMIN_JWT_SECRET, "utf8") < 32
  ) {
    throw new Error("PLATFORM_ADMIN_JWT_SECRET must contain at least 32 characters.");
  }
  const encryptionKeyValue =
    process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY?.trim() || "";
  const encryptionKey = Buffer.from(encryptionKeyValue, "base64");
  if (
    encryptionKey.length !== 32 ||
    encryptionKey.toString("base64").replace(/=+$/, "") !==
      encryptionKeyValue.replace(/=+$/, "")
  ) {
    throw new Error("PLATFORM_ADMIN_MFA_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.$transaction(async (tx) => {
    const existingAdmins = await tx.platformAdmin.count();
    if (existingAdmins !== 0) {
      throw new Error("Initial platform administrator provisioning is already complete.");
    }
    await tx.platformAdmin.create({
      data: {
        email,
        passwordHash,
        isActive: true,
        mfaEnabled: false,
        role: "PLATFORM_ADMIN",
        permissions: [],
      },
    });
  }, { isolationLevel: "Serializable" });
  console.log("The first platform administrator was provisioned. MFA enrollment is required at first sign-in.");
};

const isDirectExecution =
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url;

if (isDirectExecution) {
  provisionFirstPlatformAdmin()
    .catch((error) => {
      console.error("Platform administrator provisioning failed:", error.message);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}

export { provisionFirstPlatformAdmin };
