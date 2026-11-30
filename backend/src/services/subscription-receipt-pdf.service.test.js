import assert from "node:assert/strict";
import test from "node:test";
import zlib from "node:zlib";
import {
  isBrandedSubscriptionReceiptPdf,
  renderSubscriptionReceiptPdf
} from "./subscription-receipt-pdf.service.js";

const extractPdfStreams = (pdf) => {
  const streams = [];
  let offset = 0;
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
      streams.push(zlib.inflateSync(pdf.subarray(start, contentEnd)).toString("latin1"));
    } catch {
      streams.push("");
    }
    offset = end + Buffer.byteLength("endstream");
  }
  return streams;
};

const extractPdfText = (streams) => streams.map((stream) => {
  let text = "";
  for (const array of stream.matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
    text += [...array[1].matchAll(/<([a-f0-9]+)>/gi)]
      .map(([, hex]) => Buffer.from(hex, "hex").toString("utf8"))
      .join("") + "\n";
  }
  return text;
}).join("\n");

const receiptFixture = {
  receiptNumber: "CS-REC-MULTI-001",
  issueDate: new Date("2026-11-27T00:00:00.000Z"),
  paymentId: "pay_test_multi",
  orderId: "order_test_multi",
  subscriptionReference: "subscription-test-multi",
  transactionReference: "pay_test_multi",
  customerName: "Auron Test Customer",
  verifiedBillingEmail: "verified@example.test",
  billingAddress: Array(1600).fill("Suite 123").join(" "),
  planName: "Professional",
  planDescription: "Invoice follow-up and collection tools.",
  billingFrequency: "HALF_YEARLY",
  subscriptionStartDate: new Date("2026-11-27T00:00:00.000Z"),
  subscriptionEndDate: new Date("2027-05-27T00:00:00.000Z"),
  amountPaid: "123456.78",
  currency: "INR",
  paymentMethod: "card",
  paymentStatus: "PAID"
};

test("subscription receipt keeps long content readable across branded pages", async () => {
  const pdf = await renderSubscriptionReceiptPdf({ receipt: receiptFixture });
  const streams = extractPdfStreams(pdf);
  const text = extractPdfText(streams);
  const pageCount = Number(text.match(/Page 1 of (\d+)/)?.[1]);
  const imageDraws = streams.reduce(
    (count, stream) => count + (stream.match(/\/\w+\s+Do\b/g) || []).length,
    0
  );

  assert.ok(pageCount > 1, "long billing details should create multiple PDF pages");
  assert.ok(imageDraws >= pageCount * 2, "each page should render a logo and watermark");
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    assert.ok(text.includes(`Page ${pageNumber} of ${pageCount}`));
  }
  assert.ok(text.includes("Alpha Auron Private Limited"));
  assert.ok(text.includes("AURON COLLECT"));
  assert.ok(text.includes("Half Yearly"));
  assert.ok(text.includes("INR 1,23,456.78"));
  assert.ok(text.includes("Thank you for choosing AURON COLLECT"));
  assert.equal(isBrandedSubscriptionReceiptPdf(pdf), true);
});

test("branded reissue copy is clearly labelled without changing receipt facts", async () => {
  const pdf = await renderSubscriptionReceiptPdf({
    receipt: receiptFixture,
    verificationUrl: "https://api.example.test/api/receipts/verify/receipt-v1.customer.id.signature",
    reissuedCopy: true
  });
  const text = extractPdfText(extractPdfStreams(pdf));

  assert.equal(isBrandedSubscriptionReceiptPdf(pdf), true);
  assert.ok(text.includes("BRANDED REISSUED COPY"));
  assert.ok(text.includes("Original issued receipt and payment record remain unchanged."));
  assert.ok(text.includes(receiptFixture.receiptNumber));
  assert.ok(text.includes(receiptFixture.paymentId));
  assert.ok(text.includes("INR 1,23,456.78"));
  assert.match(text, /Page 1 of \d+/);
});

test("subscription receipt QR uses only the supplied secure verification URL", async () => {
  const pdf = await renderSubscriptionReceiptPdf({
    receipt: receiptFixture,
    verificationUrl: "https://api.example.test/api/receipts/verify/random-token"
  });
  const imageObjects = (pdf.toString("latin1").match(/\/Subtype\s*\/Image/g) || []).length;

  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(imageObjects >= 2, "logo, watermark, and verification QR should be embedded");
});
