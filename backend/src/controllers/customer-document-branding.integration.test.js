import "dotenv/config";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import prisma from "../config/prisma.js";
import customerPortalRoutes from "../routes/customer-portal.routes.js";
import { notifyCustomerInvoice, notifyCustomerPayment } from "../services/customer-portal-notification.service.js";
import { removeOrganisationLogo, saveOrganisationLogo } from "../services/organisation-logo-storage.js";

const app = express();
app.use(express.json());
app.use("/api/customer-portal", customerPortalRoutes);

const testPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lfgAAAAASUVORK5CYII=",
  "base64"
);
const digest = (buffer) => crypto.createHash("sha256").update(buffer).digest("hex");

test("customer invoice and receipt PDFs, emails, and branding updates remain organisation-scoped", async () => {
  const url = new URL(process.env.DATABASE_URL || "");
  const database = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  assert.equal(url.hostname, "localhost", "branding integration tests require local PostgreSQL");
  assert.equal(url.port, "5432", "branding integration tests require local PostgreSQL");
  assert.equal(database, "auron_collect_app_dev", "branding integration tests require the development database");

  const originalEnvironment = {
    NODE_ENV: process.env.NODE_ENV,
    NOTIFICATION_DELIVERY_MODE: process.env.NOTIFICATION_DELIVERY_MODE,
    AUTH_EMAIL_DELIVERY_ENABLED: process.env.AUTH_EMAIL_DELIVERY_ENABLED,
    REMINDER_SCHEDULER_ENABLED: process.env.REMINDER_SCHEDULER_ENABLED
  };
  process.env.NODE_ENV = "test";
  process.env.NOTIFICATION_DELIVERY_MODE = "disabled";
  process.env.AUTH_EMAIL_DELIVERY_ENABLED = "false";
  process.env.REMINDER_SCHEDULER_ENABLED = "false";

  const suffix = crypto.randomUUID();
  const fixtures = [];
  let server;
  const logos = [];
  try {
    for (const [label, colour] of [["A", "#123456"], ["B", "#654321"]]) {
      const organisation = await prisma.organisation.create({
        data: { name: `Branding ${label} ${suffix}` }
      });
      fixtures.push({ organisation });
      const logoStorageKey = await saveOrganisationLogo(
        organisation.id,
        testPng,
        "image/png"
      );
      logos.push({ organisationId: organisation.id, storageKey: logoStorageKey });
      await prisma.organisationSettings.create({
        data: {
          organisationId: organisation.id,
          legalName: `Branding ${label} Legal ${suffix}`,
          gstin: label === "A" ? "36AAACA8899L1Z4" : null,
          businessEmail: `billing-${label.toLowerCase()}-${suffix}@example.invalid`,
          businessPhone: label === "A" ? "+91 9000000001" : "+91 9000000002",
          businessAddress: `${label} Business Address`,
          primaryColor: colour,
          secondaryColor: label === "A" ? "#ABCDEF" : "#FEDCBA",
          logoStorageKey
        }
      });
      const customer = await prisma.customer.create({
        data: {
          customerCode: `BRAND-${label}-${suffix}`,
          name: `Branding Customer ${label}`,
          email: `customer-${label.toLowerCase()}-${suffix}@example.invalid`,
          phone: "+91 9000000010",
          status: "ACTIVE",
          organisationId: organisation.id
        }
      });
      const account = await prisma.customerPortalAccount.create({
        data: {
          customerId: customer.id,
          email: `portal-${label.toLowerCase()}-${suffix}@example.invalid`,
          fullName: `Portal Customer ${label}`,
          passwordHash: "integration-test-only",
          emailVerifiedAt: new Date(),
          sessionVersion: 0
        }
      });
      const invoice = await prisma.invoice.create({
        data: {
          invoiceNumber: `BRAND-INV-${label}-${suffix}`,
          invoiceDate: new Date("2026-11-01T00:00:00.000Z"),
          dueDate: new Date("2026-12-30T00:00:00.000Z"),
          currency: "INR",
          subtotal: new Prisma.Decimal("100.00"),
          tax: new Prisma.Decimal("18.00"),
          discount: new Prisma.Decimal("0.00"),
          total: new Prisma.Decimal("118.00"),
          status: "ISSUED",
          customerId: customer.id,
          organisationId: organisation.id
        }
      });
      const receipt = await prisma.receipt.create({
        data: {
          receiptNumber: `BRAND-REC-${label}-${suffix}`,
          receiptDate: new Date("2026-11-20T00:00:00.000Z"),
          amount: new Prisma.Decimal("50.00"),
          currency: "INR",
          paymentMethod: "UPI",
          transactionReference: `payment-${label}-${suffix}`,
          status: "POSTED",
          customerId: customer.id,
          organisationId: organisation.id
        }
      });
      fixtures[fixtures.length - 1] = {
        organisation,
        customer,
        account,
        invoice,
        receipt
      };
    }

    server = await new Promise((resolve) => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const tokenFor = ({ account, customer }) => jwt.sign({
      tokenType: "CUSTOMER_PORTAL",
      accountId: account.id,
      customerId: customer.id,
      sessionVersion: 0
    }, process.env.JWT_SECRET, { expiresIn: "10m" });
    const getPdf = (token, path) => fetch(`${baseUrl}${path}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const first = fixtures[0];
    const second = fixtures[1];
    const firstToken = tokenFor(first);
    const secondToken = tokenFor(second);

    const [invoiceAResponse, invoiceBResponse, receiptAResponse, receiptBResponse] =
      await Promise.all([
        getPdf(firstToken, `/api/customer-portal/invoices/${first.invoice.id}/pdf`),
        getPdf(secondToken, `/api/customer-portal/invoices/${second.invoice.id}/pdf`),
        getPdf(firstToken, `/api/customer-portal/receipts/${first.receipt.id}/pdf`),
        getPdf(secondToken, `/api/customer-portal/receipts/${second.receipt.id}/pdf`)
      ]);
    for (const response of [invoiceAResponse, invoiceBResponse, receiptAResponse, receiptBResponse]) {
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type"), /application\/pdf/);
    }
    const [invoiceAPdf, invoiceBPdf, receiptAPdf, receiptBPdf] = await Promise.all([
      invoiceAResponse.arrayBuffer().then(Buffer.from),
      invoiceBResponse.arrayBuffer().then(Buffer.from),
      receiptAResponse.arrayBuffer().then(Buffer.from),
      receiptBResponse.arrayBuffer().then(Buffer.from)
    ]);
    assert.ok(invoiceAPdf.subarray(0, 5).equals(Buffer.from("%PDF-")));
    assert.ok(receiptAPdf.subarray(0, 5).equals(Buffer.from("%PDF-")));
    assert.notEqual(digest(invoiceAPdf), digest(invoiceBPdf));
    assert.notEqual(digest(receiptAPdf), digest(receiptBPdf));
    assert.match(invoiceAPdf.toString("latin1"), /\/Subtype\s*\/Image/);
    assert.match(receiptBPdf.toString("latin1"), /\/Subtype\s*\/Image/);

    const crossOrganisationInvoice = await getPdf(
      firstToken,
      `/api/customer-portal/invoices/${second.invoice.id}/pdf`
    );
    const crossOrganisationReceipt = await getPdf(
      secondToken,
      `/api/customer-portal/receipts/${first.receipt.id}/pdf`
    );
    assert.equal(crossOrganisationInvoice.status, 404);
    assert.equal(crossOrganisationReceipt.status, 404);

    const delivered = [];
    for (const fixture of fixtures) {
      await notifyCustomerInvoice(fixture.invoice, "INVOICE_GENERATED", {
        db: prisma,
        deliver: async (email) => {
          delivered.push(email);
          return { status: "SMTP_ACCEPTED" };
        }
      });
      await notifyCustomerPayment(fixture.receipt, {
        db: prisma,
        deliver: async (email) => {
          delivered.push(email);
          return { status: "SMTP_ACCEPTED" };
        }
      });
    }
    assert.equal(delivered.length, 4);
    assert.ok(delivered.every((email) => email.attachments[0].content.toString("ascii", 0, 5) === "%PDF-"));
    assert.notEqual(
      digest(delivered[0].attachments[0].content),
      digest(delivered[2].attachments[0].content)
    );
    assert.notEqual(
      digest(delivered[1].attachments[0].content),
      digest(delivered[3].attachments[0].content)
    );

    const originalInvoiceTotal = first.invoice.total.toString();
    await prisma.organisationSettings.update({
      where: { organisationId: first.organisation.id },
      data: { legalName: "Branding A Updated", primaryColor: "#AA5500" }
    });
    const updatedBrandPdfResponse = await getPdf(
      firstToken,
      `/api/customer-portal/invoices/${first.invoice.id}/pdf`
    );
    assert.equal(updatedBrandPdfResponse.status, 200);
    const updatedBrandPdf = Buffer.from(await updatedBrandPdfResponse.arrayBuffer());
    assert.notEqual(digest(invoiceAPdf), digest(updatedBrandPdf));
    const unchangedInvoice = await prisma.invoice.findUnique({
      where: { id: first.invoice.id },
      select: { total: true, subtotal: true, tax: true, discount: true }
    });
    assert.equal(unchangedInvoice.total.toString(), originalInvoiceTotal);
    assert.equal(unchangedInvoice.subtotal.toString(), "100");
    assert.equal(unchangedInvoice.tax.toString(), "18");
    assert.equal(unchangedInvoice.discount.toString(), "0");
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    for (const fixture of fixtures) {
      if (fixture.customer) {
        await prisma.emailDeliveryAttempt.deleteMany({
          where: { customerId: fixture.customer.id }
        });
        await prisma.customerNotification.deleteMany({
          where: { customerId: fixture.customer.id }
        });
        await prisma.customerPortalAccount.deleteMany({
          where: { customerId: fixture.customer.id }
        });
        await prisma.receipt.deleteMany({
          where: { organisationId: fixture.organisation.id }
        });
        await prisma.invoice.deleteMany({
          where: { organisationId: fixture.organisation.id }
        });
        await prisma.customer.deleteMany({
          where: { id: fixture.customer.id }
        });
      }
      if (fixture.organisation) {
        await prisma.organisationSettings.deleteMany({
          where: { organisationId: fixture.organisation.id }
        });
        await prisma.organisation.delete({
          where: { id: fixture.organisation.id }
        });
      }
    }
    for (const logo of logos) {
      await removeOrganisationLogo(logo.storageKey, logo.organisationId);
    }
    await prisma.$disconnect();
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
