import assert from 'node:assert/strict';
import test from 'node:test';
import { billingHistoryDocumentDownload } from './subscription-billing-documents.js';

const invoice = {
  id: 'invoice/123',
  invoiceNumber: 'AC/202611/123'
};

test('Billing History Invoice PDF selects the invoice endpoint', () => {
  assert.deepEqual(billingHistoryDocumentDownload(invoice, 'invoice'), {
    endpoint: '/api/subscriptions/billing/invoices/invoice%2F123/pdf',
    filename: 'AC_202611_123.pdf'
  });
});

test('Billing History Receipt PDF selects the branded receipt endpoint', () => {
  assert.deepEqual(billingHistoryDocumentDownload(invoice, 'receipt'), {
    endpoint: '/api/subscriptions/billing/invoices/invoice%2F123/receipt.pdf',
    filename: 'AURON-COLLECT-Subscription-Receipt-AC_202611_123.pdf'
  });
});
