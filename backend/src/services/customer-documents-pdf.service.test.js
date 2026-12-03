import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCustomerInvoicePdf,
  getCustomerInvoicePdfFilename
} from "./customer-invoice-pdf.service.js";
import {
  buildCustomerReceiptPdf,
  getBusinessReceiptPdfFilename,
  getCustomerReceiptPdfFilename
} from "./customer-receipt-pdf.service.js";

const branding = {
  organisationId: "org-a",
  organisationName: "A Holdings",
  watermarkText: "A Holdings",
  address: "1 Alpha Street",
  businessEmail: "accounts@example.test",
  businessPhone: "+91 9000000001",
  gstin: "36AAACA8899L1Z4",
  primaryColor: "#123456",
  secondaryColor: "#ABCDEF",
  logo: null
};

test("customer invoice PDFs use tenant branding and canonical invoice amounts without platform branding", async () => {
  const pdf = await buildCustomerInvoicePdf({
    id: "invoice-a",
    organisationId: "org-a",
    invoiceNumber: "INV-A-001",
    invoiceDate: new Date("2026-11-01T00:00:00.000Z"),
    dueDate: new Date("2026-12-01T00:00:00.000Z"),
    currency: "INR",
    subtotal: "100.00",
    tax: "18.00",
    discount: "3.00",
    total: "115.00",
    status: "ISSUED",
    allocations: [{ amount: "20.00" }],
    creditAdjustments: [{ amount: "5.00" }],
    customer: {
      id: "customer-a",
      customerCode: "C-A",
      name: "Customer A",
      email: "customer-a@example.test",
      phone: "+91 9000000002",
      billingAddress: "Customer address",
      taxRegistration: "Customer GST"
    }
  }, branding);

  assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.equal(pdf.includes(Buffer.from("ALPHA AURON")), false);
  assert.equal(getCustomerInvoicePdfFilename("INV/A 001"), "INV_A_001.pdf");
});

test("posted customer receipt PDFs use same-organisation branding and keep SaaS receipt naming distinct", async () => {
  const pdf = await buildCustomerReceiptPdf({
    id: "receipt-a",
    organisationId: "org-a",
    customerId: "customer-a",
    receiptNumber: "REC-A-001",
    receiptDate: new Date("2026-11-27T00:00:00.000Z"),
    amount: "125.00",
    currency: "INR",
    paymentMethod: "UPI",
    transactionReference: "payment-a-001",
    status: "POSTED",
    customer: {
      id: "customer-a",
      customerCode: "C-A",
      name: "Customer A",
      email: "customer-a@example.test",
      phone: "+91 9000000002"
    },
    allocations: [{
      invoiceId: "invoice-a",
      amount: "125.00",
      invoice: { invoiceNumber: "INV-A-001" }
    }]
  }, { branding });

  assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
  assert.equal(pdf.includes(Buffer.from("ALPHA AURON")), false);
  assert.equal(getBusinessReceiptPdfFilename("REC/A 001"), "Payment-Receipt-REC_A_001.pdf");
  assert.equal(
    getCustomerReceiptPdfFilename("CS-REC-001"),
    "AURON-COLLECT-Payment-Receipt-CS-REC-001.pdf"
  );
  await assert.rejects(
    buildCustomerReceiptPdf({
      organisationId: "org-b",
      status: "POSTED"
    }, { branding }),
    /does not match/
  );
});
