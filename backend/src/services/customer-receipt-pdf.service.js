import { Prisma } from "@prisma/client";
import { renderBrandedPdf } from "./branded-pdf.service.js";
import { loadOrganisationDocumentBranding } from "./organisation-document-branding.service.js";

export const getCustomerReceiptPdfFilename = (receiptNumber) =>
  `AURON-COLLECT-Payment-Receipt-${String(receiptNumber || "receipt").replace(/[^a-zA-Z0-9._-]/g, "_")}.pdf`;

export const getBusinessReceiptPdfFilename = (receiptNumber) =>
  `Payment-Receipt-${String(receiptNumber || "receipt").replace(/[^a-zA-Z0-9._-]/g, "_")}.pdf`;

const formatDate = (value) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "UTC"
  }).format(new Date(value));

export const buildCustomerReceiptPdf = async (
  receipt,
  {
    branding,
    loadBranding = loadOrganisationDocumentBranding
  } = {}
) => {
  if (!receipt || receipt.status !== "POSTED") {
    throw new Error("Only posted receipts can be rendered for customer delivery.");
  }
  const documentBranding = branding || await loadBranding(receipt.organisationId);
  if (documentBranding.organisationId !== receipt.organisationId) {
    throw new Error("Receipt organisation does not match document branding.");
  }
  const currency = String(receipt.currency || "INR").trim().toUpperCase();
  const formatAmount = (value) =>
    `${currency} ${new Prisma.Decimal(value ?? 0).toFixed(2)}`;
  const allocations = Array.isArray(receipt.allocations) ? receipt.allocations : [];

  return renderBrandedPdf({
    organisationName: documentBranding.organisationName,
    branding: documentBranding,
    title: "Payment Receipt",
    sectionTitle: `Receipt ${receipt.receiptNumber}`,
    period: `Receipt date: ${formatDate(receipt.receiptDate)}`,
    customer: {
      id: receipt.customer?.id,
      code: receipt.customer?.customerCode,
      name: receipt.customer?.name,
      email: receipt.customer?.email,
      phone: receipt.customer?.phone
    },
    summary: [
      { label: "Receipt number", value: receipt.receiptNumber },
      { label: "Customer reference", value: receipt.customer?.customerCode || receipt.customerId },
      { label: "Payment method", value: receipt.paymentMethod },
      { label: "Transaction reference", value: receipt.transactionReference || "Not recorded" },
      { label: "Payment status", value: receipt.status },
      { label: "Amount received", value: formatAmount(receipt.amount) }
    ],
    columns: [
      { key: "invoiceReference", label: "Invoice reference", weight: 1.5 },
      { key: "amount", label: "Allocated amount", weight: 1, align: "right" }
    ],
    rows: allocations.map((allocation) => ({
      invoiceReference: allocation.invoice?.invoiceNumber || allocation.invoiceId || "Unallocated",
      amount: formatAmount(allocation.amount)
    })),
    emptyMessage: "No invoice allocation is recorded for this receipt."
  });
};
