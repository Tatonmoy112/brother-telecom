"use client";
import Image from "next/image";
import type { CSSProperties } from "react";
import { Badge, HorizontalScroll } from "./ui";
import {
  invoiceLayout as layout,
  type InvoiceDocument,
} from "@/lib/invoice-document";

export function InvoiceView({ document: doc }: { document: InvoiceDocument }) {
  const style = {
    "--invoice-primary": layout.primary,
    "--invoice-text": layout.text,
    "--invoice-muted": layout.muted,
    "--invoice-border": layout.border,
    "--invoice-header": layout.tableHeader,
    "--invoice-width": `${layout.width}mm`,
    "--invoice-padding": `${layout.margin}mm`,
    "--invoice-font": `${layout.fontSize}pt`,
    "--invoice-small": `${layout.smallFontSize}pt`,
    "--invoice-title": `${layout.titleSize}pt`,
    "--invoice-line": `${layout.lineHeight}mm`,
    "--invoice-cell": `${layout.cellPadding}mm`,
    "--invoice-summary": `${layout.summaryWidth}mm`,
    "--invoice-row-padding": `${(layout.summaryRowHeight - layout.lineHeight) / 2}mm`,
    "--invoice-total-padding": `${(layout.summaryTotalHeight - layout.lineHeight) / 2}mm`,
  } as CSSProperties;
  return (
    <article className="invoice" style={style}>
      <div className="invoice-header">
        <div>
          {doc.business.logo && (
            <Image
              width={130}
              height={65}
              unoptimized
              className="invoice-logo"
              src={doc.business.logo}
              alt={`${doc.business.name} logo`}
            />
          )}
          <h1>{doc.business.name}</h1>
          {doc.business.address && <p>{doc.business.address}</p>}
          {doc.business.phone && <p>{doc.business.phone}</p>}
        </div>
        <div className="invoice-identity">
          <h2>INVOICE</h2>
          <p className="invoice-reference">{doc.id}</p>
          <p>{doc.date}</p>
          <div className="invoice-status">
            <Badge>{doc.status}</Badge>
          </div>
        </div>
      </div>
      <div className="invoice-info">
        <div>
          <p>BILL TO</p>
          <h3>{doc.customer.name}</h3>
          {doc.customer.mobile && <p>{doc.customer.mobile}</p>}
          {doc.customer.address && <p>{doc.customer.address}</p>}
          {doc.customer.email && <p>{doc.customer.email}</p>}
        </div>
        <div className="invoice-payment-info">
          <p>Payment: {doc.method}</p>
          {doc.reference && <p>Reference: {doc.reference}</p>}
          {doc.paymentDetails && <p>{doc.paymentDetails}</p>}
          <p>
            {doc.items.length} device{doc.items.length !== 1 ? "s" : ""}
          </p>
        </div>
      </div>
      <HorizontalScroll
        className="table-scroll invoice-table"
        label="Invoice items"
      >
        <table>
          <colgroup>
            {layout.itemColumns.map((width, i) => (
              <col key={i} style={{ width: `${(width / 186) * 100}%` }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {doc.itemHeaders.map((heading, i) => (
                <th key={heading} className={i > 1 ? "text-right" : ""}>
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {doc.items.map((item) => (
              <tr key={item.id}>
                <td>
                  <strong>{item.description}</strong>
                  <small className="mono">IMEI: {item.imei}</small>
                  {item.warranty && <small>Warranty: {item.warranty}</small>}
                </td>
                <td>{item.quantity}</td>
                <td className="text-right">{item.price}</td>
                <td className="text-right">{item.discount}</td>
                <td className="text-right">{item.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </HorizontalScroll>
      <div className="invoice-total">
        {doc.totals.map((row) => (
          <div
            key={row.label}
            className={`summary-line${row.total ? " summary-total" : ""}`}
          >
            <span>{row.label}</span>
            <strong>{row.formatted}</strong>
          </div>
        ))}
        {doc.settlement.map((text) => (
          <p key={text}>{text}</p>
        ))}
      </div>
      <div className="invoice-terms">
        {!!doc.payments.length && (
          <section
            className="invoice-payment-history"
            aria-label="Payment history"
          >
            <h3>Payment history</h3>
            <HorizontalScroll
              className="table-scroll invoice-history"
              label="Invoice payment history"
            >
              <table>
                <thead>
                  <tr>
                    {doc.paymentHeaders.map((heading, i) => (
                      <th key={heading} className={i === 3 ? "text-right" : ""}>
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {doc.payments.map((payment) => (
                    <tr key={payment.id}>
                      <td>{payment.date}</td>
                      <td>{payment.type}</td>
                      <td>
                        {payment.method}
                        <small>{payment.reference}</small>
                        {payment.details && <small>{payment.details}</small>}
                      </td>
                      <td className="text-right">{payment.amount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </HorizontalScroll>
          </section>
        )}
        {doc.terms.map((text, i) => (
          <p key={i}>{text}</p>
        ))}
        <h3 className="invoice-thanks">{doc.thankYou}</h3>
      </div>
    </article>
  );
}
