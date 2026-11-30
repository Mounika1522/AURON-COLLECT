ALTER TABLE "BillingPaymentReceipt"
ADD COLUMN "verificationTokenHash" TEXT;

CREATE UNIQUE INDEX "BillingPaymentReceipt_verificationTokenHash_key"
ON "BillingPaymentReceipt"("verificationTokenHash");
