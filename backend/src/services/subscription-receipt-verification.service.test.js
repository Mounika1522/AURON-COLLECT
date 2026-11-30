import assert from "node:assert/strict";
import test from "node:test";
import {
  createReceiptVerificationToken,
  verifyReceiptVerificationToken
} from "./subscription-receipt-verification.service.js";

test("receipt verification tokens are scoped, signed, and reject tampering", () => {
  const pdfSha256 = "a".repeat(64);
  const token = createReceiptVerificationToken({
    type: "customer",
    recordId: "customer-receipt-1",
    pdfSha256
  });

  assert.deepEqual(
    verifyReceiptVerificationToken(token, { pdfSha256 }),
    { type: "customer", recordId: "customer-receipt-1" }
  );
  assert.equal(
    verifyReceiptVerificationToken(token, {
      expectedType: "organization",
      pdfSha256
    }),
    null
  );
  assert.equal(
    verifyReceiptVerificationToken(token, { pdfSha256: "c".repeat(64) }),
    null
  );
  assert.equal(
    verifyReceiptVerificationToken(`${token.slice(0, -1)}x`, { pdfSha256 }),
    null
  );
});
