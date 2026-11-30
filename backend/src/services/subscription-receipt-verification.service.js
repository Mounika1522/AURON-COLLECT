import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_VERSION = "receipt-v1";
const RECEIPT_TYPES = new Set(["customer", "organization"]);

const getPdfHashKey = (pdfSha256) => {
  if (typeof pdfSha256 !== "string" || !/^[a-f0-9]{64}$/i.test(pdfSha256)) {
    throw new Error("A valid source receipt PDF hash is required for verification.");
  }
  return pdfSha256;
};

const signatureFor = (type, recordId, pdfSha256) =>
  createHmac("sha256", getPdfHashKey(pdfSha256))
    .update(`auron-collect-subscription-receipt:${TOKEN_VERSION}:${type}:${recordId}`)
    .digest("base64url");

export const createReceiptVerificationToken = ({
  type,
  recordId,
  pdfSha256
}) => {
  if (!RECEIPT_TYPES.has(type) || typeof recordId !== "string" || !recordId) {
    throw new Error("A receipt type and record ID are required.");
  }
  const encodedId = Buffer.from(recordId).toString("base64url");
  return `${TOKEN_VERSION}.${type}.${encodedId}.${signatureFor(type, recordId, pdfSha256)}`;
};

export const parseReceiptVerificationToken = (token, { expectedType } = {}) => {
  if (typeof token !== "string") return null;
  const match = token.match(
    /^receipt-v1\.(customer|organization)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/
  );
  if (!match) return null;

  const [, type, encodedId] = match;
  if (expectedType && type !== expectedType) return null;

  let recordId;
  try {
    const idBytes = Buffer.from(encodedId, "base64url");
    recordId = idBytes.toString("utf8");
    if (!recordId || Buffer.from(recordId).toString("base64url") !== encodedId) {
      return null;
    }
  } catch {
    return null;
  }

  return { type, recordId };
};

export const verifyReceiptVerificationToken = (
  token,
  { expectedType, pdfSha256 } = {}
) => {
  const parsed = parseReceiptVerificationToken(token, { expectedType });
  if (!parsed) return null;

  let expectedSignature;
  try {
    expectedSignature = Buffer.from(
      signatureFor(parsed.type, parsed.recordId, pdfSha256),
      "base64url"
    );
  } catch {
    return null;
  }
  const suppliedSignature = Buffer.from(token.split(".")[3], "base64url");
  if (
    suppliedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(suppliedSignature, expectedSignature)
  ) {
    return null;
  }

  return parsed;
};
