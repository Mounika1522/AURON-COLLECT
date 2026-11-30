import { createHash, randomBytes } from "node:crypto";
import prisma from "../config/prisma.js";
import { customerEmailTemplate } from "./customer-email-templates.js";
import { getCustomerReceiptPdfFilename } from "./customer-receipt-pdf.service.js";
import {
  isBrandedSubscriptionReceiptPdf,
  receiptVerificationUrlFor,
  renderSubscriptionReceiptPdf
} from "./subscription-receipt-pdf.service.js";
import { sendTrackedCustomerEmail } from "./customer-email-delivery.service.js";
import {
  createReceiptVerificationToken,
  parseReceiptVerificationToken,
  verifyReceiptVerificationToken
} from "./subscription-receipt-verification.service.js";

const hashVerificationToken = (token) =>
  createHash("sha256").update(token).digest("hex");

export const isStoredReceiptPdfValid = (receipt) =>
  Boolean(
    receipt?.pdfBytes &&
    receipt?.pdfSha256 &&
    receipt?.verificationTokenHash &&
    createHash("sha256").update(Buffer.from(receipt.pdfBytes)).digest("hex") ===
      receipt.pdfSha256
  );

const isStoredReceiptPdfBytesValid = (receipt) =>
  Boolean(
    receipt?.pdfBytes &&
    receipt?.pdfSha256 &&
    createHash("sha256").update(Buffer.from(receipt.pdfBytes)).digest("hex") ===
      receipt.pdfSha256
  );

const formatDate = (value, { time = false } = {}) => {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    ...(time ? { timeStyle: "short" } : {}),
    timeZone: "Asia/Kolkata"
  }).format(new Date(value));
};

export const renderOfficialSubscriptionReceipt = async ({
  receipt,
  payment,
  customer,
  verificationUrl,
  reissuedCopy = false
}) => {
  const portalAccount = customer.portalAccount;
  const verifiedBillingEmail =
    portalAccount?.emailVerifiedAt && typeof portalAccount.email === "string"
      ? portalAccount.email.trim()
      : null;

  return renderSubscriptionReceiptPdf({
    receipt: {
      receiptNumber: receipt.receiptNumber,
      issueDate: receipt.createdAt || receipt.paidAt,
      paymentId: receipt.transactionId || payment.razorpayPaymentId,
      orderId: payment.razorpayOrderId,
      subscriptionReference: payment.subscriptionId,
      transactionReference: receipt.transactionId || payment.razorpayPaymentId,
      customerName: receipt.customerName || customer.name,
      verifiedBillingEmail,
      billingAddress: customer.billingAddress,
      customerTaxRegistration: customer.taxRegistration,
      planName: payment.planName || payment.plan?.name,
      planDescription: payment.plan?.description,
      billingFrequency: payment.billingCycle,
      subscriptionStartDate: payment.periodStart,
      subscriptionEndDate: payment.periodEnd,
      amountPaid: receipt.amount,
      currency: receipt.currency,
      paymentMethod: receipt.paymentMethod || payment.paymentMethod,
      paymentStatus: payment.status
    },
    verificationUrl,
    reissuedCopy
  });
};

export const finalizeCustomerSubscriptionReceipt = async (
  paymentId,
  verificationOrigin,
  { db = prisma } = {}
) => {
  const receipt = await db.customerSubscriptionReceipt.findUnique({
    where: { paymentId },
    include: {
      payment: { include: { plan: true } },
      customer: { include: { portalAccount: true } }
    }
  });
  if (!receipt || receipt.payment.status !== "PAID") return null;
  if (receipt.pdfBytes || receipt.verificationTokenHash) {
    if (!isStoredReceiptPdfValid(receipt)) {
      throw new Error("Stored payment receipt failed its integrity check.");
    }
    return receipt;
  }

  const transactionId =
    receipt.transactionId || receipt.payment.razorpayPaymentId;
  if (!transactionId) {
    throw new Error("Verified payment is missing its provider transaction ID.");
  }

  const token = randomBytes(32).toString("base64url");
  const pdfBytes = await renderOfficialSubscriptionReceipt({
    receipt: {
      ...receipt,
      transactionId,
      customerName: receipt.customerName || receipt.customer.name,
      customerEmail: receipt.customerEmail || receipt.customer.email
    },
    payment: receipt.payment,
    customer: receipt.customer,
    verificationUrl: receiptVerificationUrlFor(token, verificationOrigin)
  });

  await db.customerSubscriptionReceipt.updateMany({
    where: { id: receipt.id, pdfBytes: null },
    data: {
      transactionId,
      customerName: receipt.customerName || receipt.customer.name,
      customerEmail: receipt.customerEmail || receipt.customer.email,
      paymentMethod: receipt.paymentMethod || receipt.payment.paymentMethod,
      verificationTokenHash: hashVerificationToken(token),
      pdfBytes,
      pdfSha256: createHash("sha256").update(pdfBytes).digest("hex")
    }
  });

  return db.customerSubscriptionReceipt.findUnique({
    where: { id: receipt.id },
    include: { payment: true, customer: true }
  });
};

export const getCustomerSubscriptionReceiptDownload = async (
  receiptId,
  verificationOrigin,
  { db = prisma } = {}
) => {
  let receipt = await db.customerSubscriptionReceipt.findUnique({
    where: { id: receiptId },
    include: {
      payment: { include: { plan: true } },
      customer: { include: { portalAccount: true } }
    }
  });
  if (!receipt || receipt.payment.status !== "PAID") return null;

  if (!receipt.pdfBytes) {
    receipt = await finalizeCustomerSubscriptionReceipt(
      receipt.paymentId,
      verificationOrigin,
      { db }
    );
    if (!receipt || receipt.payment.status !== "PAID") return null;
  }
  if (!isStoredReceiptPdfBytesValid(receipt)) {
    throw new Error("Stored payment receipt failed its integrity check.");
  }

  if (
    isBrandedSubscriptionReceiptPdf(receipt.pdfBytes) &&
    isStoredReceiptPdfValid(receipt)
  ) {
    return {
      receiptNumber: receipt.receiptNumber,
      pdfBytes: Buffer.from(receipt.pdfBytes),
      reissued: false
    };
  }

  const token = createReceiptVerificationToken({
    type: "customer",
    recordId: receipt.id,
    pdfSha256: receipt.pdfSha256
  });
  const pdfBytes = await renderOfficialSubscriptionReceipt({
    receipt,
    payment: receipt.payment,
    customer: receipt.customer,
    verificationUrl: receiptVerificationUrlFor(token, verificationOrigin),
    reissuedCopy: true
  });
  return {
    receiptNumber: receipt.receiptNumber,
    pdfBytes,
    reissued: true
  };
};

export const findVerifiedSubscriptionReceipt = async (token, db = prisma) => {
  const signedToken = parseReceiptVerificationToken(token, {
    expectedType: "customer"
  });
  if (signedToken) {
    const receipt = await db.customerSubscriptionReceipt.findFirst({
      where: {
        id: signedToken.recordId,
        payment: { status: "PAID" }
      },
      select: {
        receiptNumber: true,
        pdfSha256: true,
        transactionId: true,
        amount: true,
        currency: true,
        paidAt: true,
        paymentMethod: true,
        payment: {
          select: {
            status: true,
            razorpayPaymentId: true
          }
        }
      }
    });
    if (
      !receipt ||
      !verifyReceiptVerificationToken(token, {
        expectedType: "customer",
        pdfSha256: receipt.pdfSha256
      })
    ) return null;
    return {
      receiptNumber: receipt.receiptNumber,
      transactionId:
        receipt.transactionId || receipt.payment.razorpayPaymentId,
      amount: receipt.amount,
      currency: receipt.currency,
      paidAt: receipt.paidAt,
      paymentMethod: receipt.paymentMethod
    };
  }

  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return null;
  }
  return db.customerSubscriptionReceipt.findFirst({
    where: {
      verificationTokenHash: hashVerificationToken(token),
      payment: { status: "PAID" }
    },
    select: {
      receiptNumber: true,
      transactionId: true,
      amount: true,
      currency: true,
      paidAt: true,
      paymentMethod: true,
      payment: { select: { status: true } }
    }
  });
};

export const sendCustomerSubscriptionReceiptEmail = async (receiptId, {
  db = prisma,
  deliver = sendTrackedCustomerEmail
} = {}) => {
  const receipt = await db.customerSubscriptionReceipt.findUnique({
    where: { id: receiptId },
    include: {
      customer: { include: { portalAccount: true } },
      payment: true
    }
  });
  if (
    !receipt ||
    receipt.payment.status !== "PAID" ||
    !isStoredReceiptPdfValid(receipt)
  ) {
    return { status: "NOT_READY" };
  }

  const portalAccount = receipt.customer.portalAccount;
  const to =
    portalAccount?.emailVerifiedAt && typeof portalAccount.email === "string"
      ? portalAccount.email.trim()
      : "";
  const email = customerEmailTemplate("PAYMENT_RECEIPT", {
    fullName: receipt.customerName || receipt.customer.name,
    receiptNumber: receipt.receiptNumber,
    currency: receipt.currency,
    amount: Number(receipt.amount).toFixed(2),
    paymentDate: formatDate(receipt.paidAt, { time: true }),
    paymentMethod: receipt.paymentMethod || receipt.payment.paymentMethod,
    transactionReference: receipt.transactionId
  });

  return deliver({
    accountId: portalAccount?.id,
    customerId: receipt.customerId,
    customerSubscriptionReceiptId: receipt.id,
    purpose: "PAYMENT_RECEIPT",
    to,
    ...email,
    attachments: [{
      filename: getCustomerReceiptPdfFilename(receipt.receiptNumber),
      content: Buffer.from(receipt.pdfBytes),
      contentType: "application/pdf"
    }]
  });
};
