import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { renderSubscriptionBillingInvoicePdf } from "./subscription-billing-invoice-pdf.service.js";

const extractPdfText = (pdf) => {
  const source = pdf.toString("latin1");
  const contentStreams = [...source.matchAll(/stream\r?\n/g)].map((match) => {
    const start = match.index + match[0].length;
    const end = source.indexOf("\nendstream", start);
    if (end < 0) return "";
    try {
      return inflateSync(Buffer.from(source.slice(start, end), "latin1")).toString("latin1");
    } catch {
      return "";
    }
  });
  return contentStreams.flatMap((stream) =>
    [...stream.matchAll(/\[([^\]]*)\]\s*TJ/g)].map((match) =>
      [...match[1].matchAll(/<([0-9a-f]{2,})>/gi)]
        .map((text) => Buffer.from(text[1], "hex").toString("latin1"))
        .join(""),
    ),
  ).join("\n");
};

test("platform subscription invoice PDF renders the stored invoice snapshot", async () => {
  const pdf = await renderSubscriptionBillingInvoicePdf({
    organisation: {
      name: "Example Organisation",
      settings: {
        legalName: "Example Organisation Private Limited",
        registeredAddress: "1 Example Street, Bengaluru",
      },
    },
    invoiceNumber: "AUR-INV-SNAPSHOT-1",
    createdAt: new Date("2026-11-25T00:00:00.000Z"),
    planName: "Growth",
    billingCycle: "MONTHLY",
    periodStart: new Date("2026-11-25T00:00:00.000Z"),
    periodEnd: new Date("2026-12-25T00:00:00.000Z"),
    amount: 2499,
    currency: "INR",
    payment: {
      organisationId: "org-1",
      status: "PAID",
      paidAt: new Date("2026-11-25T00:00:00.000Z"),
      razorpayPaymentId: "pay-snapshot-1",
    },
    organisationId: "org-1",
  });

  assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.ok(pdf.length > 1000);
  assert.match(pdf.toString("latin1"), /\/MediaBox \[0 0 595\.28 841\.89\]/);
  assert.match(pdf.toString("latin1"), /\/Subtype \/Image/);
  assert.equal((pdf.toString("latin1").match(/\/Type \/Page\b/g) || []).length, 1);
  const content = extractPdfText(pdf);
  assert.match(content, /ALPHA AURON PRIVATE LIMITED/);
  assert.match(content, /AURON COLLECT/);
  assert.match(content, /Example Organisation Private Limited/);
  assert.match(content, /INVOICE/);
  assert.match(content, /Transaction reference/);
});

test("platform subscription invoice PDF paginates long organisation details", async () => {
  const pdf = await renderSubscriptionBillingInvoicePdf({
    organisation: {
      name: "Example Organisation",
      settings: {
        registeredAddress: Array(90).fill("Registered office address").join(", "),
      },
    },
    invoiceNumber: "AUR-INV-LONG-1",
    createdAt: new Date("2026-11-25T00:00:00.000Z"),
    planName: "Growth",
    billingCycle: "MONTHLY",
    periodStart: new Date("2026-11-25T00:00:00.000Z"),
    periodEnd: new Date("2026-12-25T00:00:00.000Z"),
    amount: 2499,
    currency: "INR",
    organisationId: "org-1",
  });

  assert.ok((pdf.toString("latin1").match(/\/Type \/Page\b/g) || []).length > 1);
});

test("platform subscription invoice PDF does not show unverified payment as paid", async () => {
  const pdf = await renderSubscriptionBillingInvoicePdf({
    organisation: { id: "org-1", name: "Example Organisation" },
    organisationId: "org-1",
    invoiceNumber: "AUR-INV-UNVERIFIED-1",
    createdAt: new Date("2026-11-25T00:00:00.000Z"),
    planName: "Growth",
    billingCycle: "MONTHLY",
    periodStart: new Date("2026-11-25T00:00:00.000Z"),
    periodEnd: new Date("2026-12-25T00:00:00.000Z"),
    amount: 2499,
    currency: "INR",
    payment: {
      organisationId: "org-1",
      status: "PAID",
      paidAt: null,
      razorpayPaymentId: "pay-unverified",
    },
  });

  assert.match(extractPdfText(pdf), /UNVERIFIED PAYMENT STATUS/);
});
