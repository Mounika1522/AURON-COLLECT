export const billingHistoryDocumentDownload = (invoice, documentType) => {
  const invoiceReference = String(invoice.invoiceNumber || invoice.id)
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  const basePath = `/api/subscriptions/billing/invoices/${encodeURIComponent(invoice.id)}`;

  if (documentType === 'receipt') {
    return {
      endpoint: `${basePath}/receipt.pdf`,
      filename: `AURON-COLLECT-Subscription-Receipt-${invoiceReference}.pdf`
    };
  }

  if (documentType === 'invoice') {
    return {
      endpoint: `${basePath}/pdf`,
      filename: `${invoiceReference}.pdf`
    };
  }

  throw new TypeError(`Unsupported billing document type: ${documentType}`);
};
