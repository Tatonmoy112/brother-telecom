"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Download,
  FileText,
  Plus,
  Printer,
  ScanLine,
  ShoppingBag,
  Trash2,
  Undo2,
} from "lucide-react";
import toast from "react-hot-toast";
import { useDemo } from "@/store/provider";
import {
  dateLabel,
  deviceLabel,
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
  Combo,
  Confirm,
  Field,
  Modal,
  MoneyInput,
  PageHead,
  HorizontalScroll,
  Section,
  Select,
  SummaryLine,
  Table,
  Toolbar,
  TransactionLayout,
} from "@/components/ui";
import { csv, invoicePdf } from "@/lib/export";
import {
  CollectionDialog,
  CustomerEntry,
  type CustomerChoice,
} from "./customers";
import { invoicePayments, saleSettlement } from "@/domain/customers";
import { AccessDenied } from "@/components/shell";

export function NewSale({
  deviceId,
  exchangeId,
}: {
  deviceId?: string;
  exchangeId?: string;
}) {
  const { s, user, run } = useDemo();
  const router = useRouter();
  const key = useRef(uid("REQ"));
  const [busy, setBusy] = useState(false);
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
  const [modelId, setModelId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [scan, setScan] = useState("");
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
  const available = s.devices.filter(
    (d) =>
      d.status === "In Stock" &&
      !lines.some((l) => l.deviceId === d.id) &&
      (!modelId || modelFor(s, d.variantId)?.id === modelId) &&
      (!variantId || d.variantId === variantId),
  );
  const exchangeReturn = s.returns.find(
    (r) => r.id === exchangeId && r.kind === "Customer",
  );
  function add(id: string) {
    const d = s.devices.find((d) => d.id === id);
    if (!d || d.status !== "In Stock") {
      toast.error("This device is not available for sale.");
      return;
    }
    if (lines.some((l) => l.deviceId === id)) {
      toast.error("This device is already on the invoice.");
      return;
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
    setScan("");
  }
  function scanDevice() {
    const d = s.devices.find(
      (d) => d.imei1 === scan.trim() || (d.imei2 && d.imei2 === scan.trim()),
    );
    if (d) add(d.id);
    else toast.error("No registered device matches this IMEI.");
  }
  function complete(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (pendingCustomer) {
      toast.error("Select a matching customer or enter new customer details.");
      return;
    }
    setBusy(true);
    const id = run(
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
          exchangeReturnId: exchangeId,
        },
      },
      key.current,
    );
    if (id) {
      sessionStorage.setItem("print-invoice", id);
      router.push(`/sales/${id}/invoice`);
    } else setBusy(false);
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
        description="Choose the exact phones, confirm customer and payment details, then print the invoice."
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
      <form onSubmit={complete}>
        <TransactionLayout>
          <div className="stack">
            <Section
              title="Find a phone"
              subtitle="Scan either IMEI, or choose an available model and variant"
            >
              <div className="card-body">
                <div className="scan-entry">
                  <div className="search-input">
                    <ScanLine size={17} />
                    <input
                      aria-label="Checkout IMEI"
                      inputMode="numeric"
                      placeholder="Scan or enter an IMEI…"
                      value={scan}
                      onChange={(e) => setScan(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          scanDevice();
                        }
                      }}
                    />
                  </div>
                  <Button type="button" onClick={scanDevice} disabled={!scan}>
                    Add device
                  </Button>
                </div>
                <div className="form-grid" style={{ marginTop: 17 }}>
                  <Field label="Product model">
                    <Select
                      label="All available models"
                      value={modelId}
                      onChange={(v) => {
                        setModelId(v);
                        setVariantId("");
                      }}
                      options={s.models
                        .filter((m) =>
                          s.devices.some(
                            (d) =>
                              d.status === "In Stock" &&
                              modelFor(s, d.variantId)?.id === m.id,
                          ),
                        )
                        .map((m) => ({ value: m.id, label: m.name }))}
                    />
                  </Field>
                  <Field label="Variant">
                    <Select
                      label="All variants"
                      value={variantId}
                      onChange={setVariantId}
                      options={s.variants
                        .filter((v) => !modelId || v.modelId === modelId)
                        .map((v) => ({
                          value: v.id,
                          label: variantLabel(s, v.id),
                        }))}
                    />
                  </Field>
                  <Field label="Available physical device" className="span-2">
                    <Combo
                      label="Search available device / IMEI"
                      value=""
                      onChange={add}
                      options={available.map((d) => ({
                        value: d.id,
                        label: `${deviceLabel(s, d)} · ${d.imei1}`,
                      }))}
                    />
                  </Field>
                </div>
              </div>
            </Section>
            <Section
              title="Invoice items"
              subtitle={`${lines.length} individual devices selected`}
            >
              {lines.length ? (
                <div className="card-body">
                  {lines.map((l, i) => {
                    const d = s.devices.find((d) => d.id === l.deviceId)!;
                    return (
                      <div className="purchase-line" key={l.deviceId}>
                        <div className="line-header">
                          <div>
                            <h3>{modelFor(s, d.variantId)?.name}</h3>
                            <p style={{ fontSize: 10, marginTop: 4 }}>
                              {variantLabel(s, d.variantId)}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            aria-label="Remove invoice item"
                            onClick={() =>
                              setLines(
                                lines.filter((x) => x.deviceId !== l.deviceId),
                              )
                            }
                          >
                            <Trash2 size={14} />
                          </Button>
                        </div>
                        <div className="line-body">
                          <div className="summary-line">
                            <span className="mono">IMEI: {d.imei1}</span>
                            <Badge>{d.status}</Badge>
                          </div>
                          <div className="form-grid">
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
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="empty">
                  <ShoppingBag size={32} />
                  <h3>Your invoice is ready for its first phone</h3>
                  <p>Scan an IMEI or select an available device above.</p>
                </div>
              )}
            </Section>
            <Section
              title="Customer & sale details"
              subtitle="Customer information is optional for walk-in sales"
            >
              <div className="card-body form-grid">
                <CustomerEntry
                  value={customerChoice}
                  onChange={setCustomerChoice}
                  onPending={setPendingCustomer}
                />
                <Field label="Sale date">
                  <input
                    type="date"
                    max={today()}
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </Field>
                <Field label="Payment reference">
                  <input
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="Transaction ID (optional)"
                  />
                </Field>
              </div>
            </Section>
          </div>
          <Card className="summary-card">
            <div className="section-heading">
              <h2>Checkout summary</h2>
              <FileText size={17} color="#94a3b8" />
            </div>
            <div className="card-body">
              <div className="summary-line">
                <span>Quantity</span>
                <strong>{lines.length} devices</strong>
              </div>
              <SummaryLine label="Subtotal" value={subtotal} />
              <SummaryLine label="Discounts" value={discount} />
              <SummaryLine label="Customer payable" value={total} total />
              {user?.role === "Owner" && (
                <Field label="Payment terms">
                  <Select
                    label="Payment terms"
                    value={paymentMode}
                    onChange={(v) => {
                      setPaymentMode(v as typeof paymentMode);
                      if (v === "Full payment") setReceived(null);
                      setTendered(null);
                    }}
                    options={[
                      { value: "Full payment", label: "Full payment" },
                      { value: "Credit sale", label: "Credit sale" },
                    ]}
                  />
                </Field>
              )}
              {paymentMode === "Credit sale" && (
                <Field
                  label="Repayment date *"
                  hint="Required whenever an invoice balance remains."
                >
                  <input
                    aria-label="Repayment date"
                    type="date"
                    min={date}
                    required={(received ?? total) < total}
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </Field>
              )}
              <Field label="Payment method">
                <Select
                  value={method}
                  onChange={(v) => setMethod(v as Method)}
                  label="Payment method"
                  options={s.settings.paymentMethods.map((value) => ({
                    value,
                    label: value,
                  }))}
                />
              </Field>
              <Field
                label="Received amount"
                hint={
                  paymentMode === "Credit sale"
                    ? "Enter the amount collected now; the remainder stays due."
                    : "Must equal the full invoice total."
                }
              >
                <MoneyInput
                  aria-label="Received amount"
                  value={received ?? total}
                  onChange={setReceived}
                />
              </Field>
              {method === "Cash" && (
                <>
                  <Field label="Cash tendered">
                    <MoneyInput
                      value={tendered ?? received ?? total}
                      onChange={setTendered}
                    />
                  </Field>
                  <SummaryLine
                    label="Change to customer"
                    value={Math.max(
                      0,
                      (tendered ?? received ?? total) - (received ?? total),
                    )}
                  />
                </>
              )}
              <SummaryLine
                label="Outstanding balance"
                value={Math.max(0, total - (received ?? total))}
                total
              />
              {paymentMode === "Full payment" &&
                (received ?? total) !== total && (
                  <div className="notice warning" style={{ marginTop: 15 }}>
                    Full payment is required. The Owner can select Credit sale
                    to leave an outstanding balance.
                  </div>
                )}
              <Button disabled={busy || !lines.length}>
                <Printer size={15} />
                {busy ? "Completing…" : "Save & Print"}
              </Button>
              <p style={{ fontSize: 10, marginTop: 12, textAlign: "center" }}>
                Each IMEI is checked again before checkout.
              </p>
            </div>
          </Card>
        </TransactionLayout>
      </form>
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
            <input
              type="date"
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

export function Invoice({ sale }: { sale: Sale }) {
  const { s } = useDemo();
  const settlement = saleSettlement(s, sale);
  return (
    <article className="invoice">
      <div className="invoice-header">
        <div>
          {sale.invoice.logo && (
            <Image
              width={130}
              height={65}
              unoptimized
              className="invoice-logo"
              src={sale.invoice.logo}
              alt={`${sale.invoice.name} logo`}
            />
          )}
          <h1>{sale.invoice.name}</h1>
          <p>{sale.invoice.address}</p>
          <p>{sale.invoice.phone}</p>
        </div>
        <div style={{ textAlign: "right" }}>
          <h2 style={{ letterSpacing: 2, fontWeight: 500 }}>INVOICE</h2>
          <p style={{ fontSize: 13, color: "#486ab8", marginTop: 10 }}>
            {sale.id}
          </p>
          <p>{dateLabel(sale.date)}</p>
          <div style={{ marginTop: 8 }}>
            <Badge>{sale.status}</Badge>
          </div>
        </div>
      </div>
      <div className="invoice-info">
        <div>
          <p>BILL TO</p>
          <h3 style={{ marginTop: 7 }}>
            {sale.customer || "Walk-in customer"}
          </h3>
          {sale.phone && <p>{sale.phone}</p>}
          {sale.customerAddress && <p>{sale.customerAddress}</p>}
          {sale.customerEmail && <p>{sale.customerEmail}</p>}
        </div>
        <div style={{ textAlign: "right" }}>
          <p>Payment: {sale.method}</p>
          {sale.reference && <p>Reference: {sale.reference}</p>}
          <p>
            {sale.lines.length} device{sale.lines.length !== 1 ? "s" : ""}
          </p>
        </div>
      </div>
      <HorizontalScroll
        className="table-scroll invoice-table"
        label="Invoice items"
      >
        <table>
          <thead>
            <tr>
              <th>Product / specifications</th>
              <th>Qty</th>
              <th className="text-right">Price</th>
              <th className="text-right">Discount</th>
              <th className="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {sale.lines.map((l) => (
              <tr key={l.deviceId}>
                <td>
                  <strong>{l.description}</strong>
                  <small className="mono">IMEI: {l.imei1}</small>
                  {l.warranty && <small>Warranty: {l.warranty}</small>}
                </td>
                <td>1</td>
                <td className="text-right">{money(l.price)}</td>
                <td className="text-right">{money(l.discount)}</td>
                <td className="text-right">{money(l.price - l.discount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </HorizontalScroll>
      <div className="invoice-total">
        <SummaryLine
          label="Subtotal"
          value={sale.lines.reduce((a, l) => a + l.price, 0)}
        />
        <SummaryLine
          label="Discount"
          value={sale.lines.reduce((a, l) => a + l.discount, 0)}
        />
        <SummaryLine label="Grand total" value={sale.total} total />
        <SummaryLine label="Original payment" value={sale.received} />
        {sale.method === "Cash" && (
          <>
            <SummaryLine label="Cash tendered" value={sale.tendered} />
            <SummaryLine
              label="Original change"
              value={sale.tendered - sale.received}
            />
          </>
        )}
        <SummaryLine label="Later collections" value={settlement.later} />
        <SummaryLine label="Return value" value={settlement.returnValue} />
        <SummaryLine
          label="Return due reduction"
          value={settlement.dueReduction}
        />
        <SummaryLine label="Cash refunded" value={settlement.refunds} />
        {sale.cancellation && (
          <SummaryLine
            label="Cancellation due cleared"
            value={sale.cancellation.dueCleared}
          />
        )}
        <SummaryLine label="Current outstanding" value={settlement.due} total />
        <p>
          Payment status: <strong>{settlement.status}</strong>
        </p>
        {sale.dueDate && <p>Repayment date: {dateLabel(sale.dueDate)}</p>}
        <p>Settlement as of {dateLabel(settlement.asOf)}</p>
      </div>
      <div className="invoice-terms">
        {(settlement.later > 0 ||
          settlement.returnValue > 0 ||
          settlement.cancelled) && (
          <>
            <h3>Payment history</h3>
            <Table
              rows={invoicePayments(s, sale)}
              rowKey={(p) => p.id}
              columns={[
                { label: "Date", render: (p) => dateLabel(p.date) },
                { label: "Type", render: (p) => p.type },
                {
                  label: "Method / reference",
                  render: (p) => (
                    <>
                      {p.method}
                      <small>{p.reference}</small>
                    </>
                  ),
                },
                { label: "Amount", render: (p) => money(p.amount) },
              ]}
            />
          </>
        )}
        <p>{sale.invoice.warranty}</p>
        <p>{sale.invoice.terms}</p>
        <h3 style={{ color: "#486ab8", marginTop: 22, fontSize: 12 }}>
          Thank you for choosing {sale.invoice.name}.
        </h3>
      </div>
    </article>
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
  const [returnOpen, setReturnOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [collectionSaleId, setCollectionSaleId] = useState<string | null>(null);
  const collectionSale = s.sales.find((x) => x.id === collectionSaleId);
  const sale = s.sales.find((x) => x.id === id);
  const owner = user?.role === "Owner";
  useEffect(() => {
    if (invoiceOnly && id && sessionStorage.getItem("print-invoice") === id) {
      sessionStorage.removeItem("print-invoice");
      const timer = setTimeout(() => window.print(), 700);
      return () => clearTimeout(timer);
    }
  }, [invoiceOnly, id]);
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
                onClick={() =>
                  invoicePdf(
                    sale,
                    saleSettlement(s, sale),
                    invoicePayments(s, sale),
                  ).catch(() =>
                    toast.error(
                      "PDF could not be generated. Please try again.",
                    ),
                  )
                }
              >
                <Download size={14} />
                Download PDF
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
                    onClick={() => setCancelOpen(true)}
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
          <Card>
            <Invoice sale={sale} />
          </Card>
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
            <input
              aria-label="Sales from date"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <input
              aria-label="Sales to date"
              type="date"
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
              saleId: sale.id,
              reason,
              date: today(),
            }) || false
          }
        >
          This clears the invoice due, refunds actual net collections and
          restores the exact devices to available stock. The original invoice
          and cancellation history remain available.
        </Confirm>
      )}
    </>
  );
}
