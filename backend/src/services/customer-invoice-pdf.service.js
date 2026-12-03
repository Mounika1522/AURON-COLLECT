import { Prisma } from "@prisma/client";
import { renderBrandedPdf } from "./branded-pdf.service.js";

const amount = (value) => new Prisma.Decimal(value ?? 0);
const formatCurrency = (value, currency) => {
  const code = String(currency || "INR").trim().toUpperCase();
  return `${code} ${amount(value).toFixed(2)}`;
};
const formatDate = (value) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "UTC"
  }).format(new Date(value));

export const getCustomerInvoicePdfFilename = (invoiceNumber) =>
  `${String(invoiceNumber || "invoice").replace(/[^a-zA-Z0-9._-]/g, "_")}.pdf`;

export const buildCustomerInvoicePdf = async (invoice, branding) => {
  if (!invoice?.customer || !branding?.organisationId) {
    throw new Error("Invoice and organisation branding are required for PDF generation.");
  }

  const paid = (invoice.allocations || []).reduce(
    (total, allocation) => total.plus(allocation.amount),
    amount(0)
  );
  const credits = (invoice.creditAdjustments || []).reduce(
    (total, adjustment) => total.plus(adjustment.amount),
    amount(0)
  );
  const outstanding = Prisma.Decimal.max(
    amount(invoice.total).minus(paid).minus(credits),
    0
  );
  const currency = invoice.currency || "INR";
  const customer = invoice.customer;
  const paymentStatus = outstanding.isZero()
    ? "Paid"
    : new Date(invoice.dueDate) < new Date(new Date().setHours(0, 0, 0, 0))
      ? "Overdue"
      : "Open";

  return renderBrandedPdf({
    organisationName: branding.organisationName,
    branding,
    title: "Tax Invoice",
    sectionTitle: `Invoice ${invoice.invoiceNumber}`,
    period: `Invoice date: ${formatDate(invoice.invoiceDate)} · Due date: ${formatDate(invoice.dueDate)}`,
    customer: {
      id: customer.id,
      code: customer.customerCode,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      billingAddress: customer.billingAddress,
      taxRegistration: customer.taxRegistration
    },
    summary: [
      { label: "Payment status", value: paymentStatus },
      { label: "Invoice status", value: invoice.status },
      { label: "Subtotal", value: formatCurrency(invoice.subtotal, currency) },
      { label: "Tax", value: formatCurrency(invoice.tax, currency) },
      { label: "Discount", value: formatCurrency(invoice.discount, currency) },
      { label: "Invoice total", value: formatCurrency(invoice.total, currency) },
      { label: "Paid", value: formatCurrency(paid, currency) },
      { label: "Approved credits", value: formatCurrency(credits, currency) },
      { label: "Outstanding", value: formatCurrency(outstanding, currency) },
      ...(invoice.notes ? [{ label: "Notes", value: invoice.notes }] : [])
    ],
    columns: [
      { key: "description", label: "Invoice amount", weight: 2 },
      { key: "amount", label: "Amount", weight: 1, align: "right" }
    ],
    rows: [
      { description: "Subtotal", amount: formatCurrency(invoice.subtotal, currency) },
      { description: "Tax", amount: formatCurrency(invoice.tax, currency) },
      { description: "Discount", amount: formatCurrency(invoice.discount, currency) },
      { description: "Total", amount: formatCurrency(invoice.total, currency) }
    ],
    emptyMessage: "No invoice amounts are available."
  });
};
