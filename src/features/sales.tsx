"use client";
import { DatePicker } from "@/components/date-picker";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Download,
  FileText,
  Eye,
  Plus,
  Printer,
  ShoppingBag,
  Trash2,
  Undo2,
} from "lucide-react";
import toast from "react-hot-toast";
import { useDemo } from "@/store/provider";
import {
  dateLabel,
  modelFor,
  money,
  permittedSale,
  returned,
  saleFinancials,
  today,
  uid,
  variantLabel,
} from "@/domain/engine";
import type { Method, Sale, SaleInput } from "@/domain/types";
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
import {
  CollectionDialog,
  CustomerEntry,
  type CustomerChoice,
} from "./customers";
import { invoicePayments, saleSettlement } from "@/domain/customers";
import {
  PaymentDetailsFields,
  usePaymentDetails,
} from "@/components/payment-details-fields";
import { WORKSPACE_STORAGE } from "@/store/workspace";
import { SalePhonePicker } from "./sale-phone-picker";
import { AccessDenied } from "@/components/shell";

export function NewSale({
  deviceId,
  exchangeId,
}: {
  deviceId?: string;
  exchangeId?: string;
}) {
  const { s, user, run, prepare } = useDemo();
  const router = useRouter();
  const key = useRef(uid("REQ"));
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const details = usePaymentDetails();
  const [preview, setPreview] = useState<NonNullable<
    ReturnType<typeof prepare>
  > | null>(null);
  const initialDevice = s.devices.find(
    (d) => d.id === deviceId && d.status === "In Stock",
  );
  const [lines, setLines] = useState<SaleInput["lines"]>(() =>
    initialDevice
      ? [
          {
            deviceId: initialDevice.id,
            price:
              s.variants.find((v) => v.id === initialDevice.variantId)
                ?.suggestedPrice || 0,
            discount: 0,
          },
        ]
      : [],
  );
  const [customerChoice, setCustomerChoice] = useState<CustomerChoice>({
    kind: "walkin",
  });
  const [pendingCustomer, setPendingCustomer] = useState(false);
  const [paymentMode, setPaymentMode] = useState<
    "Full payment" | "Credit sale"
  >("Full payment");
  const [dueDate, setDueDate] = useState("");
  const [method, setMethod] = useState<Method>(s.settings.paymentMethods[0]);
  const [reference, setReference] = useState("");
  const [date, setDate] = useState(today());
  const [received, setReceived] = useState<number | null>(null);
  const [tendered, setTendered] = useState<number | null>(null);
  const total = lines.reduce((a, l) => a + l.price - l.discount, 0);
  const subtotal = lines.reduce((a, l) => a + l.price, 0);
  const discount = lines.reduce((a, l) => a + l.discount, 0);
  const exchangeReturn = s.returns.find(
    (r) => r.id === exchangeId && r.kind === "Customer",
  );
  function add(id: string) {
    const d = s.devices.find((d) => d.id === id);
    if (!d || d.status !== "In Stock") {
      toast.error("This device is not available for sale.");
      return false;
    }
    if (lines.some((l) => l.deviceId === id)) {
      toast.error("This device is already on the invoice.");
      return false;
    }
    setLines([
      ...lines,
      {
        deviceId: id,
        price:
          s.variants.find((v) => v.id === d.variantId)?.suggestedPrice ?? 0,
        discount: 0,
      },
    ]);
    return true;
  }
  function complete(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (pendingCustomer) {
      toast.error("Select a matching customer or enter new customer details.");
      return;
    }
    const result = prepare(
      {
        type: "saleEntry",
        newCustomer:
          customerChoice.kind === "new" ? customerChoice.details : undefined,
        input: {
          date,
          lines,
          customerId:
            customerChoice.kind === "existing" ? customerChoice.id : undefined,
          customer: "",
          phone: "",
          paymentMode,
          dueDate: paymentMode === "Credit sale" ? dueDate : undefined,
          received: received ?? total,
          tendered:
            method === "Cash"
              ? (tendered ?? received ?? total)
              : (received ?? total),
          method,
          reference,
          paymentDetails: details.forMethod(method),
          exchangeReturnId: exchangeId,
        },
      },
      key.current,
    );
    if (result) setPreview(result);
  }
  function confirmSale() {
    if (!preview || pending.current) return;
    if (
      preview.userId !== user?.id ||
      localStorage.getItem(WORKSPACE_STORAGE) !== preview.raw
    ) {
      toast.error(
        "Workspace changed. Review a refreshed invoice preview before confirming.",
      );
      setPreview(null);
      return;
    }
    pending.current = true;
    setBusy(true);
    const id = run(preview.command, key.current, preview.raw);
    if (id) router.push(`/sales/${id}/invoice`);
    else {
      pending.current = false;
      setBusy(false);
    }
  }

  if (
    exchangeId &&
    (!exchangeReturn || exchangeReturn.exchangeSaleId || user?.role !== "Owner")
  )
    return (
      <PageHead
        title="Exchange unavailable"
        description="This return has already been settled or does not exist."
      />
    );
  return (
    <>
      <PageHead
        title={exchangeId ? "Complete an exchange" : "New sale"}
        description="Enter the customer, choose phones and payment details, then preview and confirm the invoice."
        action={
          <Link href="/sales" className="btn btn-secondary">
            Sales history
          </Link>
        }
      />
      {exchangeReturn && (
        <div className="notice" style={{ marginBottom: 20 }}>
          Original return: {exchangeReturn.id} · Return value{" "}
          {money(exchangeReturn.amount)}. Actual refund:{" "}
          {money(exchangeReturn.cashRefund ?? exchangeReturn.amount)}. New
          collection: {money(received ?? total)}. New due:{" "}
          {money(Math.max(0, total - (received ?? total)))}.
        </div>
      )}
      {!s.devices.some((device) => device.status === "In Stock") && (
        <div className="notice" style={{ marginBottom: 20 }}>
          <span>
            No phones available for sale.{" "}
            {user?.role === "Owner" ? (
              <Link href="/inventory/purchases/new" className="link">
                Record a purchase to receive stock.
              </Link>
            ) : (
              "Ask the Owner to receive stock first."
            )}
          </span>
        </div>
      )}
      <form onSubmit={complete} className="sale-checkout">
        <div className="sale-review-layout">
          <div className="stack checkout-main">
            <Section
              title="1. Customer details"
              subtitle="Leave these fields blank for a walk-in sale, or select or enter a customer."
            >
              <div className="card-body">
                <CustomerEntry
                  value={customerChoice}
                  onChange={setCustomerChoice}
                  onPending={setPendingCustomer}
                />
              </div>
            </Section>
            <Section
              title="2. Phones & invoice"
              subtitle="Choose each phone from stock, then confirm its selling price."
            >
              <div className="card-body">
                <SalePhonePicker
                  selectedIds={lines.map((l) => l.deviceId)}
                  onAdd={add}
                />
                <div className="sale-items-heading">
                  <h3>Invoice items</h3>
                  <span role="status">
                    {lines.length} individual{" "}
                    {lines.length === 1 ? "device" : "devices"} selected
                  </span>
                </div>
                {lines.length ? (
                  <div className="sale-items">
                    {lines.map((l, i) => {
                      const d = s.devices.find((d) => d.id === l.deviceId);
                      return (
                        <div className="sale-invoice-row" key={l.deviceId}>
                          <div className="sale-item-identity">
                            <strong>
                              {d
                                ? modelFor(s, d.variantId)?.name
                                : "Device unavailable"}
                            </strong>
                            <p>{d && variantLabel(s, d.variantId)}</p>
                            <span className="mono">
                              IMEI: {d?.imei1 ?? l.deviceId}
                            </span>
                            {d?.status !== "In Stock" && (
                              <Badge>Unavailable</Badge>
                            )}
                          </div>
                          <Field label="Selling price *">
                            <MoneyInput
                              required
                              aria-label={`Selling price ${i + 1}`}
                              value={l.price}
                              onChange={(v) =>
                                setLines(
                                  lines.map((x) =>
                                    x.deviceId === l.deviceId
                                      ? { ...x, price: v }
                                      : x,
                                  ),
                                )
                              }
                            />
                          </Field>
                          <Field label="Device discount">
                            <MoneyInput
                              aria-label={`Discount ${i + 1}`}
                              value={l.discount}
                              onChange={(v) =>
                                setLines(
                                  lines.map((x) =>
                                    x.deviceId === l.deviceId
                                      ? { ...x, discount: v }
                                      : x,
                                  ),
                                )
                              }
                            />
                          </Field>
                          <div className="sale-line-total">
                            <small>Line total</small>
                            <strong>{money(l.price - l.discount)}</strong>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            aria-label={`Remove invoice item ${i + 1}`}
                            onClick={() =>
                              setLines(
                                lines.filter((x) => x.deviceId !== l.deviceId),
                              )
                            }
                          >
                            <Trash2 size={15} />
                            Remove
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="empty sale-items-empty">
                    <ShoppingBag size={25} />
                    <h3>Your invoice is ready for its first phone</h3>
                    <p>Choose Add phone above or scan an exact IMEI.</p>
                  </div>
                )}
              </div>
            </Section>
            <Section
              title="3. Payment details"
              subtitle="Confirm how much is collected now and how the customer pays."
            >
              <div className="card-body form-grid">
                <Field label="Sale date">
                  <DatePicker
                    max={today()}
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </Field>
                <fieldset className="checkout-choices">
                  <legend>Payment terms</legend>
                  <div className="checkout-choice-options">
                    {(
                      [
                        "Full payment",
                        ...(user?.role === "Owner" ? ["Credit sale"] : []),
                      ] as const
                    ).map((value) => (
                      <label className="checkout-choice" key={value}>
                        <input
                          type="radio"
                          name="sale-payment-terms"
                          value={value}
                          checked={paymentMode === value}
                          onChange={() => {
                            setPaymentMode(value as typeof paymentMode);
                            if (value === "Full payment") setReceived(null);
                            setTendered(null);
                          }}
                        />
                        <span>{value}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="checkout-choices span-2">
                  <legend>Payment method</legend>
                  <div className="checkout-choice-options">
                    {s.settings.paymentMethods.map((value) => (
                      <label className="checkout-choice" key={value}>
                        <input
                          type="radio"
                          name="sale-payment-method"
                          value={value}
                          checked={method === value}
                          onChange={() => setMethod(value)}
                        />
                        <span>{value}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Field
                  label="Received amount"
                  hint={
                    paymentMode === "Credit sale"
                      ? "Amount collected now; the remainder stays due."
                      : "Must equal the full invoice total."
                  }
                >
                  <MoneyInput
                    aria-label="Received amount"
                    value={received ?? total}
                    onChange={setReceived}
                  />
                </Field>
                <Field
                  label="Repayment date"
                  hint={
                    paymentMode === "Credit sale"
                      ? "Required when an outstanding balance remains."
                      : "Applies only to credit sales."
                  }
                >
                  <DatePicker
                    aria-label="Repayment date"

                    min={date}
                    disabled={paymentMode !== "Credit sale"}
                    required={
                      paymentMode === "Credit sale" &&
                      (received ?? total) < total
                    }
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </Field>
                <Field
                  label="Cash tendered"
                  hint={
                    method === "Cash"
                      ? "Cash handed over, including any change to return."
                      : "Applies only to Cash payments."
                  }
                >
                  <MoneyInput
                    aria-label="Cash tendered"
                    disabled={method !== "Cash"}
                    value={
                      method === "Cash" ? (tendered ?? received ?? total) : 0
                    }
                    onChange={setTendered}
                  />
                </Field>
                <PaymentDetailsFields
                  method={method}
                  amount={received ?? total}
                  reference={reference}
                  onReference={setReference}
                  details={details}
                  recipient="shop receiving"
                />
                {paymentMode === "Full payment" &&
                  (received ?? total) !== total && (
                    <div className="notice warning span-2" role="alert">
                      Full payment is required. The Owner can select Credit sale
                      to leave an outstanding balance.
                    </div>
                  )}
              </div>
            </Section>
          </div>
          <Card className="summary-card">
            <div className="section-heading">
              <h2>4. Checkout</h2>
              <FileText size={17} color="#94a3b8" />
            </div>
            <div className="card-body">
              <div className="summary-line">
                <span>Quantity</span>
                <strong>
                  {lines.length} {lines.length === 1 ? "device" : "devices"}
                </strong>
              </div>
              <SummaryLine label="Subtotal" value={subtotal} />
              <SummaryLine label="Discounts" value={discount} />
              <SummaryLine label="Invoice total" value={total} total />
              <SummaryLine label="Received amount" value={received ?? total} />
              <SummaryLine
                label="Change to customer"
                value={
                  method === "Cash"
                    ? Math.max(
                        0,
                        (tendered ?? received ?? total) - (received ?? total),
                      )
                    : 0
                }
              />
              <SummaryLine
                label="Outstanding balance"
                value={Math.max(0, total - (received ?? total))}
                total
              />
              <Button disabled={busy || !lines.length}>
                <Eye size={15} />
                Preview invoice
              </Button>
              <p className="checkout-submit-hint">
                Review the phones, customer and payment details before saving.
              </p>
            </div>
          </Card>
        </div>
      </form>
      {preview && (
        <Modal
          title="Invoice preview - not yet saved"
          subtitle="Review this invoice. Stock and balances change only after you confirm the sale."
          wide
          onClose={() => {
            if (!busy) setPreview(null);
          }}
        >
          <InvoiceView
            document={invoiceDocument(
              preview.state.sales.find(
                (sale) => sale.id === preview.reference,
              )!,
              saleSettlement(
                preview.state,
                preview.state.sales.find(
                  (sale) => sale.id === preview.reference,
                )!,
              ),
              invoicePayments(
                preview.state,
                preview.state.sales.find(
                  (sale) => sale.id === preview.reference,
                )!,
              ),
            )}
          />
          <div className="form-footer preview-footer">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setPreview(null)}
            >
              Back to edit
            </Button>
            <Button
              type="button"
              disabled={busy}
              aria-busy={busy}
              onClick={confirmSale}
            >
              {busy ? "Saving sale..." : "Confirm sale"}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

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
            <MoneyInput required value={amount} onChange={setAmount} />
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
              options={s.settings.paymentMethods.map((value) => ({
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
          label="Reduce invoice due"
          value={Math.min(saleSettlement(s, sale).due, amount)}
        />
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
  const [paymentStatus, setPaymentStatus] = useState("");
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
  const [collectionSaleId, setCollectionSaleId] = useState<string | null>(null);
  const collectionSale = s.sales.find((x) => x.id === collectionSaleId);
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
        (!paymentStatus || saleSettlement(s, x).status === paymentStatus) &&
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
              {owner && sale.customerId && saleSettlement(s, sale).due > 0 && (
                <Button onClick={() => setCollectionSaleId(sale.id)}>
                  Collect payment
                </Button>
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
                        label: "Due reduction",
                        render: (r) => money(r.dueReduction ?? 0),
                      },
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
            {owner && (
              <Select
                label="All payment statuses"
                value={paymentStatus}
                onChange={setPaymentStatus}
                options={["Paid", "Partially Paid", "Unpaid", "Overdue"].map(
                  (value) => ({ value, label: value }),
                )}
              />
            )}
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
                    {owner && (
                      <small>Due {money(saleSettlement(s, x).due)}</small>
                    )}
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
                    {owner &&
                      x.customerId &&
                      x.status !== "Cancelled" &&
                      saleSettlement(s, x).due > 0 && (
                        <Button
                          className="no-print"
                          aria-label={`Collect payment for ${x.id}`}
                          onClick={() => setCollectionSaleId(x.id)}
                        >
                          Collect payment
                        </Button>
                      )}
                  </div>
                ),
              },
            ]}
          />
        </Card>
      )}
      {owner && collectionSale?.customerId && (
        <CollectionDialog
          key={collectionSale.id}
          customerId={collectionSale.customerId}
          saleId={collectionSale.id}
          onClose={() => setCollectionSaleId(null)}
        />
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
          This clears the invoice due, refunds actual net collections and
          restores the exact devices to available stock. The original invoice
          and cancellation history remain available.
          <div className="form-grid" style={{ marginTop: 16 }}>
            <Field label="Refund method">
              <Select
                label="Refund method"
                value={cancelMethod}
                onChange={(value) => setCancelMethod(value as Method)}
                options={s.settings.paymentMethods.map((value) => ({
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
