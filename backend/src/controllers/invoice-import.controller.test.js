import assert from "node:assert/strict";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import prisma from "../config/prisma.js";
import {
  confirmInvoiceImport,
  previewInvoiceImport
} from "./invoice-import.controller.js";

const require = createRequire(import.meta.url);
const XLSX = require("xlsx");
const organisationId = "invoice-import-test-organisation";
const customer = { id: "invoice-import-test-customer", customerCode: "CUS-001" };

const validInvoice = (invoiceNumber) => ({
  invoiceNumber,
  customerCode: customer.customerCode,
  invoiceDate: "2026-11-01",
  dueDate: "2026-11-30",
  subtotal: 100,
  tax: 18,
  discount: 0,
  total: 118,
  currency: "INR"
});

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  }
});

const withPrismaMethods = async (replacements, run) => {
  const originals = replacements.map(([target, key]) => [target, key, target[key]]);
  for (const [target, key, replacement] of replacements) target[key] = replacement;
  try {
    await run();
  } finally {
    for (const [target, key, original] of originals) target[key] = original;
  }
};

const createUploadDirectory = () =>
  mkdtemp(path.join(os.tmpdir(), "auron-invoice-import-"));

const writeWorkbook = async (directory, fileName, rows) => {
  const filePath = path.join(directory, fileName);
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, worksheet, "Invoices");
  XLSX.writeFile(workbook, filePath);
  return filePath;
};

const writeCsv = async (directory, rows) => {
  const filePath = path.join(directory, "invoices.csv");
  const worksheet = XLSX.utils.json_to_sheet(rows);
  await writeFile(filePath, XLSX.utils.sheet_to_csv(worksheet));
  return filePath;
};

const createRequest = (filePath) => ({
  file: {
    path: filePath,
    filename: path.basename(filePath)
  },
  dashboardAccess: { organisationId },
  user: { organisationId }
});

test("invoice import preview parses XLSX and retains validation and duplicate handling", async () => {
  const directory = await createUploadDirectory();
  try {
    const filePath = await writeWorkbook(directory, "invoices.xlsx", [
      validInvoice("INV-XLSX-001"),
      validInvoice("INV-XLSX-001")
    ]);
    await withPrismaMethods([
      [
        prisma.customer,
        "findMany",
        async ({ where }) => {
          assert.ok(JSON.stringify(where).includes(organisationId));
          return [customer];
        }
      ],
      [
        prisma.invoice,
        "findMany",
        async ({ where }) => {
          assert.equal(where.organisationId, organisationId);
          return [];
        }
      ]
    ], async () => {
      const response = createResponse();
      await previewInvoiceImport(createRequest(filePath), response);

      assert.equal(response.statusCode, 200);
      assert.equal(response.body.validCount, 1);
      assert.equal(response.body.errorCount, 1);
      assert.equal(response.body.preview[0].invoiceNumber, "INV-XLSX-001");
      assert.equal(response.body.preview[0].customerId, customer.id);
      assert.equal(response.body.preview[0].organisationId, organisationId);
      assert.match(response.body.errors[0].errors.join(" "), /Duplicate invoice number/);
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("invoice import confirmation parses CSV and creates tenant-scoped invoices transactionally", async () => {
  const directory = await createUploadDirectory();
  try {
    const filePath = await writeCsv(directory, [validInvoice("INV-CSV-001")]);
    let createdData;
    let transactionOptions;
    const tx = {
      subscription: {
        updateMany: async () => ({ count: 0 }),
        findFirst: async () => null
      },
      invoice: {
        findMany: async ({ where }) => {
          assert.equal(where.organisationId, organisationId);
          return [];
        },
        createMany: async ({ data, skipDuplicates }) => {
          assert.equal(skipDuplicates, true);
          createdData = data;
          return { count: data.length };
        }
      }
    };
    await withPrismaMethods([
      [
        prisma.customer,
        "findMany",
        async ({ where }) => {
          assert.ok(JSON.stringify(where).includes(organisationId));
          return [customer];
        }
      ],
      [
        prisma.invoice,
        "findMany",
        async ({ where }) => {
          assert.equal(where.organisationId, organisationId);
          return [];
        }
      ],
      [
        prisma,
        "$transaction",
        async (callback, options) => {
          transactionOptions = options;
          return callback(tx);
        }
      ]
    ], async () => {
      const response = createResponse();
      await confirmInvoiceImport(createRequest(filePath), response);

      assert.equal(response.statusCode, 200);
      assert.equal(response.body.importedCount, 1);
      assert.equal(response.body.errorCount, 0);
      assert.equal(createdData[0].invoiceNumber, "INV-CSV-001");
      assert.equal(createdData[0].customerId, customer.id);
      assert.equal(createdData[0].organisationId, organisationId);
      assert.equal(createdData[0].total, "118.00");
      assert.equal(transactionOptions.isolationLevel, "Serializable");
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("invoice import preview rejects a workbook with missing required columns", async () => {
  const directory = await createUploadDirectory();
  try {
    const filePath = await writeWorkbook(directory, "incomplete.xlsx", [
      { invoiceNumber: "INV-INCOMPLETE-001" }
    ]);
    const response = createResponse();
    await previewInvoiceImport(createRequest(filePath), response);

    assert.equal(response.statusCode, 400);
    assert.equal(response.body.message, "Required columns are missing");
    assert.ok(response.body.missingColumns.includes("customerCode"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("invoice import preview handles malformed XLSX files and removes the upload", async () => {
  const directory = await createUploadDirectory();
  const filePath = path.join(directory, "malformed.xlsx");
  try {
    await writeFile(filePath, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x62, 0x72, 0x6f, 0x6b, 0x65, 0x6e]));
    const response = createResponse();
    await previewInvoiceImport(createRequest(filePath), response);

    assert.equal(response.statusCode, 500);
    await assert.rejects(access(filePath));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
