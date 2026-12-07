import type { jsPDF } from "jspdf";
import { containLogo } from "./branding";
import { loadBrandImage } from "./brand-assets";
import {
  invoiceLayout as layout,
  type InvoiceDocument,
} from "./invoice-document";

let fonts: Promise<string[]> | undefined;
function loadFonts() {
  return (fonts ??= Promise.all(
    ["Regular", "SemiBold"].map(async (weight) => {
      const response = await fetch(`/fonts/Outfit-${weight}.ttf`);
      if (!response.ok) throw new Error("Invoice font unavailable");
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return btoa(binary);
    }),
  ).catch((error) => {
    fonts = undefined;
    throw error;
  }));
}
type TextStyle = {
  bold?: boolean;
  size?: number;
  color?: string;
  align?: "left" | "right";
};
type Cell = {
  text: string;
  bold?: boolean;
  color?: string;
  details?: string[];
};

/** Vector text and tables, using the same document and A4 design as the preview. */
export async function renderInvoicePdf(
  document: InvoiceDocument,
): Promise<jsPDF> {
  const [{ jsPDF }, embedded, logo, mark] = await Promise.all([
    import("jspdf"),
    loadFonts(),
    loadBrandImage("logo"),
    loadBrandImage("mark"),
  ]);
  const pdf = new jsPDF({
    unit: "mm",
    format: "a4",
    compress: true,
    putOnlyUsedFonts: true,
  });
  for (const [i, weight] of ["normal", "bold"].entries()) {
    pdf.addFileToVFS(`Outfit-${weight}.ttf`, embedded[i]);
    pdf.addFont(`Outfit-${weight}.ttf`, "Outfit", weight);
  }
  pdf.setProperties({
    title: `Invoice ${document.id}`,
    author: document.business.name,
    subject: "Customer invoice",
  });
  const { margin, lineHeight } = layout;
  const right = layout.width - margin;
  const width = right - margin;
  const bottom = layout.height - margin - 6;
  let y = margin;
  function font(style: TextStyle = {}) {
    pdf.setFont("Outfit", style.bold ? "bold" : "normal");
    pdf.setFontSize(style.size ?? layout.fontSize);
    pdf.setTextColor(style.color ?? layout.text);
  }
  function wrapped(text: string, maxWidth: number, style: TextStyle = {}) {
    font(style);
    return pdf.splitTextToSize(text || " ", maxWidth) as string[];
  }
  function draw(
    lines: string[] | string,
    x: number,
    top: number,
    style: TextStyle = {},
  ) {
    font(style);
    const size = style.size ?? layout.fontSize;
    pdf.text(lines, x, top + ((size * 25.4) / 72) * 0.8, {
      align: style.align ?? "left",
      lineHeightFactor: lineHeight / ((size * 25.4) / 72),
    });
  }
  function rule(
    top: number,
    color: string = layout.border,
    thickness = 0.25,
    x: number = margin,
    end: number = right,
  ) {
    pdf.setDrawColor(color);
    pdf.setLineWidth(thickness);
    pdf.line(x, top, end, top);
  }
  function page() {
    pdf.addPage();
    const size = containLogo("mark", 10, 8);
    pdf.addImage(mark, "PNG", margin, margin, size.width, size.height);
    draw(document.id, right, margin + 1, {
      bold: true,
      align: "right",
      color: layout.primary,
    });
    rule(margin + 10);
    y = margin + 14;
  }
  function ensure(height: number) {
    if (y + height > bottom) page();
  }
  function paragraph(text: string, style: TextStyle = {}, gap = 1.3) {
    const lines = wrapped(text, width, style);
    for (const line of lines) {
      ensure(lineHeight);
      draw(line, margin, y, style);
      y += lineHeight;
    }
    y += gap;
  }

  let businessY = y;
  const logoSize = containLogo("logo", layout.logo.width, layout.logo.height);
  pdf.addImage(logo, "PNG", margin, businessY, logoSize.width, logoSize.height);
  businessY += logoSize.height + 2.6;
  const brand = wrapped(document.business.name, 112, {
    bold: true,
    size: layout.titleSize,
  });
  font({ bold: true, size: layout.titleSize });
  pdf.setTextColor(layout.primary);
  pdf.text(brand, margin, businessY + 5.3, { lineHeightFactor: 1.15 });
  businessY += brand.length * 7.7;
  for (const value of [
    document.business.address,
    document.business.phone,
  ].filter(Boolean)) {
    const lines = wrapped(value, 112, {
      size: layout.smallFontSize,
      color: layout.muted,
    });
    draw(lines, margin, businessY, {
      size: layout.smallFontSize,
      color: layout.muted,
    });
    businessY += lines.length * lineHeight + 1.3;
  }
  let identityY = y;
  pdf.setCharSpace(0.53);
  draw("INVOICE", right, identityY, { size: 15, align: "right" });
  pdf.setCharSpace(0);
  identityY += 9;
  for (const value of [document.id, document.date]) {
    const lines = wrapped(value, 63, { size: 9.75 });
    draw(lines, right, identityY, {
      size: 9.75,
      align: "right",
      color: value === document.id ? layout.primary : layout.muted,
    });
    identityY += lines.length * lineHeight + 1.3;
  }
  font({ size: 8 });
  const badgeWidth = pdf.getTextWidth(document.status) + 6;
  const green = document.status === "Completed";
  const red = document.status === "Cancelled" || document.status === "Returned";
  pdf.setFillColor(green ? "#e7f7ef" : red ? "#fcebed" : "#fff5df");
  pdf.roundedRect(right - badgeWidth, identityY + 1, badgeWidth, 6, 2, 2, "F");
  draw(document.status, right - 3, identityY + 2, {
    size: 8,
    align: "right",
    color: green ? "#258b62" : red ? "#c95763" : "#a47c30",
  });
  y = Math.max(businessY, identityY + 8) + 6.6;
  rule(y, layout.primary, 0.5);
  y += 6.8;

  let billY = y;
  draw("BILL TO", margin, billY, {
    size: layout.smallFontSize,
    color: layout.muted,
  });
  billY += 6.3;
  const customer = wrapped(document.customer.name, 112, {
    bold: true,
    size: 10,
  });
  draw(customer, margin, billY, { bold: true, size: 10 });
  billY += customer.length * lineHeight + 1.3;
  for (const value of [
    document.customer.mobile,
    document.customer.address,
    document.customer.email,
  ].filter(Boolean)) {
    const lines = wrapped(value, 112, { size: layout.smallFontSize });
    draw(lines, margin, billY, {
      size: layout.smallFontSize,
      color: layout.muted,
    });
    billY += lines.length * lineHeight + 1.3;
  }
  let paymentY = y;
  for (const value of [
    `Payment: ${document.method}`,
    ...(document.reference ? [`Reference: ${document.reference}`] : []),
    ...(document.paymentDetails ? [document.paymentDetails] : []),
    `${document.items.length} device${document.items.length === 1 ? "" : "s"}`,
  ]) {
    const lines = wrapped(value, 63, { size: layout.smallFontSize });
    draw(lines, right, paymentY, {
      size: layout.smallFontSize,
      color: layout.muted,
      align: "right",
    });
    paymentY += lines.length * lineHeight + 1.3;
  }
  y = Math.max(billY, paymentY) + 6.8;

  function table(
    headers: string[],
    columns: readonly number[],
    rows: Cell[][],
    rightColumns: number[],
  ) {
    const pad = layout.cellPadding;
    const headings = headers.map((text, i) =>
      wrapped(text.toUpperCase(), columns[i] - 2 * pad, { bold: true }),
    );
    const headingHeight =
      Math.max(...headings.map((cell) => cell.length)) * lineHeight + pad * 2;
    const data = rows.map((row) =>
      row.map((cell, i) =>
        [
          { text: cell.text, bold: cell.bold, color: cell.color },
          ...(cell.details ?? []).map((text) => ({
            text,
            bold: false,
            color: layout.muted,
          })),
        ].flatMap((run) =>
          wrapped(run.text, columns[i] - pad * 2, { bold: run.bold }).map(
            (text) => ({ ...run, text }),
          ),
        ),
      ),
    );
    function heading() {
      pdf.setFillColor(layout.tableHeader);
      pdf.rect(margin, y, width, headingHeight, "F");
      let x = margin;
      headings.forEach((lines, i) => {
        const align = rightColumns.includes(i) ? "right" : "left";
        draw(
          lines,
          align === "right" ? x + columns[i] - pad : x + pad,
          y + pad,
          { bold: true, align },
        );
        x += columns[i];
      });
      y += headingHeight;
    }
    const firstHeight = data[0]
      ? Math.max(...data[0].map((cell) => cell.length)) * lineHeight + pad * 2
      : 0;
    ensure(
      headingHeight +
        Math.min(firstHeight, bottom - margin - 14 - headingHeight),
    );
    heading();
    for (const cells of data) {
      let count = Math.max(...cells.map((cell) => cell.length));
      if (
        y + count * lineHeight + pad * 2 > bottom &&
        count * lineHeight + pad * 2 <= bottom - margin - 14 - headingHeight
      ) {
        page();
        heading();
      }
      // Exceptionally long descriptions span continued rows instead of clipping.
      while (count > 0) {
        if (bottom - y < pad * 2 + lineHeight) {
          page();
          heading();
        }
        const take = Math.max(
          1,
          Math.min(count, Math.floor((bottom - y - pad * 2) / lineHeight)),
        );
        let x = margin;
        cells.forEach((lines, i) => {
          const align = rightColumns.includes(i) ? "right" : "left";
          const segment = lines.splice(0, take);
          segment.forEach((line, index) =>
            draw(
              line.text,
              align === "right" ? x + columns[i] - pad : x + pad,
              y + pad + index * lineHeight,
              { bold: line.bold, color: line.color, align },
            ),
          );
          x += columns[i];
        });
        y += take * lineHeight + pad * 2;
        rule(y);
        count = Math.max(...cells.map((cell) => cell.length));
        if (count) {
          page();
          heading();
        }
      }
    }
  }
  table(
    document.itemHeaders,
    layout.itemColumns,
    document.items.map((item) => [
      {
        text: item.description,
        bold: true,
        details: [
          `IMEI: ${item.imei}`,
          ...(item.warranty ? [`Warranty: ${item.warranty}`] : []),
        ],
      },
      { text: item.quantity },
      { text: item.price },
      { text: item.discount },
      { text: item.amount },
    ]),
    [2, 3, 4],
  );
  y += 5.3;
  const summaryX = right - layout.summaryWidth;
  const summaryRows = document.totals.map((row) => {
    const size = row.total ? 15.75 : layout.fontSize;
    font({ bold: true, size });
    const valueWidth = pdf.getTextWidth(row.formatted);
    // Very large totals remain readable: allow the label to wrap or move above.
    const available = layout.summaryWidth - valueWidth - 3;
    const stacked = available < 25;
    const labels = wrapped(
      row.label,
      stacked ? layout.summaryWidth : available,
    );
    const height = row.total
      ? layout.summaryTotalHeight + (labels.length - 1) * lineHeight
      : layout.summaryRowHeight + (labels.length - 1) * lineHeight;
    return { row, size, labels, height: height + (stacked ? 6 : 0), stacked };
  });
  const settlementRows = document.settlement.map((value) =>
    wrapped(value, layout.summaryWidth, { size: layout.smallFontSize }),
  );
  const summaryHeight =
    summaryRows.reduce((sum, row) => sum + row.height, 0) +
    settlementRows.reduce(
      (sum, lines) => sum + lines.length * lineHeight + 1.3,
      0,
    );
  // Match the print layout: keep ordinary totals together on one page.
  if (summaryHeight <= bottom - margin) ensure(summaryHeight);
  for (const { row, size, labels, height, stacked } of summaryRows) {
    ensure(height);
    if (row.total) {
      pdf.setLineDashPattern([0.5, 0.8], 0);
      rule(y, layout.border, 0.3, summaryX);
      pdf.setLineDashPattern([], 0);
    }
    const top = y + (row.total ? 3.5 : 1);
    draw(labels, summaryX, top, {
      color: row.total ? layout.text : layout.muted,
    });
    draw(
      row.formatted,
      right,
      top + (stacked ? labels.length * lineHeight + 1 : 0),
      {
        size,
        bold: true,
        color: row.total ? layout.primary : layout.text,
        align: "right",
      },
    );
    y += height;
  }
  for (const lines of settlementRows) {
    ensure(lines.length * lineHeight + 1.3);
    draw(lines, summaryX, y, {
      size: layout.smallFontSize,
      color: layout.muted,
    });
    y += lines.length * lineHeight + 1.3;
  }
  y += 9.3;
  ensure(17);
  rule(y);
  y += 5.8;
  if (document.payments.length) {
    ensure(40);
    paragraph("Payment history", { bold: true, size: 10 }, 3);
    table(
      document.paymentHeaders,
      [30, 39, 82, 35],
      document.payments.map((payment) => [
        { text: payment.date },
        { text: payment.type },
        {
          text: `${payment.method}\n${payment.reference}${payment.details ? `\n${payment.details}` : ""}`,
        },
        { text: payment.amount },
      ]),
      [3],
    );
    y += 4;
  }
  for (const value of document.terms)
    paragraph(value, { size: layout.smallFontSize, color: layout.muted });
  y += 4.5;
  paragraph(document.thankYou, { bold: true, color: layout.primary });
  if (pdf.getNumberOfPages() > 1) {
    const count = pdf.getNumberOfPages();
    for (let i = 1; i <= count; i++) {
      pdf.setPage(i);
      draw(
        `${document.id}  |  ${i} / ${count}`,
        right,
        layout.height - margin + 1,
        { size: 7, color: layout.muted, align: "right" },
      );
    }
  }
  return pdf;
}
