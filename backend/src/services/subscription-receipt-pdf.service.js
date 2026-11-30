import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { getBrandedPdfLogoPath } from "./branded-pdf.service.js";

const COLORS = {
  navy: "#14213d",
  red: "#e50914",
  ink: "#1f2937",
  muted: "#64748b",
  border: "#dbe2ea",
  light: "#f3f5f8",
  white: "#ffffff"
};
const PAGE_PADDING = 48;
const FOOTER_HEIGHT = 105;
const BODY_TOP = 116;
const BRANDED_RECEIPT_MARKER = "AURON_COLLECT_BRANDED_SUBSCRIPTION_RECEIPT_V1";

export const isBrandedSubscriptionReceiptPdf = (pdfBytes) =>
  Boolean(
    pdfBytes &&
    Buffer.from(pdfBytes).includes(Buffer.from(BRANDED_RECEIPT_MARKER))
  );

const formatDate = (value) => {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "Asia/Kolkata"
  }).format(date);
};

const formatBillingFrequency = (value) => {
  if (!value) return "Not recorded";
  return String(value)
    .toLowerCase()
    .split(/[_\s]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
};

const formatCurrency = (amount, currency) => {
  const numericAmount = Number(amount);
  const currencyCode = String(currency || "INR").trim().toUpperCase();
  if (!Number.isFinite(numericAmount) || !/^[A-Z]{3}$/.test(currencyCode)) {
    throw new Error("A valid amount and currency are required for a subscription receipt.");
  }
  const formattedAmount = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(numericAmount);
  return `${currencyCode} ${formattedAmount}`;
};

const configuredCompanyDetails = () => [
  process.env.COMPANY_BILLING_ADDRESS,
  process.env.COMPANY_GSTIN ? `GSTIN: ${process.env.COMPANY_GSTIN}` : null,
  process.env.COMPANY_SUPPORT_EMAIL
].filter((value) => typeof value === "string" && value.trim()).join(" · ");

export const receiptVerificationUrlFor = (token, origin) => {
  const configuredOrigin =
    process.env.PUBLIC_API_URL ||
    (process.env.NODE_ENV === "production" ? null : origin);
  if (!configuredOrigin) {
    throw new Error("Public API URL is required to generate a receipt QR code.");
  }
  const parsedOrigin = new URL(configuredOrigin);
  if (!["http:", "https:"].includes(parsedOrigin.protocol)) {
    throw new Error("Public API URL must use HTTP or HTTPS.");
  }
  parsedOrigin.pathname = `/api/receipts/verify/${token}`;
  parsedOrigin.search = "";
  parsedOrigin.hash = "";
  return parsedOrigin.toString();
};

const normalizedRows = (receipt) => {
  const details = [
    ["Receipt number", receipt.receiptNumber],
    ["Receipt issue date", formatDate(receipt.issueDate)],
    ["Payment ID", receipt.paymentId],
    ["Order ID", receipt.orderId],
    ["Subscription reference", receipt.subscriptionReference],
    ["Transaction reference", receipt.transactionReference]
  ];
  const customer = [
    ["Customer or organization", receipt.customerName],
    ["Verified billing email", receipt.verifiedBillingEmail || "Not available"],
    ["Billing address", receipt.billingAddress],
    ["Customer tax registration", receipt.customerTaxRegistration]
  ];
  const subscription = [
    ["Subscription plan", receipt.planName],
    ["Plan description", receipt.planDescription || "Not recorded"],
    ["Billing frequency", formatBillingFrequency(receipt.billingFrequency)],
    ["Subscription start date", formatDate(receipt.subscriptionStartDate)],
    ["Subscription end date / billing period", formatDate(receipt.subscriptionEndDate)]
  ];
  const payment = [
    ...(receipt.subtotal !== undefined && receipt.subtotal !== null
      ? [["Subtotal", formatCurrency(receipt.subtotal, receipt.currency)]]
      : []),
    ...(receipt.taxBreakdown || []).map(({ label, amount }) => [
      label,
      formatCurrency(amount, receipt.currency)
    ]),
    ["Currency", String(receipt.currency || "INR").trim().toUpperCase()],
    ["Payment method", receipt.paymentMethod || "Not recorded"],
    ["Payment status", receipt.paymentStatus || "Not recorded"]
  ];

  return [
    ["RECEIPT DETAILS", details],
    ["CUSTOMER DETAILS", customer],
    ["SUBSCRIPTION DETAILS", subscription],
    ["PAYMENT DETAILS", payment]
  ];
};

const drawHeaderAndWatermark = (document, logo, pageWidth, reissuedCopy) => {
  const pageHeight = document.page.height;
  document.save();
  document.fillColor(COLORS.red).rect(0, 0, pageWidth, 8).fill();
  document.restore();

  document.save();
  document.opacity(0.055);
  document.image(logo, (pageWidth - 220) / 2, 300, { width: 220 });
  document.restore();

  document.image(logo, PAGE_PADDING, 23, { fit: [52, 48] });
  document.font("Helvetica-Bold").fontSize(13).fillColor(COLORS.navy)
    .text("Alpha Auron Private Limited", 112, 26, { width: 220 });
  document.font("Helvetica-Bold").fontSize(10).fillColor(COLORS.red)
    .text("AURON COLLECT", 112, 45);
  document.font("Helvetica").fontSize(7.5).fillColor(COLORS.muted)
    .text("Track Every Invoice. Follow Up Smarter. Collect Faster.", 112, 61, {
      width: 250
    });
  document.font("Helvetica-Bold").fontSize(12).fillColor(COLORS.navy)
    .text(
      reissuedCopy ? "BRANDED REISSUED COPY" : "SUBSCRIPTION PAYMENT RECEIPT",
      pageWidth - 255,
      39,
      {
        width: 207,
        align: "right"
      }
    );
  document.moveTo(PAGE_PADDING, 91)
    .lineTo(pageWidth - PAGE_PADDING, 91)
    .lineWidth(1)
    .strokeColor(COLORS.border)
    .stroke();
  if (reissuedCopy) {
    document.font("Helvetica").fontSize(7.5).fillColor(COLORS.muted)
      .text(
        "Original issued receipt and payment record remain unchanged.",
        PAGE_PADDING,
        98,
        { width: pageWidth - PAGE_PADDING * 2, lineBreak: false }
      );
  }
  return Math.min(BODY_TOP, pageHeight - FOOTER_HEIGHT - 50);
};

const maxWordsThatFit = (document, words, width, maxHeight) => {
  let low = 1;
  let high = words.length;
  let fit = 0;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const candidate = words.slice(0, middle).join(" ");
    if (document.heightOfString(candidate, { width }) <= maxHeight) {
      fit = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return fit;
};

export const renderSubscriptionReceiptPdf = async ({
  receipt,
  verificationUrl,
  reissuedCopy = false
}) => {
  if (!receipt || !receipt.receiptNumber || !receipt.customerName || !receipt.planName) {
    throw new Error("Receipt number, customer name, and subscription plan are required.");
  }
  if (receipt.amountPaid === undefined || receipt.amountPaid === null) {
    throw new Error("A paid amount is required for a subscription receipt.");
  }

  const logoPath = getBrandedPdfLogoPath();
  const qrCode = verificationUrl
    ? await QRCode.toBuffer(verificationUrl, {
        type: "png",
        errorCorrectionLevel: "M",
        margin: 1,
        width: 144
      })
    : null;

  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      size: "A4",
      margin: PAGE_PADDING,
      bufferPages: true
    });
    document.info.Subject = BRANDED_RECEIPT_MARKER;
    const chunks = [];
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("error", reject);
    document.on("end", () => resolve(Buffer.concat(chunks)));

    const pageWidth = document.page.width;
    const pageHeight = document.page.height;
    const contentWidth = pageWidth - PAGE_PADDING * 2;
    const bodyBottom = pageHeight - FOOTER_HEIGHT;
    let y = drawHeaderAndWatermark(
      document,
      logoPath,
      pageWidth,
      reissuedCopy
    );

    const addPage = () => {
      document.addPage();
      y = drawHeaderAndWatermark(
        document,
        logoPath,
        pageWidth,
        reissuedCopy
      );
    };

    const ensureSpace = (height) => {
      if (y + height > bodyBottom) addPage();
    };

    const drawSection = (title) => {
      ensureSpace(28);
      document.save();
      document.fillColor(COLORS.light)
        .roundedRect(PAGE_PADDING, y, contentWidth, 19, 3)
        .fill();
      document.restore();
      document.font("Helvetica-Bold").fontSize(8).fillColor(COLORS.red)
        .text(title, PAGE_PADDING + 8, y + 5, { width: contentWidth - 16 });
      y += 25;
    };

    const drawRow = (label, value) => {
      const text = value === undefined || value === null || value === ""
        ? "Not recorded"
        : String(value);
      const labelWidth = 142;
      const valueX = PAGE_PADDING + labelWidth + 12;
      const valueWidth = contentWidth - labelWidth - 12;
      const words = text.replace(/\s+/g, " ").trim().split(" ");
      let firstChunk = true;

      while (words.length) {
        if (y + 15 > bodyBottom) addPage();
        const availableHeight = Math.max(12, bodyBottom - y - 4);
        document.font("Helvetica").fontSize(8.5);
        const wordCount = maxWordsThatFit(
          document,
          words,
          valueWidth,
          availableHeight
        );
        if (!wordCount) {
          addPage();
          continue;
        }

        const chunk = words.splice(0, wordCount).join(" ");
        const chunkHeight = document.heightOfString(chunk, { width: valueWidth });
        if (firstChunk) {
          document.font("Helvetica").fontSize(8).fillColor(COLORS.muted)
            .text(label, PAGE_PADDING, y, { width: labelWidth });
          firstChunk = false;
        }
        document.font("Helvetica").fontSize(8.5).fillColor(COLORS.ink)
          .text(chunk, valueX, y, { width: valueWidth });
        y += chunkHeight + 7;
      }

      document.moveTo(PAGE_PADDING, y - 3)
        .lineTo(pageWidth - PAGE_PADDING, y - 3)
        .lineWidth(0.35)
        .strokeColor(COLORS.border)
        .stroke();
    };

    for (const [sectionTitle, rows] of normalizedRows(receipt)) {
      drawSection(sectionTitle);
      for (const [label, value] of rows) {
        drawRow(label, value);
      }
      y += 5;
    }

    ensureSpace(52);
    document.save();
    document.fillColor(COLORS.navy)
      .roundedRect(PAGE_PADDING, y, contentWidth, 42, 4)
      .fill();
    document.restore();
    document.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.white)
      .text("TOTAL AMOUNT PAID", PAGE_PADDING + 12, y + 15, {
        width: 190
      });
    document.font("Helvetica-Bold").fontSize(14).fillColor(COLORS.white)
      .text(formatCurrency(receipt.amountPaid, receipt.currency), PAGE_PADDING + 205, y + 12, {
        width: contentWidth - 217,
        align: "right"
      });
    y += 54;

    if (qrCode) {
      ensureSpace(120);
      document.image(qrCode, PAGE_PADDING, y, { fit: [88, 88] });
      document.font("Helvetica-Bold").fontSize(8).fillColor(COLORS.navy)
        .text("SCAN TO VERIFY RECEIPT", PAGE_PADDING + 100, y + 18);
      document.font("Helvetica").fontSize(7.5).fillColor(COLORS.muted)
        .text("Scan to confirm the receipt number, payment status, and amount.", PAGE_PADDING + 100, y + 34, {
          width: contentWidth - 106
        });
      y += 96;
    }

    const companyDetails = configuredCompanyDetails();
    const pageRange = document.bufferedPageRange();
    for (let pageIndex = pageRange.start; pageIndex < pageRange.start + pageRange.count; pageIndex += 1) {
      document.switchToPage(pageIndex);
      document.moveTo(PAGE_PADDING, pageHeight - 85)
        .lineTo(pageWidth - PAGE_PADDING, pageHeight - 85)
        .lineWidth(0.7)
        .strokeColor(COLORS.border)
        .stroke();
      document.font("Helvetica").fontSize(7).fillColor(COLORS.muted)
        .text(
          "Alpha Auron Private Limited · AURON COLLECT · Thank you for choosing AURON COLLECT.",
          PAGE_PADDING,
          pageHeight - 76,
          { width: contentWidth, lineBreak: false, ellipsis: true }
        );
      if (companyDetails) {
        document.text(companyDetails, PAGE_PADDING, pageHeight - 65, {
          width: contentWidth - 85,
          lineBreak: false,
          ellipsis: true
        });
      }
      document.text(`Page ${pageIndex - pageRange.start + 1} of ${pageRange.count}`, pageWidth - PAGE_PADDING - 80, pageHeight - 65, {
        width: 80,
        align: "right",
        lineBreak: false
      });
    }

    document.end();
  });
};
