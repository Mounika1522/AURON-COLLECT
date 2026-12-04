import assert from "node:assert/strict";
import test from "node:test";
import XLSX from "xlsx";
import prisma from "../config/prisma.js";
import { exportReport } from "./reports.controller.js";

const createResponse = () => ({
  statusCode: 200,
  headers: {},
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  setHeader(name, value) {
    this.headers[name] = value;
    return this;
  },
  send(body) {
    this.body = body;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  }
});

test("invoice report export writes a valid XLSX workbook with scoped report data", async () => {
  const originalFindMany = prisma.invoice.findMany;
  prisma.invoice.findMany = async ({ where }) => {
    assert.ok(JSON.stringify(where).includes("report-export-test-organisation"));
    return [{
      invoiceNumber: "INV-EXPORT-001",
      invoiceDate: new Date("2026-11-01T00:00:00.000Z"),
      dueDate: new Date("2026-11-30T00:00:00.000Z"),
      currency: "INR",
      total: "118.00",
      status: "ISSUED",
      customer: { customerCode: "CUS-001", name: "Export Test Customer" },
      allocations: [],
      creditAdjustments: []
    }];
  };
  try {
    const response = createResponse();
    await exportReport({
      dashboardAccess: { organisationId: "report-export-test-organisation" },
      params: { type: "invoices" },
      query: { format: "xlsx" }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.match(
      response.headers["Content-Type"],
      /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/
    );
    assert.ok(Buffer.isBuffer(response.body));
    const workbook = XLSX.read(response.body, { type: "buffer" });
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].InvoiceNumber, "INV-EXPORT-001");
    assert.equal(rows[0].Customer, "Export Test Customer");
    assert.equal(rows[0].Total, 118);
  } finally {
    prisma.invoice.findMany = originalFindMany;
  }
});
