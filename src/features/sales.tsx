"use client";
import { DatePicker } from "@/components/date-picker";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Plus, Printer, Undo2 } from "lucide-react";
import toast from "react-hot-toast";
import { useDemo } from "@/store/provider";
import {
  dateLabel,
  money,
  permittedSale,
  returned,
  saleFinancials,
  today,
} from "@/domain/engine";
import type { Method, Sale } from "@/domain/types";
import {
  Badge,
  Button,
  Card,
  Confirm,
  Field,
  Modal,
  MoneyInput,
  PageHead,
  Section,
  Select,
  SummaryLine,
  Table,
  Toolbar,
} from "@/components/ui";
import { csv, invoicePdf } from "@/lib/export";
import { invoiceDocument } from "@/lib/invoice-document";
import { InvoiceView } from "@/components/invoice";
import { invoicePayments, saleSettlement } from "@/domain/customers";
import {
  PaymentDetailsFields,
  usePaymentDetails,
} from "@/components/payment-details-fields";
import { AccessDenied } from "@/components/shell";

export { NewSale } from "./new-sale";

export function CustomerReturn({
  sale,
  onClose,
}: {
  sale: Sale;
  onClose: () => void;
}) {
  const { s, run } = useDemo();
  const router = useRouter();
  const eligible = sale.lines.filter((l) => !returned(s, sale.id, l.deviceId));
  const [deviceId, setDeviceId] = useState(eligible[0]?.deviceId ?? "");
  const line = eligible.find((l) => l.deviceId === deviceId);
  const [amount, setAmount] = useState(line ? line.price - line.discount : 0);
  const [imei, setImei] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<Method>(sale.method);
  const [exchange, setExchange] = useState(false);
  const details = usePaymentDetails();
  const [refundReference, setRefundReference] = useState("");
  return (
    <Modal
      title="Return a sold device"
      subtitle={`Original invoice: ${sale.id}`}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const id = run({
            type: "customerReturn",
            paymentDetails: details.forMethod(method),
            paymentReference: refundReference,
            saleId: sale.id,
            deviceId,
            imei,
            amount,
            reason,
            date,
            method,
          });
          if (id) {
            onClose();
            if (exchange) router.push(`/sales/new/exchange/${id}`);
          }
        }}
      >
        <div className="form-grid">
          <Field label="Exact device *" className="span-2">
            <Select
              label="Select sold device"
              value={deviceId}
              onChange={(id) => {
                setDeviceId(id);
                const l = eligible.find((l) => l.deviceId === id);
                setAmount(l ? l.price - l.discount : 0);
                setImei("");
              }}
              options={eligible.map((l) => ({
                value: l.deviceId,
                label: `${l.description} · ${l.imei1}`,
              }))}
            />
          </Field>
          <Field label="Verify physical IMEI *">
            <input
              required
              value={imei}
              onChange={(e) => setImei(e.target.value.trim())}
              inputMode="numeric"
              maxLength={15}
              placeholder="Scan the IMEI on the device"
            />
          </Field>
          <Field
            label="Return value *"
            hint={`Maximum: ${money(line ? line.price - line.discount : 0)}`}
          >
            <MoneyInput
              required={!line || line.price - line.discount > 0}
              value={amount}
              onChange={setAmount}
            />
          </Field>
          <Field label="Return date">
            <DatePicker
              max={today()}
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          <Field label="Refund method">
            <Select
              value={method}
              label="Refund method"
              onChange={(v) => setMethod(v as Method)}
              options={Array.from(
                new Set<Method>(["Cash", ...s.settings.paymentMethods]),
              ).map((value) => ({
                value,
                label: value,
              }))}
            />
          </Field>
          <Field label="Return reason *" className="span-2">
            <textarea
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <PaymentDetailsFields
            method={method}
            amount={Math.max(0, amount - saleSettlement(s, sale).due)}
            reference={refundReference}
            onReference={setRefundReference}
            details={details}
            recipient="customer receiving"
          />
        </div>
        <div className="notice warning" style={{ marginTop: 18 }}>
          Returned phones are quarantined until the owner records an inspection.
          The refund and original device cost reversal update reports.
        </div>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 9,
            marginTop: 18,
            fontSize: 12,
          }}
        >
          <input
            type="checkbox"
            checked={exchange}
            onChange={(e) => setExchange(e.target.checked)}
          />
          Continue to a linked replacement sale (exchange)
        </label>
        <SummaryLine
          label="Cash refund"
          value={Math.max(0, amount - saleSettlement(s, sale).due)}
        />
        <div className="form-footer">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button>
            <Undo2 size={15} />
            Authorize return & refund
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Sales({
  id,
  invoiceOnly = false,
}: {
  id?: string;
  invoiceOnly?: boolean;
}) {
  const { s, user, run } = useDemo();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [method, setMethod] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const pdfPending = useRef(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelMethod, setCancelMethod] = useState<Method>("Cash");
  const [cancelReference, setCancelReference] = useState("");
  const cancelDetails = usePaymentDetails();
  const sale = s.sales.find((x) => x.id === id);
  const owner = user?.role === "Owner";
  const document = sale
    ? invoiceDocument(sale, saleSettlement(s, sale), invoicePayments(s, sale))
    : null;
  async function downloadInvoice() {
    if (!document || pdfPending.current) return;
    pdfPending.current = true;
    setPdfBusy(true);
    try {
      await invoicePdf(document);
    } catch {
      toast.error("PDF could not be generated. Please try again.");
    } finally {
      pdfPending.current = false;
      setPdfBusy(false);
    }
  }
  if (id && !sale) return <PageHead title="Invoice not found" />;
  if (sale && user && !permittedSale(user, sale)) return <AccessDenied />;
  const rows = s.sales
    .filter(
      (x) =>
        user &&
        permittedSale(user, x) &&
        (!status || x.status === status) &&
        (!method || x.method === method) &&
        (!from || x.date >= from) &&
        (!to || x.date <= to) &&
        `${x.id} ${x.customer} ${x.phone} ${x.lines.map((l) => `${l.description} ${l.imei1}`).join(" ")}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  const financials = sale ? saleFinancials(s, sale) : null;
  return (
    <>
      <PageHead
        title={
          sale ? (invoiceOnly ? "Customer invoice" : sale.id) : "Sales history"
        }
        description={
          sale
            ? `${dateLabel(sale.date)} · ${sale.customer || "Walk-in customer"} · ${sale.method}`
            : owner
              ? "Every invoice, exact device and payment status."
              : "Your sales and customer invoices."
        }
        action={
          sale ? (
            <>
              <Button
                variant="secondary"
                onClick={downloadInvoice}
                disabled={pdfBusy}
                aria-busy={pdfBusy}
              >
                <Download size={14} />
                {pdfBusy ? "Preparing PDF..." : "Download PDF"}
              </Button>
              {invoiceOnly ? (
                <Button onClick={() => window.print()}>
                  <Printer size={14} />
                  Print invoice
                </Button>
              ) : (
                <Link
                  className="btn btn-primary"
                  href={`/sales/${sale.id}/invoice`}
                >
                  <Printer size={14} />
                  View & print invoice
                </Link>
              )}
              {owner &&
                !invoiceOnly &&
                ["Completed", "Partially Returned"].includes(sale.status) && (
                  <Button
                    variant="secondary"
                    onClick={() => setReturnOpen(true)}
                  >
                    <Undo2 size={14} />
                    Return / exchange
                  </Button>
                )}
              {owner &&
                !invoiceOnly &&
                sale.status === "Completed" &&
                !sale.exchangeReturnId && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setCancelMethod(sale.method);
                      setCancelOpen(true);
                    }}
                  >
                    Cancel sale
                  </Button>
                )}
            </>
          ) : (
            <Link className="btn btn-primary" href="/sales/new">
              <Plus size={15} />
              New sale
            </Link>
          )
        }
      />
      {sale ? (
        <>
          {!invoiceOnly && (
            <div className="stats-grid no-print">
              <Card className="stat">
                <span className="stat-top">Invoice total</span>
                <strong>{money(sale.total)}</strong>
                <div className="stat-detail">
                  <Badge>{sale.status}</Badge>
                </div>
              </Card>
              <Card className="stat">
                <span className="stat-top">Cash refunded</span>
                <strong>{money(saleSettlement(s, sale).refunds)}</strong>
                <div className="stat-detail">
                  Net revenue: {money(financials!.revenue)}
                </div>
              </Card>
              {owner && (
                <Card className="stat">
                  <span className="stat-top">Adjusted gross profit</span>
                  <strong>{money(financials!.profit)}</strong>
                  <div className="stat-detail">
                    Owner only · actual device cost
                  </div>
                </Card>
              )}
            </div>
          )}
          <Card>{document && <InvoiceView document={document} />}</Card>
          {!invoiceOnly &&
            s.returns.some((r) => r.transactionId === sale.id) && (
              <div style={{ marginTop: 22 }}>
                <Section title="Linked returns & exchanges">
                  <Table
                    rows={s.returns.filter(
                      (r) =>
                        r.kind === "Customer" && r.transactionId === sale.id,
                    )}
                    rowKey={(r) => r.id}
                    columns={[
                      {
                        label: "Return",
                        render: (r) => (
                          <>
                            {r.id}
                            <small>{r.reason}</small>
                          </>
                        ),
                      },
                      { label: "Date", render: (r) => dateLabel(r.date) },
                      { label: "Return value", render: (r) => money(r.amount) },

                      {
                        label: "Cash refund",
                        render: (r) => money(r.cashRefund ?? r.amount),
                      },
                      {
                        label: "Exchange",
                        render: (r) =>
                          r.exchangeSaleId ? (
                            <Link
                              className="link"
                              href={`/sales/${r.exchangeSaleId}`}
                            >
                              {r.exchangeSaleId}
                            </Link>
                          ) : owner ? (
                            <Link
                              className="link"
                              href={`/sales/new/exchange/${r.id}`}
                            >
                              Create linked sale
                            </Link>
                          ) : (
                            "—"
                          ),
                      },
                    ]}
                  />
                </Section>
              </div>
            )}
          {sale.exchangeReturnId && (
            <div className="notice no-print" style={{ marginTop: 20 }}>
              Replacement sale linked to return {sale.exchangeReturnId}. Both
              transactions remain in history.
            </div>
          )}
        </>
      ) : (
        <Card>
          <Toolbar
            search={search}
            onSearch={setSearch}
            placeholder="Search invoice, customer mobile, model or IMEI..."
            onExport={
              owner
                ? () =>
                    csv(
                      "sales",
                      [
                        "Invoice",
                        "Date",
                        "Customer",
                        "Mobile",
                        "Products",
                        "IMEIs",
                        "Amount BDT",
                        "Payment",
                        "Status",
                      ],
                      rows.map((x) => [
                        x.id,
                        x.date,
                        x.customer || "Walk-in",
                        x.phone,
                        x.lines.map((l) => l.description).join("; "),
                        x.lines.map((l) => l.imei1).join("; "),
                        x.total / 100,
                        x.method,
                        x.status,
                      ]),
                    )
                : undefined
            }
          />
          <div className="filter-bar">
            <Select
              label="All sale statuses"
              value={status}
              onChange={setStatus}
              options={[
                "Completed",
                "Partially Returned",
                "Returned",
                "Cancelled",
              ].map((value) => ({ value, label: value }))}
            />
            <Select
              label="All payment methods"
              value={method}
              onChange={setMethod}
              options={["Cash", "Bank transfer", "Mobile wallet"].map(
                (value) => ({ value, label: value }),
              )}
            />
            <DatePicker
              aria-label="Sales from date"

              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <DatePicker
              aria-label="Sales to date"

              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <Table
            rows={rows}
            rowKey={(x) => x.id}
            columns={[
              {
                label: "Invoice / customer",
                sort: (x) => x.id,
                render: (x) => (
                  <>
                    <Link className="link" href={`/sales/${x.id}`}>
                      {x.id}
                    </Link>
                    <small>
                      {x.customer || "Walk-in customer"} {x.phone}
                    </small>
                  </>
                ),
              },
              {
                label: "Date",
                sort: (x) => x.date,
                render: (x) => dateLabel(x.date),
              },
              {
                label: "Product / IMEI",
                render: (x) => (
                  <>
                    <strong>
                      {x.lines[0]?.description.split(" · ")[0]}
                      {x.lines.length > 1 ? ` +${x.lines.length - 1}` : ""}
                    </strong>
                    <small className="mono">
                      {x.lines.map((l) => l.imei1).join(", ")}
                    </small>
                  </>
                ),
              },
              {
                label: "Amount",
                sort: (x) => x.total,
                render: (x) => <strong>{money(x.total)}</strong>,
              },
              {
                label: "Payment",
                render: (x) => (
                  <>
                    {x.method}
                    <small>
                      <Badge>{saleSettlement(s, x).status}</Badge>
                    </small>
                  </>
                ),
              },
              { label: "Status", render: (x) => <Badge>{x.status}</Badge> },
              {
                label: "Action",
                render: (x) => (
                  <div className="head-actions">
                    <Link className="btn btn-secondary" href={`/sales/${x.id}`}>
                      View
                    </Link>
                  </div>
                ),
              },
            ]}
          />
        </Card>
      )}
      {returnOpen && sale && (
        <CustomerReturn sale={sale} onClose={() => setReturnOpen(false)} />
      )}
      {cancelOpen && sale && (
        <Confirm
          title="Reverse this posted sale?"
          reason
          danger
          label="Authorize cancellation"
          onClose={() => setCancelOpen(false)}
          onConfirm={(reason) =>
            !!run({
              type: "cancelSale",
              method: cancelMethod,
              reference: cancelReference,
              paymentDetails: cancelDetails.forMethod(cancelMethod),
              saleId: sale.id,
              reason,
              date: today(),
            }) || false
          }
        >
          This refunds the payment received and restores the exact devices to
          available stock. The original invoice and cancellation history remain
          available.
          <div className="form-grid" style={{ marginTop: 16 }}>
            <Field label="Refund method">
              <Select
                label="Refund method"
                value={cancelMethod}
                onChange={(value) => setCancelMethod(value as Method)}
                options={Array.from(
                  new Set<Method>(["Cash", ...s.settings.paymentMethods]),
                ).map((value) => ({
                  value,
                  label: value,
                }))}
              />
            </Field>
            <PaymentDetailsFields
              method={cancelMethod}
              amount={saleSettlement(s, sale).netCollected}
              reference={cancelReference}
              onReference={setCancelReference}
              details={cancelDetails}
              recipient="customer receiving"
            />
          </div>
        </Confirm>
      )}
    </>
  );
}
