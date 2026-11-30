import { createHash, randomBytes } from "node:crypto";
import prisma from "../config/prisma.js";
import { customerEmailTemplate } from "./customer-email-templates.js";
import { sendTrackedCustomerEmail } from "./customer-email-delivery.service.js";
import {
  receiptVerificationUrlFor,
  isBrandedSubscriptionReceiptPdf,
  renderSubscriptionReceiptPdf
} from "./subscription-receipt-pdf.service.js";
import {
  createReceiptVerificationToken,
  parseReceiptVerificationToken,
  verifyReceiptVerificationToken
} from "./subscription-receipt-verification.service.js";

const hashVerificationToken = (token) =>
  createHash("sha256").update(token).digest("hex");

const formatDate = (value) => value
  ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(value))
  : "—";

const receiptNumberFor = (payment) => payment.invoice.invoiceNumber;
const isStoredReceiptValid = (receipt) =>
  receipt?.pdfBytes &&
  typeof receipt.pdfSha256 === "string" &&
  createHash("sha256").update(receipt.pdfBytes).digest("hex") === receipt.pdfSha256;

const getPaidBillingPayment = (paymentId, organisationId, db) =>
  db.billingPayment.findFirst({
    where: {
      id: paymentId,
      status: "PAID",
      ...(organisationId ? { organisationId } : {})
    },
    include: {
      plan: { select: { name: true, description: true } },
      invoice: {
        select: {
          invoiceNumber: true,
          createdAt: true,
          periodStart: true,
          periodEnd: true
        }
      },
      organisation: {
        select: {
          name: true,
          users: {
            where: { role: { in: ["OWNER", "ADMIN"] } },
            orderBy: { role: "asc" },
            take: 1,
            select: { name: true, email: true }
          }
        }
      },
      customer: { include: { portalAccount: true } }
    }
  });

export const buildOrganizationSubscriptionReceiptPdf = async (
  payment,
  verificationUrl,
  { reissuedCopy = false, receiptNumber } = {}
) => {
  const account = payment.customer?.portalAccount;
  const verifiedBillingEmail =
    account?.emailVerifiedAt && typeof account.email === "string"
      ? account.email.trim()
      : null;
  const billingDetails = payment.customer?.billingAddress;
  const periodStart = payment.invoice?.periodStart || payment.effectiveAt;
  const periodEnd = payment.invoice?.periodEnd || payment.periodEndsAt;

  return renderSubscriptionReceiptPdf({
    receipt: {
      receiptNumber: receiptNumber || receiptNumberFor(payment),
      issueDate: payment.invoice.createdAt,
      paymentId: payment.razorpayPaymentId,
      orderId: payment.razorpayOrderId,
      subscriptionReference: payment.subscriptionId,
      transactionReference: payment.razorpayPaymentId,
      customerName: payment.organisation.name,
      verifiedBillingEmail,
      billingAddress: billingDetails,
      customerTaxRegistration: payment.customer?.taxRegistration,
      planName: payment.plan.name,
      planDescription: payment.plan.description,
      billingFrequency: payment.billingCycle,
      subscriptionStartDate: periodStart,
      subscriptionEndDate: periodEnd,
      amountPaid: payment.amount,
      currency: payment.currency,
      paymentMethod: payment.paymentMethod,
      paymentStatus: payment.status
    },
    verificationUrl,
    reissuedCopy
  });
};

const getOrCreateOrganizationSubscriptionReceipt = async (
  paymentId,
  organisationId,
  { db, buildPdf, verificationOrigin }
) => {
  const payment = await getPaidBillingPayment(paymentId, organisationId, db);
  if (!payment?.invoice) return null;

  const existing = await db.billingPaymentReceipt.findUnique({
    where: { paymentId },
    select: {
      id: true,
      receiptNumber: true,
      pdfBytes: true,
      pdfSha256: true
    }
  });
  if (existing) {
    if (!isStoredReceiptValid(existing)) {
      throw new Error("Stored subscription receipt failed integrity validation.");
    }
    return { payment, receipt: existing };
  }

  const token = randomBytes(32).toString("base64url");
  const verificationUrl = receiptVerificationUrlFor(token, verificationOrigin);
  const pdfBytes = await buildPdf(payment, verificationUrl);
  const receiptData = {
    organisationId: payment.organisationId,
    paymentId: payment.id,
    receiptNumber: receiptNumberFor(payment),
    verificationTokenHash: hashVerificationToken(token),
    pdfBytes,
    pdfSha256: createHash("sha256").update(pdfBytes).digest("hex")
  };
  try {
    const receipt = await db.billingPaymentReceipt.create({
      data: receiptData,
      select: {
        id: true,
        receiptNumber: true,
        pdfBytes: true,
        pdfSha256: true
      }
    });
    return { payment, receipt };
  } catch (error) {
    if (error.code !== "P2002") throw error;
    const receipt = await db.billingPaymentReceipt.findUnique({
      where: { paymentId },
      select: {
        id: true,
        receiptNumber: true,
        pdfBytes: true,
        pdfSha256: true
      }
    });
    if (!receipt || !isStoredReceiptValid(receipt)) throw error;
    return { payment, receipt };
  }
};

export const getOrganizationSubscriptionReceiptPdf = async (
  paymentId,
  organisationId,
  {
    db = prisma,
    buildPdf = buildOrganizationSubscriptionReceiptPdf,
    verificationOrigin = process.env.PUBLIC_API_URL
  } = {}
) => {
  const result = await getOrCreateOrganizationSubscriptionReceipt(
    paymentId,
    organisationId,
    { db, buildPdf, verificationOrigin }
  );
  if (!result) return null;
  const storedPdfBytes = Buffer.from(result.receipt.pdfBytes);
  if (isBrandedSubscriptionReceiptPdf(storedPdfBytes)) {
    return {
      invoiceNumber: result.receipt.receiptNumber,
      pdfBytes: storedPdfBytes,
      reissued: false
    };
  }

  const token = createReceiptVerificationToken({
    type: "organization",
    recordId: result.payment.id,
    pdfSha256: result.receipt.pdfSha256
  });
  const verificationUrl = receiptVerificationUrlFor(token, verificationOrigin);
  const reissuedPdfBytes = await buildPdf(
    result.payment,
    verificationUrl,
    {
      reissuedCopy: true,
      receiptNumber: result.receipt.receiptNumber
    }
  );
  return {
    invoiceNumber: result.receipt.receiptNumber,
    pdfBytes: reissuedPdfBytes,
    reissued: true
  };
};

export const sendOrganizationSubscriptionReceiptEmail = async (
  paymentId,
  {
    db = prisma,
    deliver = sendTrackedCustomerEmail,
    env = process.env,
    buildPdf = buildOrganizationSubscriptionReceiptPdf,
    verificationOrigin = process.env.PUBLIC_API_URL
  } = {}
) => {
  const result = await getOrCreateOrganizationSubscriptionReceipt(
    paymentId,
    undefined,
    { db, buildPdf, verificationOrigin }
  );
  const payment = result?.payment;
  if (!payment?.invoice || !result.receipt) {
    return { status: "NOT_READY" };
  }
  const account = payment.customer?.portalAccount;
  const verifiedCustomerEmail =
    account?.emailVerifiedAt && typeof account.email === "string"
      ? account.email.trim()
      : "";
  const owner = payment.organisation.users?.[0];
  const to = verifiedCustomerEmail || owner?.email || "";
  const pdfBytes = Buffer.from(result.receipt.pdfBytes);
  const email = customerEmailTemplate("PAYMENT_RECEIPT", {
    fullName:
      account?.fullName ||
      payment.customer?.name ||
      owner?.name ||
      "Organization administrator",
    receiptNumber: result.receipt.receiptNumber,
    currency: payment.currency,
    amount: Number(payment.amount).toFixed(2),
    paymentDate: formatDate(payment.paidAt),
    transactionReference: payment.razorpayPaymentId
  });
  const filenameReference = result.receipt.receiptNumber.replace(
    /[^a-zA-Z0-9._-]/g,
    "_"
  );

  return deliver({
    accountId: account?.id,
    customerId: payment.customerId,
    billingPaymentId: payment.id,
    purpose: "PAYMENT_RECEIPT",
    to,
    ...email,
    attachments: [{
      filename: `AURON-COLLECT-Subscription-Receipt-${filenameReference}.pdf`,
      content: pdfBytes,
      contentType: "application/pdf"
    }]
  }, { db, env });
};

export const findVerifiedOrganizationSubscriptionReceipt = async (
  token,
  db = prisma
) => {
  const signedToken = parseReceiptVerificationToken(token, {
    expectedType: "organization"
  });
  if (signedToken) {
    const receipt = await db.billingPaymentReceipt.findFirst({
      where: {
        paymentId: signedToken.recordId,
        payment: { status: "PAID" }
      },
      select: {
        receiptNumber: true,
        pdfSha256: true,
        payment: {
          select: {
            razorpayPaymentId: true,
            amount: true,
            currency: true,
            paidAt: true,
            paymentMethod: true
          }
        }
      }
    });
    if (
      !receipt ||
      !verifyReceiptVerificationToken(token, {
        expectedType: "organization",
        pdfSha256: receipt.pdfSha256
      })
    ) return null;
    return {
      receiptNumber: receipt.receiptNumber,
      transactionId: receipt.payment.razorpayPaymentId,
      amount: receipt.payment.amount,
      currency: receipt.payment.currency,
      paidAt: receipt.payment.paidAt,
      paymentMethod: receipt.payment.paymentMethod
    };
  }

  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return null;
  }
  const receipt = await db.billingPaymentReceipt.findFirst({
    where: {
      verificationTokenHash: hashVerificationToken(token),
      payment: { status: "PAID" }
    },
    select: {
      receiptNumber: true,
      payment: {
        select: {
          razorpayPaymentId: true,
          amount: true,
          currency: true,
          paidAt: true,
          paymentMethod: true
        }
      }
    }
  });
  if (!receipt) return null;
  return {
    receiptNumber: receipt.receiptNumber,
    transactionId: receipt.payment.razorpayPaymentId,
    amount: receipt.payment.amount,
    currency: receipt.payment.currency,
    paidAt: receipt.payment.paidAt,
    paymentMethod: receipt.payment.paymentMethod
  };
};
