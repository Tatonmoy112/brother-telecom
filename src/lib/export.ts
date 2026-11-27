import type { saleSettlement, invoicePayments } from "@/domain/customers";
import type { Sale } from "@/domain/types";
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
/** Customer-only snapshot: never reads device costs, suppliers or internal notes. */
export async function invoicePdf(
  sale: Sale,
  settlement?: ReturnType<typeof saleSettlement>,
  payments: ReturnType<typeof invoicePayments> = [],
) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF();
  let y = 20;
  if (sale.invoice.logo) {
    try {
      pdf.addImage(
        sale.invoice.logo,
        sale.invoice.logo.includes("image/png") ? "PNG" : "JPEG",
        15,
        y,
        30,
        15,
      );
      y += 20;
    } catch {
      /* text brand remains printable */
    }
  }
  pdf.setTextColor(72, 106, 184);
  pdf.setFontSize(22);
  pdf.text(sale.invoice.name, 15, y);
  y += 9;
  pdf.setTextColor(80);
  pdf.setFontSize(10);
  function line(text: string, size = 10) {
    pdf.setFontSize(size);
    const wrapped = pdf.splitTextToSize(text, 178) as string[];
    for (const l of wrapped) {
      if (y > 272) {
        pdf.addPage();
        y = 20;
      }
      pdf.text(l, 15, y);
      y += 6;
    }
  }
  line(sale.invoice.address);
  line(sale.invoice.phone);
  y += 7;
  line(`INVOICE ${sale.id}`, 15);
  line(`Date: ${sale.date} | Status: ${sale.status}`);
  line(
    `Customer: ${sale.customer || "Walk-in customer"} ${sale.phone ? `| ${sale.phone}` : ""}`,
  );
  y += 7;
  const bdt = (n: number) =>
    `BDT ${(n / 100).toLocaleString("en-BD", { minimumFractionDigits: 2 })}`;
  sale.lines.forEach((l, i) => {
    line(`${i + 1}. ${l.description}`, 11);
    line(`IMEI: ${l.imei1} | Quantity: 1`);
    line(
      `Unit price: ${bdt(l.price)} | Discount: ${bdt(l.discount)} | Net: ${bdt(l.price - l.discount)}`,
    );
    if (l.warranty) line(`Warranty: ${l.warranty}`);
    y += 5;
  });
  y += 4;
  line(`Grand total: ${bdt(sale.total)}`, 13);
  line(`Paid: ${bdt(sale.received)} | Payment method: ${sale.method}`);
  if (sale.reference) line(`Payment reference: ${sale.reference}`);
  if (sale.method === "Cash")
    line(
      `Cash tendered: ${bdt(sale.tendered)} | Original change: ${bdt(sale.tendered - sale.received)}`,
    );
  if (sale.customerAddress) line(sale.customerAddress);
  if (sale.customerEmail) line(sale.customerEmail);
  if (settlement) {
    line(`Later collections: ${bdt(settlement.later)}`);
    line(
      `Return value: ${bdt(settlement.returnValue)} | Due reduction: ${bdt(settlement.dueReduction)}`,
    );
    line(`Cash refunded: ${bdt(settlement.refunds)}`);
    if (sale.cancellation)
      line(
        `Cancellation ${sale.cancellation.date}: due cleared ${bdt(sale.cancellation.dueCleared)}`,
      );
    line(
      `Current outstanding: ${bdt(settlement.due)} | Payment status: ${settlement.status}`,
      12,
    );
    if (sale.dueDate) line(`Repayment date: ${sale.dueDate}`);
    line(`Settlement as of ${settlement.asOf}`);
  }
  if (
    payments.length &&
    settlement &&
    (settlement.later > 0 || settlement.returnValue > 0 || settlement.cancelled)
  ) {
    y += 6;
    line("Payment history", 12);
    for (const p of payments)
      line(
        `${p.date} | ${p.type} | ${p.method} | ${bdt(p.amount)} | ${p.reference}`,
      );
  }
  y += 12;
  line(sale.invoice.warranty);
  line(sale.invoice.terms);
  line(`Thank you for choosing ${sale.invoice.name}.`);
  pdf.save(`${sale.id}.pdf`);
}
