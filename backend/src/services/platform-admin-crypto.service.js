import crypto from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BASE32_LOOKUP = new Map(
  [...BASE32_ALPHABET].map((character, index) => [character, index]),
);
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;

const encodeBase32 = (value) => {
  let bits = 0;
  let accumulator = 0;
  let encoded = "";

  for (const byte of value) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      encoded += BASE32_ALPHABET[(accumulator >>> (bits - 5)) & 31];
      bits -= 5;
    }
    accumulator &= (1 << bits) - 1;
  }

  if (bits > 0) {
    encoded += BASE32_ALPHABET[(accumulator << (5 - bits)) & 31];
  }
  return encoded;
};

const decodeBase32 = (value) => {
  const normalized = value.replace(/=+$/, "").toUpperCase();
  if (!normalized || !/^[A-Z2-7]+$/.test(normalized)) {
    throw new Error("Invalid TOTP secret.");
  }

  let bits = 0;
  let accumulator = 0;
  const bytes = [];
  for (const character of normalized) {
    accumulator = (accumulator << 5) | BASE32_LOOKUP.get(character);
    bits += 5;
    if (bits >= 8) {
      bytes.push((accumulator >>> (bits - 8)) & 255);
      bits -= 8;
    }
    accumulator &= (1 << bits) - 1;
  }
  return Buffer.from(bytes);
};

const getMfaEncryptionKey = () => {
  const value = process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY;
  if (!value) {
    throw new Error("PLATFORM_ADMIN_MFA_ENCRYPTION_KEY is not configured.");
  }

  const key = Buffer.from(value.trim(), "base64");
  if (
    key.length !== 32 ||
    key.toString("base64").replace(/=+$/, "") !== value.trim().replace(/=+$/, "")
  ) {
    throw new Error("PLATFORM_ADMIN_MFA_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }
  return key;
};

export const generateTotpSecret = () =>
  encodeBase32(crypto.randomBytes(20));

export const generateTotpCode = (secret, timestamp = Date.now()) => {
  const counter = BigInt(Math.floor(timestamp / 1000 / TOTP_PERIOD_SECONDS));
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(counter);
  const digest = crypto
    .createHmac("sha1", decodeBase32(secret))
    .update(counterBuffer)
    .digest();
  const offset = digest[digest.length - 1] & 15;
  const binary =
    ((digest[offset] & 127) << 24) |
    ((digest[offset + 1] & 255) << 16) |
    ((digest[offset + 2] & 255) << 8) |
    (digest[offset + 3] & 255);
  return String(binary % (10 ** TOTP_DIGITS)).padStart(TOTP_DIGITS, "0");
};

export const getVerifiedTotpCounter = (secret, code, timestamp = Date.now()) => {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const submitted = Buffer.from(code);
  let matchedCounter = null;
  for (const offset of [-1, 0, 1]) {
    const stepTimestamp =
      timestamp + offset * TOTP_PERIOD_SECONDS * 1000;
    if (stepTimestamp < 0) continue;
    const expected = Buffer.from(generateTotpCode(secret, stepTimestamp));
    if (crypto.timingSafeEqual(submitted, expected)) {
      matchedCounter = BigInt(
        Math.floor(stepTimestamp / 1000 / TOTP_PERIOD_SECONDS),
      );
    }
  }
  return matchedCounter;
};

export const verifyTotpCode = (secret, code, timestamp = Date.now()) =>
  getVerifiedTotpCounter(secret, code, timestamp) !== null;

export const encryptMfaSecret = (secret, context = "platform-admin") => {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    getMfaEncryptionKey(),
    nonce,
  );
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    nonce.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
};

export const decryptMfaSecret = (
  encryptedSecret,
  context = "platform-admin",
) => {
  const [version, nonceValue, tagValue, ciphertextValue] =
    String(encryptedSecret || "").split(".");
  if (
    version !== "v1" ||
    !nonceValue ||
    !tagValue ||
    !ciphertextValue
  ) {
    throw new Error("Invalid encrypted MFA secret.");
  }

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getMfaEncryptionKey(),
    Buffer.from(nonceValue, "base64url"),
  );
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");
};

export const createOtpAuthUrl = (email, secret) => {
  const issuer = "Alpha Auron";
  const label = `${issuer}:${email}`;
  const parameters = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${parameters.toString()}`;
};

export const createRecoveryCodes = (count = 10) =>
  Array.from({ length: count }, () => {
    const value = crypto.randomBytes(16).toString("hex").toUpperCase();
    return value.match(/.{1,8}/g).join("-");
  });

export const hashRecoveryCode = (code) =>
  crypto
    .createHash("sha256")
    .update(String(code).replace(/-/g, "").toUpperCase())
    .digest("hex");
