import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  createRecoveryCodes,
  decryptMfaSecret,
  encryptMfaSecret,
  generateTotpCode,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode,
} from "./platform-admin-crypto.service.js";

test("TOTP generation follows the RFC 6238 SHA-1 test vector", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(generateTotpCode(secret, 59_000), "287082");
  assert.equal(verifyTotpCode(secret, "287082", 59_000), true);
  assert.equal(verifyTotpCode(secret, "000000", 59_000), false);
  assert.equal(verifyTotpCode(secret, "287082x", 59_000), false);
});

test("MFA secrets are encrypted with an authenticated 256-bit key", () => {
  const previousKey = process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY;
  process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY =
    crypto.randomBytes(32).toString("base64");
  try {
    const secret = generateTotpSecret();
    const encrypted = encryptMfaSecret(secret);
    assert.notEqual(encrypted, secret);
    assert.equal(decryptMfaSecret(encrypted), secret);
    assert.throws(() => decryptMfaSecret(encrypted.slice(0, -4)));
  } finally {
    if (previousKey === undefined) delete process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY;
    else process.env.PLATFORM_ADMIN_MFA_ENCRYPTION_KEY = previousKey;
  }
});

test("recovery codes are high-entropy and stored as one-way hashes", () => {
  const codes = createRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.every((code) => /^[A-F0-9]{8}(?:-[A-F0-9]{8}){3}$/.test(code)));
  assert.notEqual(hashRecoveryCode(codes[0]), codes[0]);
  assert.equal(hashRecoveryCode(codes[0]), hashRecoveryCode(codes[0].toLowerCase()));
});
