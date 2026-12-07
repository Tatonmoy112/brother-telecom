import type { InvoiceDocument } from "./invoice-document";
import { branding } from "./branding";
import { imageDataUrl, loadBrandImage } from "./brand-assets";
export type ExportCell = string | number;
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function csv(name: string, headers: string[], rows: ExportCell[][]) {
  const cell = (v: ExportCell) =>
    `"${(typeof v === "string" ? v.replace(/^[=+@-]/, "'$&") : String(v)).replaceAll('"', '""')}"`;
  download(
    new Blob(
      [
        "\uFEFF" +
          [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n"),
      ],
      { type: "text/csv;charset=utf-8;" },
    ),
    `${name}.csv`,
  );
}
export async function excel(
  name: string,
  headers: string[],
  rows: ExportCell[][],
) {
  const [{ Workbook }, logo] = await Promise.all([
    import("exceljs"),
    loadBrandImage("logo"),
  ]);
  const book = new Workbook();
  book.creator = branding.name;
  const sheet = book.addWorksheet("Report");
  sheet.addRow(["", `${branding.name} — ${name.replaceAll("-", " ")}`]);
  sheet.getRow(1).height = 60;
  if (headers.length > 2) sheet.mergeCells(1, 2, 1, headers.length);
  sheet.getCell("B1").font = {
    bold: true,
    size: 14,
    color: { argb: "FF486AB8" },
  };
  sheet.getCell("B1").alignment = { vertical: "middle", wrapText: true };
  const image = book.addImage({ base64: imageDataUrl(logo), extension: "png" });
  sheet.addImage(image, {
    tl: { col: 0, row: 0 },
    ext: {
      width: 128,
      height: (128 * branding.logo.height) / branding.logo.width,
    },
    editAs: "oneCell",
  });
  sheet.addRow(headers);
  rows.forEach((row) => sheet.addRow(row));
  sheet.getRow(2).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(2).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF486AB8" },
  };
  sheet.columns.forEach((c) => {
    c.width = 24;
  });
  sheet.views = [{ state: "frozen", ySplit: 2 }];
  const buffer = await book.xlsx.writeBuffer();
  download(
    new Blob([buffer as ArrayBuffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `${name}.xlsx`,
  );
}
/** Keep the PDF renderer lazy; exports do not load it until requested. */
export async function invoicePdf(document: InvoiceDocument) {
  const { renderInvoicePdf } = await import("./invoice-pdf");
  const pdf = await renderInvoicePdf(document);
  pdf.save(`${document.id}.pdf`);
}
