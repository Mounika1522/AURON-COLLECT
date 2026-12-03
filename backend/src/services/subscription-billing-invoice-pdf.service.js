import PDFDocument from "pdfkit";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const LOGO_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../public/auron-logo.png",
);
const COMPANY_NAME = "ALPHA AURON PRIVATE LIMITED";
const PRODUCT_NAME = "AURON COLLECT";
const PAGE_PADDING = 46;
const PAGE_MARGINS = { top: 116, bottom: 62, left: PAGE_PADDING, right: PAGE_PADDING };
const NAVY = "#102038";
const RED = "#e50914";
const INK = "#172033";
const MUTED = "#64748b";
const PALE = "#f4f6fa";
const RULE = "#d9e0e9";

const displayText = (value, fallback = "Not recorded") => {
  if (value === null || value === undefined || value === "") return fallback;
  return String(value).split(String.fromCharCode(0)).join("").trim() || fallback;
};

const validDate = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatDate = (value) => {
  const date = validDate(value);
  return date ? date.toISOString().slice(0, 10) : "Not recorded";
};

const formatAmount = (value) => {
  if (value === null || value === undefined) return "Not recorded";
  if (typeof value.toFixed === "function") return value.toFixed(2);
  return Number(value).toFixed(2);
};

const paymentDetails = (invoice) => {
  const payment =
    invoice.payment?.organisationId === invoice.organisationId
      ? invoice.payment
      : null;
  const paidAt =
    payment?.status === "PAID" && validDate(payment.paidAt)
      ? payment.paidAt
      : null;
  const status =
    payment?.status === "PAID" && !paidAt
      ? "UNVERIFIED PAYMENT STATUS"
      : displayText(payment?.status, "Not available");

  return {
    status,
    paidAt,
    reference: payment?.razorpayPaymentId || null,
  };
};

export const renderSubscriptionBillingInvoicePdf = async (invoice) => {
  const logo = await readFile(LOGO_PATH);

  return new Promise((resolvePromise, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: "portrait",
      margins: PAGE_MARGINS,
      bufferPages: true,
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("error", reject);
    doc.on("end", () => resolvePromise(Buffer.concat(chunks)));

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const contentWidth = pageWidth - PAGE_PADDING * 2;
    const contentBottom = pageHeight - PAGE_MARGINS.bottom;

    const drawPageHeader = () => {
      doc.save();
      doc.fillColor(RED).rect(0, 0, pageWidth, 7).fill();
      doc.restore();

      doc.save();
      doc.rotate(-28, { origin: [pageWidth / 2, pageHeight / 2] });
      doc.opacity(0.42);
      doc.font("Helvetica-Bold").fontSize(39).fillColor("#e4e9f0")
        .text(PRODUCT_NAME, pageWidth / 2 - 205, pageHeight / 2 - 8, {
          width: 410,
          align: "center",
          lineBreak: false,
        });
      doc.restore();

      doc.image(logo, PAGE_PADDING, 22, { fit: [54, 46] });
      doc.font("Helvetica-Bold").fontSize(12).fillColor(NAVY)
        .text(COMPANY_NAME, 111, 28, {
          width: 260,
          lineBreak: false,
          ellipsis: true,
        });
      doc.font("Helvetica").fontSize(8).fillColor(MUTED)
        .text(PRODUCT_NAME, 111, 47, { width: 240, lineBreak: false });

      doc.font("Helvetica-Bold").fontSize(17).fillColor(RED)
        .text("INVOICE", pageWidth - PAGE_PADDING - 166, 22, {
          width: 166,
          align: "right",
          lineBreak: false,
        });
      doc.font("Helvetica-Bold").fontSize(8).fillColor(INK)
        .text("INVOICE NUMBER", pageWidth - PAGE_PADDING - 166, 49, {
          width: 166,
          align: "right",
          lineBreak: false,
        });
      doc.font("Helvetica").fontSize(8).fillColor(MUTED)
        .text(displayText(invoice.invoiceNumber), pageWidth - PAGE_PADDING - 166, 61, {
          width: 166,
          align: "right",
          lineBreak: false,
          ellipsis: true,
        });
      doc.font("Helvetica").fontSize(8).fillColor(MUTED)
        .text(`Issue date: ${formatDate(invoice.createdAt)}`, pageWidth - PAGE_PADDING - 166, 76, {
          width: 166,
          align: "right",
          lineBreak: false,
        });
      doc.moveTo(PAGE_PADDING, 101).lineTo(pageWidth - PAGE_PADDING, 101)
        .lineWidth(0.8).strokeColor(RULE).stroke();

      doc.x = PAGE_PADDING;
      doc.y = PAGE_MARGINS.top;
    };

    const drawPageFooter = (pageNumber, pageCount) => {
      const previousBottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 18;
      doc.save();
      doc.moveTo(PAGE_PADDING, pageHeight - 47)
        .lineTo(pageWidth - PAGE_PADDING, pageHeight - 47)
        .lineWidth(0.7).strokeColor(RULE).stroke();
      doc.image(logo, PAGE_PADDING, pageHeight - 38, { fit: [20, 18] });
      doc.font("Helvetica-Bold").fontSize(7).fillColor(NAVY)
        .text(PRODUCT_NAME, PAGE_PADDING + 26, pageHeight - 34, {
          lineBreak: false,
        });
      doc.font("Helvetica").fontSize(7).fillColor(MUTED)
        .text(COMPANY_NAME, PAGE_PADDING + 120, pageHeight - 34, {
          lineBreak: false,
        });
      doc.text(`Page ${pageNumber} of ${pageCount}`, pageWidth - PAGE_PADDING - 70, pageHeight - 34, {
        width: 70,
        align: "right",
        lineBreak: false,
      });
      doc.restore();
      doc.page.margins.bottom = previousBottomMargin;
    };

    doc.on("pageAdded", drawPageHeader);
    drawPageHeader();

    const ensureSpace = (height) => {
      if (doc.y + height > contentBottom) doc.addPage();
    };

    const drawSectionHeading = (title) => {
      ensureSpace(32);
      doc.moveDown(0.35);
      doc.font("Helvetica-Bold").fontSize(9).fillColor(NAVY)
        .text(title.toUpperCase(), PAGE_PADDING, doc.y, {
          width: contentWidth,
          lineBreak: false,
        });
      const ruleY = doc.y + 5;
      doc.moveTo(PAGE_PADDING, ruleY).lineTo(pageWidth - PAGE_PADDING, ruleY)
        .lineWidth(0.55).strokeColor(RULE).stroke();
      doc.y = ruleY + 9;
      doc.x = PAGE_PADDING;
    };

    const addLabelValue = (label, value) => {
      const text = displayText(value);
      const labelWidth = 128;
      const valueWidth = contentWidth - labelWidth;
      const valueHeight = doc.heightOfString(text, {
        width: valueWidth,
        font: "Helvetica",
        fontSize: 8.5,
        lineGap: 2,
      });
      const rowHeight = Math.max(14, valueHeight) + 5;
      ensureSpace(rowHeight);
      const y = doc.y;
      const startPage = doc.page;
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor(INK)
        .text(label, PAGE_PADDING, y, { width: labelWidth - 8 });
      doc.font("Helvetica").fontSize(8.5).fillColor(INK)
        .text(text, PAGE_PADDING + labelWidth, y, {
          width: valueWidth,
          lineGap: 2,
        });
      if (doc.page === startPage) doc.y = Math.max(doc.y, y + rowHeight);
      else doc.y += 5;
      doc.x = PAGE_PADDING;
    };

    const issuerAddress = process.env.COMPANY_BILLING_ADDRESS?.trim();
    const organisation = invoice.organisation || {};
    const settings = organisation.settings || {};
    const issuerLines = [
      COMPANY_NAME,
      issuerAddress || null,
      PRODUCT_NAME,
    ].filter(Boolean);
    const recipientLines = [
      displayText(settings.legalName || organisation.name),
      settings.registeredAddress || settings.businessAddress || null,
    ].filter(Boolean);

    const drawPartyCards = () => {
      const gap = 14;
      const cardWidth = (contentWidth - gap) / 2;
      const textWidth = cardWidth - 22;
      const fontSize = 8.5;
      const measuredHeight = (lines) =>
        lines.reduce((height, line, index) => height + doc.heightOfString(line, {
          width: textWidth,
          font: index === 0 ? "Helvetica-Bold" : "Helvetica",
          fontSize,
          lineGap: 2,
        }) + 3, 0);
      const cardHeight = Math.max(
        72,
        36 + Math.max(measuredHeight(issuerLines), measuredHeight(recipientLines)),
      );
      if (cardHeight > contentBottom - doc.y) {
        drawSectionHeading("Issuer and recipient");
        addLabelValue("Issued by", issuerLines.join("\n"));
        addLabelValue("Bill to", recipientLines.join("\n"));
        return;
      }
      ensureSpace(cardHeight + 10);
      const top = doc.y;
      const cards = [
        { x: PAGE_PADDING, heading: "ISSUED BY", lines: issuerLines },
        { x: PAGE_PADDING + cardWidth + gap, heading: "BILL TO", lines: recipientLines },
      ];

      cards.forEach(({ x, heading, lines }) => {
        doc.save();
        doc.roundedRect(x, top, cardWidth, cardHeight, 4)
          .fillAndStroke(PALE, RULE);
        doc.restore();
        doc.font("Helvetica-Bold").fontSize(7).fillColor(RED)
          .text(heading, x + 11, top + 9, { width: textWidth, lineBreak: false });
        let lineY = top + 24;
        lines.forEach((line, index) => {
          doc.font(index === 0 ? "Helvetica-Bold" : "Helvetica")
            .fontSize(fontSize).fillColor(index === 0 ? INK : MUTED)
            .text(line, x + 11, lineY, { width: textWidth, lineGap: 2 });
          lineY = doc.y + 3;
        });
      });

      doc.y = top + cardHeight + 4;
      doc.x = PAGE_PADDING;
    };

    drawPartyCards();

    drawSectionHeading("Subscription");
    addLabelValue("Plan", `${displayText(invoice.planName)} · ${displayText(invoice.billingCycle, "Not recorded").toLowerCase()}`);
    addLabelValue(
      "Billing period",
      `${formatDate(invoice.periodStart)} to ${formatDate(invoice.periodEnd)}`,
    );

    drawSectionHeading("Invoice line");
    const description = `${displayText(invoice.planName)} subscription\nService period: ${formatDate(invoice.periodStart)} to ${formatDate(invoice.periodEnd)}`;
    const descriptionWidth = contentWidth - 128;
    const descriptionHeight = doc.heightOfString(description, {
      width: descriptionWidth - 18,
      font: "Helvetica",
      fontSize: 8.5,
      lineGap: 3,
    });
    const rowHeight = Math.max(45, descriptionHeight + 18);
    ensureSpace(rowHeight + 27);
    const tableTop = doc.y;
    doc.save();
    doc.roundedRect(PAGE_PADDING, tableTop, contentWidth, 25, 4).fill(NAVY);
    doc.restore();
    doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#ffffff")
      .text("DESCRIPTION", PAGE_PADDING + 10, tableTop + 8, {
        width: descriptionWidth - 20,
        lineBreak: false,
      });
    doc.text("AMOUNT", PAGE_PADDING + descriptionWidth, tableTop + 8, {
      width: contentWidth - descriptionWidth - 10,
      align: "right",
      lineBreak: false,
    });
    doc.save();
    doc.roundedRect(PAGE_PADDING, tableTop + 25, contentWidth, rowHeight, 4)
      .fillAndStroke("#ffffff", RULE);
    doc.restore();
    doc.font("Helvetica").fontSize(8.5).fillColor(INK)
      .text(description, PAGE_PADDING + 10, tableTop + 34, {
        width: descriptionWidth - 18,
        lineGap: 3,
      });
    doc.font("Helvetica-Bold").fontSize(8.5).fillColor(INK)
      .text(`${displayText(invoice.currency, "")} ${formatAmount(invoice.amount)}`.trim(),
        PAGE_PADDING + descriptionWidth, tableTop + 35, {
        width: contentWidth - descriptionWidth - 10,
        align: "right",
        lineBreak: false,
      });
    doc.y = tableTop + 25 + rowHeight + 12;
    doc.x = PAGE_PADDING;

    ensureSpace(58);
    const totalTop = doc.y;
    doc.save();
    doc.roundedRect(PAGE_PADDING, totalTop, contentWidth, 48, 4)
      .fillAndStroke("#f8fafc", RULE);
    doc.restore();
    doc.font("Helvetica-Bold").fontSize(9).fillColor(NAVY)
      .text("TOTAL AMOUNT CHARGED", PAGE_PADDING + 12, totalTop + 17, {
        width: contentWidth - 190,
        lineBreak: false,
      });
    doc.font("Helvetica-Bold").fontSize(15).fillColor(RED)
      .text(`${displayText(invoice.currency, "")} ${formatAmount(invoice.amount)}`.trim(),
        pageWidth - PAGE_PADDING - 176, totalTop + 15, {
          width: 164,
          align: "right",
          lineBreak: false,
        });
    doc.y = totalTop + 57;
    doc.x = PAGE_PADDING;
    doc.font("Helvetica").fontSize(7.5).fillColor(MUTED)
      .text("Tax breakdown is not recorded in this invoice snapshot.", PAGE_PADDING, doc.y, {
        width: contentWidth,
      });
    doc.moveDown(0.25);

    const payment = paymentDetails(invoice);
    drawSectionHeading("Payment");
    addLabelValue("Payment status", payment.status);
    if (payment.paidAt) addLabelValue("Paid date", formatDate(payment.paidAt));
    if (payment.reference) addLabelValue("Transaction reference", payment.reference);

    const range = doc.bufferedPageRange();
    for (let index = range.start; index < range.start + range.count; index += 1) {
      doc.switchToPage(index);
      drawPageFooter(index + 1, range.count);
    }

    doc.end();
  });
};
