import type { invoicePayments, saleSettlement } from "@/domain/customers";
import { paymentDescription } from "../domain/payment-details";
import type { Sale } from "@/domain/types";
import { dateLabel } from "../domain/engine";

/** Presentation-only customer document. Never copy the full sale or device records. */
export const invoiceLayout = {
  width: 210,
  height: 297,
  margin: 12,
  primary: "#486ab8",
  text: "#27364b",
  muted: "#7c8898",
  border: "#edf0f5",
  tableHeader: "#eef3fb",
  fontSize: 9,
  smallFontSize: 8.25,
  titleSize: 19,
  lineHeight: 4.5,
  cellPadding: 3.2,
  summaryWidth: 84,
  summaryRowHeight: 6.5,
  summaryTotalHeight: 11.5,
  itemColumns: [80, 14, 32, 28, 32],
} as const;
export const invoiceMoney = (amount: number) =>
  `BDT ${new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(amount / 100)}`;

export function invoiceDocument(
  sale: Sale,
  settlement: ReturnType<typeof saleSettlement>,
  payments: ReturnType<typeof invoicePayments> = [],
) {
  const totals: { label: string; value: number; total?: boolean }[] = [
    {
      label: "Subtotal",
      value: sale.lines.reduce((sum, line) => sum + line.price, 0),
    },
    {
      label: "Discount",
      value: sale.lines.reduce((sum, line) => sum + line.discount, 0),
    },
    { label: "Grand total", value: sale.total, total: true },
    { label: "Original payment", value: sale.received },
    ...(sale.method === "Cash"
      ? [
          { label: "Cash tendered", value: sale.tendered },
          { label: "Original change", value: sale.tendered - sale.received },
        ]
      : []),
    { label: "Later collections", value: settlement.later },
    { label: "Return value", value: settlement.returnValue },
    { label: "Return due reduction", value: settlement.dueReduction },
    { label: "Cash refunded", value: settlement.refunds },
    ...(sale.cancellation
      ? [
          {
            label: "Cancellation due cleared",
            value: sale.cancellation.dueCleared,
          },
        ]
      : []),
    { label: "Current outstanding", value: settlement.due, total: true },
  ];
  return {
    id: sale.id,
    date: dateLabel(sale.date),
    status: sale.status,
    business: {
      name: sale.invoice.name,
      address: sale.invoice.address,
      phone: sale.invoice.phone,
      logo: sale.invoice.logo,
    },
    customer: {
      name: sale.customer || "Walk-in customer",
      mobile: sale.phone,
      address: sale.customerAddress ?? "",
      email: sale.customerEmail ?? "",
    },
    method: sale.method,
    reference: sale.reference,
    paymentDetails: paymentDescription(sale.paymentDetails, true),
    items: sale.lines.map((line) => ({
      id: line.deviceId,
      description: line.description,
      imei: line.imei1,
      warranty: line.warranty,
      quantity: "1",
      price: invoiceMoney(line.price),
      discount: invoiceMoney(line.discount),
      amount: invoiceMoney(line.price - line.discount),
    })),
    itemHeaders: [
      "Product / specifications",
      "Qty",
      "Price",
      "Discount",
      "Amount",
    ],
    totals: totals.map((row) => ({
      ...row,
      formatted: invoiceMoney(row.value),
    })),
    settlement: [
      `Payment status: ${settlement.status}`,
      ...(sale.dueDate ? [`Repayment date: ${dateLabel(sale.dueDate)}`] : []),
      ...(sale.cancellation
        ? [`Cancelled: ${dateLabel(sale.cancellation.date)}`]
        : []),
      `Settlement as of ${dateLabel(settlement.asOf)}`,
    ],
    payments:
      settlement.later > 0 || settlement.returnValue > 0 || settlement.cancelled
        ? payments.map((payment) => ({
            id: payment.id,
            date: dateLabel(payment.date),
            type: payment.type,
            method: payment.method,
            reference: payment.reference,
            details: payment.details ?? "",
            amount: invoiceMoney(payment.amount),
          }))
        : [],
    paymentHeaders: ["Date", "Type", "Method / reference", "Amount"],
    terms: [sale.invoice.warranty, sale.invoice.terms].filter(Boolean),
    thankYou: `Thank you for choosing ${sale.invoice.name}.`,
  };
}
export type InvoiceDocument = ReturnType<typeof invoiceDocument>;
