import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { sendTrackedCustomerEmail } from "./customer-email-delivery.service.js";
import {
  buildOrganizationSubscriptionReceiptPdf,
  findVerifiedOrganizationSubscriptionReceipt,
  getOrganizationSubscriptionReceiptPdf,
  sendOrganizationSubscriptionReceiptEmail
} from "./organization-subscription-receipt.service.js";
import { isBrandedSubscriptionReceiptPdf } from "./subscription-receipt-pdf.service.js";
import zlib from "node:zlib";

const mailEnv = {
  NODE_ENV: "production",
  SMTP_HOST: "smtp.example.invalid",
  SMTP_PORT: "587",
  SMTP_USER: "sender@example.invalid",
  SMTP_PASS: "test-only-password",
  EMAIL_FROM: "Auron Collect <sender@example.invalid>"
};

const createDatabase = (payment, existingReceipt = null) => {
  const receipts = new Map(
    existingReceipt ? [[payment.id, existingReceipt]] : []
  );
  const attempts = new Map();
  return {
    receipts,
    attempts,
    billingPayment: {
      findFirst: async ({ where }) =>
        payment.status === where.status &&
        (!where.organisationId || payment.organisationId === where.organisationId)
          ? payment
          : null
    },
    billingPaymentReceipt: {
      findUnique: async ({ where }) => receipts.get(where.paymentId) || null,
      create: async ({ data }) => {
        if (receipts.has(data.paymentId)) {
          const error = new Error("Unique receipt");
          error.code = "P2002";
          throw error;
        }
        const receipt = { id: "receipt-1", ...data };
        receipts.set(data.paymentId, receipt);
        return receipt;
      }
    },
    emailDeliveryAttempt: {
      findUnique: async ({ where }) => attempts.get(where.billingPaymentId) || null,
      create: async ({ data }) => {
        if (attempts.has(data.billingPaymentId)) {
          const error = new Error("Unique email attempt");
          error.code = "P2002";
          throw error;
        }
        const attempt = { id: "attempt-1", ...data };
        attempts.set(data.billingPaymentId, attempt);
        return attempt;
      },
      update: async ({ where, data }) => {
        const attempt = [...attempts.values()].find(({ id }) => id === where.id);
        Object.assign(attempt, data);
        return attempt;
      }
    }
  };
};

const paidPayment = () => ({
  id: "billing-payment-1",
  organisationId: "org-1",
  customerId: "customer-1",
  amount: "999.00",
  currency: "INR",
  status: "PAID",
  paymentMethod: "card",
  billingCycle: "MONTHLY",
  paidAt: new Date("2026-11-27T06:00:00.000Z"),
  effectiveAt: new Date("2026-11-27T06:00:00.000Z"),
  periodEndsAt: new Date("2026-12-27T06:00:00.000Z"),
  razorpayPaymentId: "pay_test_1",
  plan: { name: "Starter", description: "Core invoice collection tools" },
  razorpayOrderId: "order_test_1",
  subscriptionId: "subscription-1",
  invoice: {
    id: "invoice-1",
    invoiceNumber: "AC-202611-PAYMENT-1",
    createdAt: new Date("2026-11-27T06:00:00.000Z")
  },
  organisation: { name: "Auron Test Organisation" },
  customer: {
    name: "Verified Contact",
    portalAccount: {
      id: "account-1",
      fullName: "Verified Contact",
      email: "verified@example.invalid",
      emailVerifiedAt: new Date("2026-11-01T00:00:00.000Z")
    }
  }
});

const extractPdfText = (pdf) => {
  let offset = 0;
  let text = "";
  while ((offset = pdf.indexOf(Buffer.from("stream"), offset)) >= 0) {
    let start = offset + Buffer.byteLength("stream");
    if (pdf[start] === 13) start += 1;
    if (pdf[start] === 10) start += 1;
    const end = pdf.indexOf(Buffer.from("endstream"), start);
    if (end < 0) break;
    let contentEnd = end;
    while (contentEnd > start && [10, 13].includes(pdf[contentEnd - 1])) {
      contentEnd -= 1;
    }
    try {
      const content = zlib.inflateSync(pdf.subarray(start, contentEnd)).toString("latin1");
      for (const array of content.matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
        text += [...array[1].matchAll(/<([a-f0-9]+)>/gi)]
          .map(([, hex]) => Buffer.from(hex, "hex").toString("utf8"))
          .join("") + "\n";
      }
    } catch {
      // Other compressed PDF streams contain image data rather than text.
    }
    offset = end + Buffer.byteLength("endstream");
  }
  return text;
};

const withVerificationSecret = async (callback) => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "organization-receipt-test-secret";
  try {
    return await callback();
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
};

test("organization subscription receipt PDF uses the shared branded layout", async () => {
  const verificationUrl =
    `https://api.example.test/api/receipts/verify/${"a".repeat(43)}`;
  const pdf = await buildOrganizationSubscriptionReceiptPdf(
    paidPayment(),
    verificationUrl
  );
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  const text = extractPdfText(pdf);
  for (const expected of [
    "Alpha Auron Private Limited",
    "AURON COLLECT",
    "Track Every Invoice. Follow Up Smarter. Collect Faster.",
    "AC-202611-PAYMENT-1",
    "order_test_1",
    "pay_test_1",
    "Auron Test Organisation",
    "Core invoice collection tools",
    "Starter",
    "INR 999.00",
    "SCAN TO VERIFY RECEIPT",
    "Thank you for choosing AURON COLLECT"
  ]) {
    assert.ok(text.includes(expected), `receipt PDF should contain ${expected}`);
  }
  assert.ok(pdf.includes(Buffer.from("/Subtype /Image")));
  assert.equal(isBrandedSubscriptionReceiptPdf(pdf), true);
});

test("organization receipt download returns the stored shared PDF bytes", async () => {
  const payment = paidPayment();
  const db = createDatabase(payment);
  const downloaded = await withVerificationSecret(() =>
    getOrganizationSubscriptionReceiptPdf(
      payment.id,
      payment.organisationId,
      {
        db,
        buildPdf: buildOrganizationSubscriptionReceiptPdf,
        verificationOrigin: "https://api.example.test"
      }
    )
  );
  const repeatedDownload = await withVerificationSecret(() =>
    getOrganizationSubscriptionReceiptPdf(
      payment.id,
      payment.organisationId,
      {
        db,
        buildPdf: buildOrganizationSubscriptionReceiptPdf,
        verificationOrigin: "https://api.example.test"
      }
    )
  );

  assert.equal(downloaded.invoiceNumber, payment.invoice.invoiceNumber);
  assert.equal(downloaded.pdfBytes.subarray(0, 5).toString(), "%PDF-");
  assert.equal(downloaded.reissued, false);
  assert.equal(isBrandedSubscriptionReceiptPdf(downloaded.pdfBytes), true);
  assert.deepEqual(repeatedDownload.pdfBytes, downloaded.pdfBytes);
});

test("old organization receipts return a labelled branded copy without changing stored bytes", async () => {
  const payment = paidPayment();
  const originalPdf = Buffer.from("%PDF-legacy-unbranded-organization-receipt");
  const originalHash = createHash("sha256").update(originalPdf).digest("hex");
  const originalReceipt = {
    id: "org-receipt-old",
    paymentId: payment.id,
    receiptNumber: payment.invoice.invoiceNumber,
    pdfBytes: originalPdf,
    pdfSha256: originalHash
  };
  const db = createDatabase(payment, originalReceipt);
  const before = {
    amount: payment.amount,
    invoiceNumber: payment.invoice.invoiceNumber,
    issueDate: payment.invoice.createdAt,
    transactionId: payment.razorpayPaymentId
  };
  let reissueVerificationUrl;

  const download = await withVerificationSecret(() =>
    getOrganizationSubscriptionReceiptPdf(
      payment.id,
      payment.organisationId,
      {
        db,
        verificationOrigin: "https://api.example.test",
        buildPdf: async (sourcePayment, url, options) => {
          reissueVerificationUrl = url;
          assert.equal(options.reissuedCopy, true);
          assert.equal(options.receiptNumber, originalReceipt.receiptNumber);
          return buildOrganizationSubscriptionReceiptPdf(
            sourcePayment,
            url,
            options
          );
        }
      }
    )
  );

  const text = extractPdfText(download.pdfBytes);
  assert.equal(download.reissued, true);
  assert.equal(download.invoiceNumber, originalReceipt.receiptNumber);
  assert.ok(text.includes("BRANDED REISSUED COPY"));
  assert.ok(text.includes(originalReceipt.receiptNumber));
  assert.ok(text.includes("27 Nov 2026"));
  assert.ok(text.includes("INR 999.00"));
  assert.ok(text.includes(payment.razorpayPaymentId));
  assert.ok(isBrandedSubscriptionReceiptPdf(download.pdfBytes));
  assert.deepEqual(db.receipts.get(payment.id).pdfBytes, originalPdf);
  assert.equal(db.receipts.get(payment.id).pdfSha256, originalHash);
  assert.deepEqual({
    amount: payment.amount,
    invoiceNumber: payment.invoice.invoiceNumber,
    issueDate: payment.invoice.createdAt,
    transactionId: payment.razorpayPaymentId
  }, before);

  const token = new URL(reissueVerificationUrl).pathname.split("/").pop();
  const receiptHash = db.receipts.get(payment.id).pdfSha256;
  const verified = await withVerificationSecret(() =>
    findVerifiedOrganizationSubscriptionReceipt(token, {
      billingPaymentReceipt: {
        findFirst: async ({ where }) => {
          assert.deepEqual(where, {
            paymentId: payment.id,
            payment: { status: "PAID" }
          });
          return {
            receiptNumber: originalReceipt.receiptNumber,
            pdfSha256: receiptHash,
            payment: {
              razorpayPaymentId: payment.razorpayPaymentId,
              amount: payment.amount,
              currency: payment.currency,
              paidAt: payment.paidAt,
              paymentMethod: payment.paymentMethod
            }
          };
        }
      }
    })
  );
  assert.equal(verified.receiptNumber, originalReceipt.receiptNumber);
  assert.equal(verified.transactionId, payment.razorpayPaymentId);
});

test("new organization receipt keeps its existing hashed QR verification", async () => {
  const payment = paidPayment();
  const db = createDatabase(payment);
  let verificationUrl;
  await withVerificationSecret(() =>
    getOrganizationSubscriptionReceiptPdf(payment.id, payment.organisationId, {
      db,
      verificationOrigin: "https://api.example.test",
      buildPdf: async (sourcePayment, url) => {
        verificationUrl = url;
        return buildOrganizationSubscriptionReceiptPdf(sourcePayment, url);
      }
    })
  );

  const token = new URL(verificationUrl).pathname.split("/").pop();
  const tokenHash = createHash("sha256").update(token).digest("hex");
  assert.equal(db.receipts.get(payment.id).verificationTokenHash, tokenHash);

  const verified = await withVerificationSecret(() =>
    findVerifiedOrganizationSubscriptionReceipt(token, {
      billingPaymentReceipt: {
        findFirst: async ({ where }) => {
          assert.equal(where.verificationTokenHash, tokenHash);
          assert.deepEqual(where.payment, { status: "PAID" });
          return {
            receiptNumber: payment.invoice.invoiceNumber,
            payment: {
              razorpayPaymentId: payment.razorpayPaymentId,
              amount: payment.amount,
              currency: payment.currency,
              paidAt: payment.paidAt,
              paymentMethod: "card"
            }
          };
        }
      }
    })
  );

  assert.deepEqual(verified, {
    receiptNumber: payment.invoice.invoiceNumber,
    transactionId: payment.razorpayPaymentId,
    amount: payment.amount,
    currency: payment.currency,
    paidAt: payment.paidAt,
    paymentMethod: "card"
  });
  assert.equal(JSON.stringify(verified).includes(payment.organisation.name), false);
  assert.equal(await findVerifiedOrganizationSubscriptionReceipt("invalid", db), null);
});

test("paid organization subscription emails the stored official PDF once", async () => {
  const payment = paidPayment();
  const db = createDatabase(payment);
  const sent = [];
  let pdfBuilds = 0;
  const deliver = (email, options) => sendTrackedCustomerEmail(email, {
    ...options,
    deliver: async (message) => {
      sent.push(message);
      return { accepted: [message.to], messageId: "mock-nodemailer" };
    }
  });
  const buildPdf = async () => {
    pdfBuilds += 1;
    return Buffer.from("%PDF-test-official-receipt");
  };

  const first = await withVerificationSecret(() =>
    sendOrganizationSubscriptionReceiptEmail(payment.id, {
      db,
      env: mailEnv,
      deliver,
      buildPdf,
      verificationOrigin: "https://api.example.test"
    })
  );
  const second = await withVerificationSecret(() =>
    sendOrganizationSubscriptionReceiptEmail(payment.id, {
      db,
      env: mailEnv,
      deliver,
      buildPdf,
      verificationOrigin: "https://api.example.test"
    })
  );

  assert.equal(first.status, "SMTP_ACCEPTED");
  assert.equal(second.status, "ALREADY_ATTEMPTED");
  assert.equal(pdfBuilds, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "verified@example.invalid");
  assert.equal(sent[0].attachments[0].filename, "AURON-COLLECT-Subscription-Receipt-AC-202611-PAYMENT-1.pdf");
  assert.equal(sent[0].attachments[0].contentType, "application/pdf");
  assert.deepEqual(sent[0].attachments[0].content, Buffer.from("%PDF-test-official-receipt"));
  assert.equal(db.receipts.get(payment.id).pdfSha256.length, 64);
});

test("unpaid organization billing records cannot generate or email a receipt", async () => {
  const payment = { ...paidPayment(), status: "CREATED" };
  const db = createDatabase(payment);
  let pdfBuilds = 0;
  const result = await sendOrganizationSubscriptionReceiptEmail(payment.id, {
    db,
    env: mailEnv,
    deliver: async () => {
      throw new Error("Delivery must not run");
    },
    buildPdf: async () => {
      pdfBuilds += 1;
      return Buffer.from("%PDF-not-paid");
    }
  });

  assert.deepEqual(result, { status: "NOT_READY" });
  assert.equal(pdfBuilds, 0);
  assert.equal(db.receipts.size, 0);
  assert.equal(db.attempts.size, 0);
});
