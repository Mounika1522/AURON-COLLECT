import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  findVerifiedSubscriptionReceipt,
  getCustomerSubscriptionReceiptDownload,
  isStoredReceiptPdfValid,
  renderOfficialSubscriptionReceipt,
  sendCustomerSubscriptionReceiptEmail
} from "./customer-subscription-receipt.service.js";
import { isBrandedSubscriptionReceiptPdf } from "./subscription-receipt-pdf.service.js";
import { createReceiptVerificationToken } from "./subscription-receipt-verification.service.js";
import zlib from "node:zlib";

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
  process.env.JWT_SECRET = "customer-receipt-test-secret";
  try {
    return await callback();
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
};

test("official subscription receipt PDF contains a QR and valid PDF payload", async () => {
  const pdf = await renderOfficialSubscriptionReceipt({
    receipt: {
      receiptNumber: "CS-REC-test",
      transactionId: "pay_test",
      customerName: "Receipt Test Customer",
      customerEmail: "receipt@example.test",
      amount: "125.00",
      currency: "INR",
      paymentMethod: "card",
      paidAt: new Date("2026-11-26T04:30:00.000Z")
    },
    payment: {
      status: "PAID",
      planName: "Professional",
      billingCycle: "MONTHLY",
      periodStart: new Date("2026-11-26T04:30:00.000Z"),
      periodEnd: new Date("2026-12-26T04:30:00.000Z")
    },
    customer: { id: "customer-test", name: "Receipt Test Customer" },
    verificationUrl: "https://api.example.test/api/receipts/verify/token"
  });

  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.equal(isBrandedSubscriptionReceiptPdf(pdf), true);
  assert.ok(pdf.length > 10000);
  const pdfText = extractPdfText(pdf);
  for (const expected of [
    "Alpha Auron Private Limited",
    "AURON COLLECT",
    "Track Every Invoice. Follow Up Smarter. Collect Faster.",
    "CS-REC-test",
    "pay_test",
    "Professional",
    "Monthly",
    "SCAN TO VERIFY RECEIPT",
    "Thank you for choosing AURON COLLECT"
  ]) {
    assert.ok(pdfText.includes(expected), `receipt PDF should contain ${expected}`);
  }
  assert.equal(pdfText.includes("receipt@example.test"), false);
  assert.match(pdfText, /Page 1 of \d+/);
  const receipt = {
    pdfBytes: pdf,
    verificationTokenHash: "hashed-token",
    pdfSha256: createHash("sha256").update(pdf).digest("hex")
  };
  assert.equal(isStoredReceiptPdfValid(receipt), true);
  assert.equal(isStoredReceiptPdfValid({ ...receipt, pdfSha256: "invalid" }), false);
  assert.equal(isStoredReceiptPdfValid({ ...receipt, verificationTokenHash: null }), false);
});

test("old customer receipt downloads as a branded reissue without changing its stored PDF", async () => {
  const originalPdf = Buffer.from("%PDF-legacy-unbranded-customer-receipt");
  const originalHash = createHash("sha256").update(originalPdf).digest("hex");
  const issueDate = new Date("2026-11-26T04:30:00.000Z");
  const receipt = {
    id: "customer-receipt-old",
    receiptNumber: "CS-REC-OLD-001",
    transactionId: "pay_test_old",
    customerName: "Receipt Test Customer",
    amount: "125.00",
    currency: "INR",
    paymentMethod: "card",
    paidAt: issueDate,
    createdAt: issueDate,
    pdfBytes: originalPdf,
    pdfSha256: originalHash,
    verificationTokenHash: "legacy-token-hash",
    payment: {
      status: "PAID",
      razorpayPaymentId: "pay_test_old",
      razorpayOrderId: "order_test_old",
      subscriptionId: "subscription_test_old",
      planName: "Professional",
      billingCycle: "MONTHLY",
      periodStart: issueDate,
      periodEnd: new Date("2026-12-26T04:30:00.000Z"),
      paymentMethod: "card"
    },
    customer: {
      id: "customer-test",
      name: "Receipt Test Customer",
      portalAccount: {
        email: "verified@example.test",
        emailVerifiedAt: issueDate
      }
    }
  };
  let updates = 0;
  const db = {
    customerSubscriptionReceipt: {
      findUnique: async () => receipt,
      updateMany: async () => {
        updates += 1;
        throw new Error("Reissue downloads must not update receipt records.");
      }
    }
  };

  const download = await withVerificationSecret(() =>
    getCustomerSubscriptionReceiptDownload(
      receipt.id,
      "https://api.example.test",
      { db }
    )
  );
  const text = extractPdfText(download.pdfBytes);

  assert.equal(download.reissued, true);
  assert.equal(download.receiptNumber, receipt.receiptNumber);
  assert.ok(text.includes("BRANDED REISSUED COPY"));
  assert.ok(text.includes(receipt.receiptNumber));
  assert.ok(text.includes("26 Nov 2026"));
  assert.ok(text.includes(receipt.transactionId));
  assert.ok(text.includes("INR 125.00"));
  assert.ok(isBrandedSubscriptionReceiptPdf(download.pdfBytes));
  assert.deepEqual(receipt.pdfBytes, originalPdf);
  assert.equal(receipt.pdfSha256, originalHash);
  assert.equal(receipt.amount, "125.00");
  assert.equal(receipt.createdAt, issueDate);
  assert.equal(receipt.transactionId, "pay_test_old");
  assert.equal(updates, 0);
});

test("new customer receipt downloads its stored branded PDF as the original", async () => {
  const pdfBytes = await renderOfficialSubscriptionReceipt({
    receipt: {
      receiptNumber: "CS-REC-NEW-001",
      transactionId: "pay_test_new",
      customerName: "Receipt Test Customer",
      amount: "300.00",
      currency: "INR",
      paymentMethod: "card",
      paidAt: new Date("2026-11-29T04:30:00.000Z")
    },
    payment: {
      status: "PAID",
      planName: "Professional",
      billingCycle: "MONTHLY",
      periodStart: new Date("2026-11-29T04:30:00.000Z"),
      periodEnd: new Date("2026-12-29T04:30:00.000Z")
    },
    customer: { name: "Receipt Test Customer" },
    verificationUrl: "https://api.example.test/api/receipts/verify/original-token"
  });
  const receipt = {
    id: "customer-receipt-new",
    receiptNumber: "CS-REC-NEW-001",
    pdfBytes,
    pdfSha256: createHash("sha256").update(pdfBytes).digest("hex"),
    verificationTokenHash: "existing-original-token-hash",
    payment: { status: "PAID" }
  };
  const download = await getCustomerSubscriptionReceiptDownload(
    receipt.id,
    "https://api.example.test",
    {
      db: {
        customerSubscriptionReceipt: {
          findUnique: async () => receipt
        }
      }
    }
  );

  assert.equal(download.reissued, false);
  assert.deepEqual(download.pdfBytes, pdfBytes);
});

test("signed customer reissue QR verifies only its paid receipt", async () => {
  const pdfSha256 = "b".repeat(64);
  const token = createReceiptVerificationToken({
    type: "customer",
    recordId: "customer-receipt-signed",
    pdfSha256
  });
  const db = {
    customerSubscriptionReceipt: {
      findFirst: async ({ where }) => {
        assert.deepEqual(where, {
          id: "customer-receipt-signed",
          payment: { status: "PAID" }
        });
        return {
          receiptNumber: "CS-REC-SIGNED-001",
          pdfSha256,
          transactionId: "pay_test_signed",
          amount: "250.00",
          currency: "INR",
          paidAt: new Date("2026-11-26T04:30:00.000Z"),
          paymentMethod: "card",
          payment: { razorpayPaymentId: "pay_test_signed" }
        };
      }
    }
  };

  const verified = await withVerificationSecret(() =>
    findVerifiedSubscriptionReceipt(token, db)
  );
  assert.equal(verified.receiptNumber, "CS-REC-SIGNED-001");
  assert.equal(verified.transactionId, "pay_test_signed");
  assert.equal(verified.amount, "250.00");
});

test("legacy customer QR tokens continue to verify through their stored hash", async () => {
  const token = "c".repeat(43);
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const verified = await findVerifiedSubscriptionReceipt(token, {
    customerSubscriptionReceipt: {
      findFirst: async ({ where }) => {
        assert.equal(where.verificationTokenHash, tokenHash);
        assert.deepEqual(where.payment, { status: "PAID" });
        return {
          receiptNumber: "CS-REC-LEGACY-001",
          transactionId: "pay_test_legacy",
          amount: "75.00",
          currency: "INR",
          paidAt: new Date("2026-11-26T04:30:00.000Z"),
          paymentMethod: "card",
          payment: { status: "PAID" }
        };
      }
    }
  });

  assert.equal(verified.receiptNumber, "CS-REC-LEGACY-001");
  assert.equal(verified.transactionId, "pay_test_legacy");
});

test("subscription receipts email the current verified account, not receipt or CRM snapshots", async () => {
  const pdfBytes = Buffer.from("%PDF-test receipt");
  const receipts = new Map([
    ["receipt-1", {
      id: "receipt-1",
      pdfBytes,
      pdfSha256: createHash("sha256").update(pdfBytes).digest("hex"),
      verificationTokenHash: "hashed-token-1",
      receiptNumber: "CS-REC-001",
      customerId: "customer-1",
      customerName: "Customer One",
      customerEmail: "old-snapshot@example.test",
      amount: "25.00",
      currency: "INR",
      paidAt: new Date("2026-11-26T04:30:00.000Z"),
      payment: { status: "PAID" },
      customer: {
        name: "Customer One",
        email: "crm-one@example.test",
        portalAccount: {
          id: "account-1",
          email: "current-one@example.test",
          emailVerifiedAt: new Date("2026-11-27T00:00:00.000Z")
        }
      }
    }],
    ["receipt-2", {
      id: "receipt-2",
      pdfBytes,
      pdfSha256: createHash("sha256").update(pdfBytes).digest("hex"),
      verificationTokenHash: "hashed-token-2",
      receiptNumber: "CS-REC-002",
      customerId: "customer-2",
      customerName: "Customer Two",
      customerEmail: "snapshot-two@example.test",
      amount: "50.00",
      currency: "INR",
      paidAt: new Date("2026-11-26T04:30:00.000Z"),
      payment: { status: "PAID" },
      customer: {
        name: "Customer Two",
        email: "crm-two@example.test",
        portalAccount: {
          id: "account-2",
          email: "current-two@example.test",
          emailVerifiedAt: new Date("2026-11-27T00:00:00.000Z")
        }
      }
    }]
  ]);
  const deliveries = [];
  const db = {
    customerSubscriptionReceipt: {
      findUnique: async ({ where }) => receipts.get(where.id)
    }
  };
  const deliver = async (email) => {
    deliveries.push(email);
    return { status: "SMTP_ACCEPTED" };
  };

  await sendCustomerSubscriptionReceiptEmail("receipt-1", { db, deliver });
  await sendCustomerSubscriptionReceiptEmail("receipt-2", { db, deliver });

  assert.deepEqual(deliveries.map(({ to }) => to), [
    "current-one@example.test",
    "current-two@example.test"
  ]);
  assert.deepEqual(deliveries.map(({ accountId, customerId }) => ({
    accountId,
    customerId
  })), [
    { accountId: "account-1", customerId: "customer-1" },
    { accountId: "account-2", customerId: "customer-2" }
  ]);
  assert.deepEqual(
    deliveries.map(({ attachments }) => attachments[0].content),
    [pdfBytes, pdfBytes]
  );
  assert.deepEqual(
    deliveries.map(({ attachments }) => attachments[0].filename),
    [
      "AURON-COLLECT-Payment-Receipt-CS-REC-001.pdf",
      "AURON-COLLECT-Payment-Receipt-CS-REC-002.pdf"
    ]
  );
  assert.ok(deliveries.every(({ attachments }) =>
    attachments[0].contentType === "application/pdf"
  ));
});

test("subscription receipt email does not fall back when the portal email is unverified", async () => {
  const pdfBytes = Buffer.from("%PDF-test receipt");
  const receipt = {
    id: "receipt-unverified",
    pdfBytes,
    pdfSha256: createHash("sha256").update(pdfBytes).digest("hex"),
    verificationTokenHash: "hashed-token",
    receiptNumber: "CS-REC-UNVERIFIED",
    customerId: "customer-unverified",
    customerEmail: "snapshot@example.test",
    amount: "25.00",
    currency: "INR",
    paidAt: new Date("2026-11-26T04:30:00.000Z"),
    payment: { status: "PAID" },
    customer: {
      name: "Unverified Customer",
      email: "crm@example.test",
      portalAccount: {
        id: "account-unverified",
        email: "unverified@example.test",
        emailVerifiedAt: null
      }
    }
  };
  let delivery;
  await sendCustomerSubscriptionReceiptEmail("receipt-unverified", {
    db: {
      customerSubscriptionReceipt: {
        findUnique: async () => receipt
      }
    },
    deliver: async (email) => {
      delivery = email;
      return { status: "SKIPPED" };
    }
  });

  assert.equal(delivery.to, "");
  assert.equal(delivery.customerId, "customer-unverified");
});

test("pending and failed subscription payments never produce receipt emails", async () => {
  const pdfBytes = Buffer.from("%PDF-test receipt");
  let deliveryCalls = 0;
  for (const status of ["PENDING", "FAILED"]) {
    const result = await sendCustomerSubscriptionReceiptEmail(`receipt-${status}`, {
      db: {
        customerSubscriptionReceipt: {
          findUnique: async () => ({
            id: `receipt-${status}`,
            pdfBytes,
            pdfSha256: createHash("sha256").update(pdfBytes).digest("hex"),
            verificationTokenHash: "hashed-token",
            payment: { status },
            customer: { portalAccount: null }
          })
        }
      },
      deliver: async () => {
        deliveryCalls += 1;
        return { status: "SMTP_ACCEPTED" };
      }
    });

    assert.deepEqual(result, { status: "NOT_READY" });
  }
  assert.equal(deliveryCalls, 0);
});
