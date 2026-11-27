import type { InvoiceDocument } from "./invoice-document";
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
  const { Workbook } = await import("exceljs");
  const book = new Workbook();
  const sheet = book.addWorksheet("Report");
  sheet.addRow(headers);
  rows.forEach((row) => sheet.addRow(row));
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF486AB8" },
  };
  sheet.columns.forEach((c) => {
    c.width = 24;
  });
  sheet.views = [{ state: "frozen", ySplit: 1 }];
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
