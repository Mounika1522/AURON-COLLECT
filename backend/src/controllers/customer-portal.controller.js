import bcrypt from "bcryptjs";
import prisma from "../config/prisma.js";
import jwt from "jsonwebtoken";
import { setCustomerAuthCookie } from "../services/auth-cookie.service.js";
import { Prisma } from "@prisma/client";
import {
  buildCustomerReceiptPdf,
  getBusinessReceiptPdfFilename
} from "../services/customer-receipt-pdf.service.js";
import { buildCustomerInvoicePdf } from "../services/customer-invoice-pdf.service.js";
import { loadOrganisationDocumentBranding } from "../services/organisation-document-branding.service.js";
import { isValidIanaTimeZone } from "../services/reminder-time.service.js";
import { syncInvoiceReminders } from "../services/reminder.service.js";

const excludedInvoiceStatuses = ["DRAFT", "CANCELLED", "WRITTEN_OFF"];
const amount = (value) => new Prisma.Decimal(value || 0);
const sumAmounts = (items, selectValue) =>
  items.reduce(
    (sum, item) => sum.plus(selectValue(item)),
    new Prisma.Decimal(0)
  );

const customerScope = (req) => ({
  customerId: req.customer.customerId,
  organisationId: req.customer.organisationId
});

const mapInvoice = (invoice) => {
  const paid = sumAmounts(invoice.allocations, (allocation) => allocation.amount);
  const credits = sumAmounts(
    invoice.creditAdjustments,
    (adjustment) => adjustment.amount
  );
  const total = amount(invoice.total);
  const outstanding = Prisma.Decimal.max(total.minus(paid).minus(credits), 0);
  const status = outstanding <= 0
    ? "Paid"
    : new Date(invoice.dueDate) < new Date(new Date().setHours(0, 0, 0, 0))
      ? "Overdue"
      : "Open";

  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    invoiceDate: invoice.invoiceDate,
    dueDate: invoice.dueDate,
    currency: invoice.currency,
    subtotal: amount(invoice.subtotal).toNumber(),
    tax: amount(invoice.tax).toNumber(),
    discount: amount(invoice.discount).toNumber(),
    total: total.toNumber(),
    paid: paid.toNumber(),
    credits: credits.toNumber(),
    outstanding: outstanding.toNumber(),
    status,
    notes: invoice.notes
  };
};

const loadInvoices = (where) =>
  prisma.invoice.findMany({
    where: { ...where, status: { notIn: excludedInvoiceStatuses } },
    include: {
      allocations: {
        where: {
          status: "POSTED",
          reversedAt: null,
          receipt: { status: "POSTED" }
        },
        select: { amount: true }
      },
      creditAdjustments: {
        where: { status: "APPROVED" },
        select: { amount: true }
      }
    },
    orderBy: [{ dueDate: "asc" }, { invoiceDate: "desc" }]
  });

export const getCustomerProfile = async (req, res) => {
  try {
    const account = await prisma.customerPortalAccount.findFirst({
      where: {
        id: req.customer.accountId,
        customerId: req.customer.customerId,
        customer: {
          organisationId: req.customer.organisationId,
          status: "ACTIVE"
        }
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        emailVerifiedAt: true,
        timeZone: true,
        createdAt: true,
        customer: {
          select: {
            id: true,
            name: true,
            customerCode: true,
            contactPerson: true,
            email: true,
            phone: true,
            billingAddress: true,
            paymentTerms: true
          }
        }
      }
    });

    if (!account) {
      return res.status(404).json({
        success: false,
        message: "Customer profile not found."
      });
    }

    return res.status(200).json({ success: true, profile: account });
  } catch (error) {
    console.error("Customer profile query failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to load your profile."
    });
  }
};

export const updateCustomerProfile = async (req, res) => {
  try {
    const { fullName, timeZone } = req.body || {};
    const hasFullName = fullName !== undefined;
    const hasTimeZone = timeZone !== undefined;
    if (!hasFullName && !hasTimeZone) {
      return res.status(400).json({
        success: false,
        message: "Provide a profile name or a valid time zone."
      });
    }

    if (
      hasFullName &&
      (
        typeof fullName !== "string" ||
        !fullName.trim() ||
        fullName.trim().length > 120
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter a name of up to 120 characters."
      });
    }
    if (hasTimeZone && !isValidIanaTimeZone(timeZone)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid IANA time zone, such as Asia/Kolkata."
      });
    }

    const data = {
      ...(hasFullName ? { fullName: fullName.trim() } : {}),
      ...(hasTimeZone ? { timeZone: timeZone.trim() } : {})
    };
    const updatedCount = await prisma.$transaction(async (tx) => {
      const updated = await tx.customerPortalAccount.updateMany({
        where: {
          id: req.customer.accountId,
          customerId: req.customer.customerId,
          customer: { organisationId: req.customer.organisationId }
        },
        data
      });
      if (updated.count !== 1) return updated.count;

      if (hasTimeZone) {
        await tx.reminder.updateMany({
          where: {
            customerId: req.customer.customerId,
            organisationId: req.customer.organisationId,
            status: "PENDING",
            deliveryStatus: "WAITING_FOR_VERIFIED_EMAIL"
          },
          data: { nextAttemptAt: new Date() }
        });
        const invoices = await tx.invoice.findMany({
          where: {
            customerId: req.customer.customerId,
            organisationId: req.customer.organisationId,
            status: "ISSUED"
          },
          select: {
            id: true,
            customerId: true,
            organisationId: true,
            dueDate: true,
            status: true
          }
        });
        for (const invoice of invoices) {
          await syncInvoiceReminders(tx, invoice, {
            preserveScheduledRetries: true
          });
        }
      }
      return updated.count;
    });

    if (updatedCount !== 1) {
      return res.status(404).json({
        success: false,
        message: "Customer profile not found."
      });
    }
    return res.status(200).json({
      success: true,
      message: "Profile updated."
    });
  } catch (error) {
    console.error("Customer profile update failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to update your profile."
    });
  }
};

export const changeCustomerPassword = async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string" ||
      newPassword.length < 12 ||
      newPassword.length > 128 ||
      newPassword !== confirmPassword
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter your current password and matching new passwords of at least 12 characters."
      });
    }

    const account = await prisma.customerPortalAccount.findFirst({
      where: {
        id: req.customer.accountId,
        customerId: req.customer.customerId,
        customer: { organisationId: req.customer.organisationId }
      },
      include: { customer: { select: { organisationId: true } } }
    });
    if (!account || !(await bcrypt.compare(currentPassword, account.passwordHash))) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect."
      });
    }

    const newSessionVersion = account.sessionVersion + 1;
    await prisma.customerPortalAccount.update({
      where: { id: account.id },
      data: {
        passwordHash: await bcrypt.hash(newPassword, 12),
        sessionVersion: newSessionVersion
      }
    });
    const token = jwt.sign(
      {
        tokenType: "CUSTOMER_PORTAL",
        accountId: account.id,
        customerId: account.customerId,
        sessionVersion: newSessionVersion
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.CUSTOMER_JWT_EXPIRES_IN || "8h" }
    );
    setCustomerAuthCookie(res, token);

    return res.status(200).json({
      success: true,
      message: "Password updated."
    });
  } catch (error) {
    console.error("Customer password update failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to update your password."
    });
  }
};

export const getCustomerDashboard = async (req, res) => {
  try {
    const where = customerScope(req);
    const [invoices, receipts, notifications, customer] = await Promise.all([
      loadInvoices(where),
      prisma.receipt.findMany({
        where: { ...where, status: "POSTED" },
        include: {
          allocations: {
            where: { status: "POSTED", reversedAt: null },
            include: {
              invoice: { select: { invoiceNumber: true } }
            }
          }
        },
        orderBy: { receiptDate: "desc" },
        take: 10
      }),
      prisma.customerNotification.count({
        where: { ...where, readAt: null }
      }),
      prisma.customer.findFirst({
        where: {
          id: req.customer.customerId,
          organisationId: req.customer.organisationId
        },
        select: { name: true, customerCode: true, paymentTerms: true }
      })
    ]);

    const mappedInvoices = invoices.map(mapInvoice);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const nextThirtyDays = new Date(today);
    nextThirtyDays.setDate(nextThirtyDays.getDate() + 30);
    const upcoming = mappedInvoices.filter((invoice) => {
      const dueDate = new Date(invoice.dueDate);
      return invoice.outstanding > 0 && dueDate >= today && dueDate <= nextThirtyDays;
    });
    const overdue = mappedInvoices.filter((invoice) => invoice.status === "Overdue");

    return res.status(200).json({
      success: true,
      dashboard: {
        customer,
        totalInvoices: mappedInvoices.length,
        billedAmount: sumAmounts(mappedInvoices, (invoice) => invoice.total).toNumber(),
        paidAmount: sumAmounts(mappedInvoices, (invoice) => invoice.paid).toNumber(),
        outstandingAmount: sumAmounts(mappedInvoices, (invoice) => invoice.outstanding).toNumber(),
        upcomingDueAmount: sumAmounts(upcoming, (invoice) => invoice.outstanding).toNumber(),
        overdueAmount: sumAmounts(overdue, (invoice) => invoice.outstanding).toNumber(),
        upcomingInvoices: upcoming.slice(0, 10),
        overdueInvoices: overdue.slice(0, 10),
        recentInvoices: mappedInvoices.slice(0, 10),
        recentReceipts: receipts,
        recentTransactions: receipts.slice(0, 10).map((receipt) => ({
          id: receipt.id,
          type: "PAYMENT_RECEIVED",
          reference: receipt.receiptNumber,
          date: receipt.receiptDate,
          amount: Number(receipt.amount),
          currency: receipt.currency,
          status: receipt.status
        })),
        unreadNotificationCount: notifications
      }
    });
  } catch (error) {
    console.error("Customer dashboard query failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to load your dashboard."
    });
  }
};

export const getCustomerInvoices = async (req, res) => {
  try {
    const invoices = await loadInvoices(customerScope(req));
    return res.status(200).json({
      success: true,
      invoices: invoices.map(mapInvoice)
    });
  } catch (error) {
    console.error("Customer invoice query failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to load your invoices."
    });
  }
};

export const getCustomerInvoicePdf = async (req, res) => {
  try {
    const invoice = await prisma.invoice.findFirst({
      where: {
        id: req.params.invoiceId,
        ...customerScope(req),
        status: { notIn: excludedInvoiceStatuses }
      },
      include: {
        customer: {
          select: {
            id: true,
            customerCode: true,
            name: true,
            email: true,
            phone: true,
            billingAddress: true,
            taxRegistration: true
          }
        },
        allocations: {
          where: {
            status: "POSTED",
            reversedAt: null,
            receipt: { status: "POSTED" }
          },
          select: { amount: true }
        },
        creditAdjustments: {
          where: { status: "APPROVED" },
          select: { amount: true }
        },
      }
    });
    if (!invoice) {
      return res.status(404).json({
        success: false,
        message: "Invoice not found."
      });
    }

    const branding = await loadOrganisationDocumentBranding(req.customer.organisationId);
    const buffer = await buildCustomerInvoicePdf(invoice, branding);
    const filename = `${invoice.invoiceNumber}`.replace(/[^a-zA-Z0-9._-]/g, "_");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}.pdf"`);
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).send(buffer);
  } catch (error) {
    console.error("Customer invoice PDF generation failed:", error.code || error.name);
    if (res.headersSent) return res.end();
    return res.status(500).json({
      success: false,
      message: "Unable to generate the invoice PDF."
    });
  }
};

export const getCustomerReceipts = async (req, res) => {
  try {
    const receipts = await prisma.receipt.findMany({
      where: { ...customerScope(req), status: "POSTED" },
      include: {
        allocations: {
          where: { status: "POSTED", reversedAt: null },
          include: {
            invoice: { select: { id: true, invoiceNumber: true } }
          }
        }
      },
      orderBy: { receiptDate: "desc" }
    });
    return res.status(200).json({ success: true, receipts });
  } catch (error) {
    console.error("Customer receipt query failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to load your payment history."
    });
  }
};

export const getCustomerReceiptPdf = async (req, res) => {
  try {
    const receipt = await prisma.receipt.findFirst({
      where: {
        id: req.params.receiptId,
        ...customerScope(req),
        status: "POSTED"
      },
      include: {
        customer: {
          select: {
            id: true,
            customerCode: true,
            name: true,
            email: true,
            phone: true,
            billingAddress: true,
            taxRegistration: true
          }
        },
        allocations: {
          where: { status: "POSTED", reversedAt: null },
          include: {
            invoice: {
              select: { invoiceNumber: true, invoiceDate: true, dueDate: true, subtotal: true, tax: true, total: true, currency: true }
            }
          }
        }
      }
    });
    if (!receipt) {
      return res.status(404).json({ success: false, message: "Posted receipt not found." });
    }

    const buffer = await buildCustomerReceiptPdf(receipt);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${getBusinessReceiptPdfFilename(receipt.receiptNumber)}"`
    );
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).send(buffer);
  } catch (error) {
    console.error("Customer receipt PDF generation failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to generate your payment receipt."
    });
  }
};

export const getCustomerNotifications = async (req, res) => {
  try {
    const notifications = await prisma.customerNotification.findMany({
      where: customerScope(req),
      include: {
        invoice: { select: { id: true, invoiceNumber: true } },
        receipt: { select: { id: true, receiptNumber: true } }
      },
      orderBy: { createdAt: "desc" },
      take: 100
    });
    return res.status(200).json({ success: true, notifications });
  } catch (error) {
    console.error("Customer notification query failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to load your notifications."
    });
  }
};

export const markCustomerNotificationRead = async (req, res) => {
  try {
    const result = await prisma.customerNotification.updateMany({
      where: {
        id: req.params.notificationId,
        ...customerScope(req)
      },
      data: { readAt: new Date() }
    });
    if (result.count !== 1) {
      return res.status(404).json({
        success: false,
        message: "Notification not found."
      });
    }
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Mark customer notification failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to update the notification."
    });
  }
};

export const markAllCustomerNotificationsRead = async (req, res) => {
  try {
    await prisma.customerNotification.updateMany({
      where: {
        ...customerScope(req),
        readAt: null
      },
      data: { readAt: new Date() }
    });
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Mark all customer notifications failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to update notifications."
    });
  }
};
