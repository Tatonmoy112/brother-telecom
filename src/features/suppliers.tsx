"use client";
import {
  PaymentDetailsFields,
  usePaymentDetails,
} from "@/components/payment-details-fields";
import { paymentDescription } from "@/domain/payment-details";
import { DatePicker } from "@/components/date-picker";
import {
  SectionNavigation,
  useSectionVisibility,
} from "@/components/section-visibility";
import { sectionGroups } from "@/lib/ui-preferences";
import { useState } from "react";
import Link from "next/link";
import {
  Banknote,
  Download,
  Pencil,
  Printer,
  Users,
  Wallet,
} from "lucide-react";
import toast from "react-hot-toast";
import { useDemo } from "@/store/provider";
import {
  dateLabel,
  deviceLabel,
  money,
  paidPurchase,
  purchaseDue,
  supplierBalance,
  today,
  uid,
} from "@/domain/engine";
import type { Method, Supplier } from "@/domain/types";
import {
  AddButton,
  Badge,
  Button,
  Card,
  Field,
  FormDialog,
  Modal,
  MoneyInput,
  PageHead,
  Section,
  Select,
  Stat,
  Table,
  Tabs,
  Toolbar,
  type FormSpec,
} from "@/components/ui";
import { csv } from "@/lib/export";

export function SupplierDialog({
  record,
  onClose,
  onSaved,
}: {
  record?: Supplier;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const { s, run } = useDemo();
  const fields: FormSpec[] = [
    { name: "name", label: "Supplier / business name", required: true },
    { name: "contact", label: "Contact person" },
    { name: "phone", label: "Mobile number" },
    { name: "address", label: "Address" },
    {
      name: "opening",
      label: "Opening balance",
      type: "money",
      disabled: !!record,
      hint: record
        ? "Posted opening balances are preserved."
        : "Owner-authorized starting payable.",
    },
    {
      name: "openingDate",
      label: "Opening balance date",
      type: "date",
      required: true,
      disabled: !!record,
    },
    { name: "active", label: "Active supplier", type: "checkbox" },
    {
      name: "allowDuplicate",
      label: "Allow similar supplier",
      type: "checkbox",
      hint: "Check only when this is a distinct business with a similar name or phone.",
    },
    { name: "notes", label: "Notes", type: "textarea" },
  ];
  return (
    <FormDialog
      title={record ? "Edit supplier" : "New supplier"}
      fields={fields}
      initial={
        record
          ? { ...record }
          : { active: true, opening: 0, openingDate: today() }
      }
      onClose={onClose}
      onSubmit={(v) => {
        const duplicate = s.suppliers.find(
          (x) =>
            x.id !== record?.id &&
            (x.name.trim().toLowerCase() === v.name?.trim().toLowerCase() ||
              (v.phone && x.phone === v.phone)),
        );
        if (duplicate && v.allowDuplicate !== "true") {
          toast.error(
            `Similar supplier found: ${duplicate.name}. Confirm this is a distinct supplier.`,
          );
          return false;
        }
        const id = record?.id ?? uid("SUP");
        const ref = run({
          type: "supplier",
          record: {
            id,
            name: v.name ?? "",
            contact: v.contact ?? "",
            phone: v.phone ?? "",
            address: v.address ?? "",
            notes: v.notes ?? "",
            active: v.active === "true",
            opening: Number(v.opening) || 0,
            openingDate: v.openingDate || today(),
          },
        });
        if (!ref) return false;
        onSaved?.(id);
      }}
    />
  );
}
export function PaymentForm({
  supplierId: initialId = "",
  onSaved,
}: {
  supplierId?: string;
  onSaved?: (id: string) => void;
}) {
  const { s, run } = useDemo();
  const [supplierId, setSupplierId] = useState(initialId);
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<Method>(s.settings.paymentMethods[0]);
  const details = usePaymentDetails();
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [allocation, setAllocation] = useState("");
  const [busy, setBusy] = useState(false);
  const balance = supplierBalance(s, supplierId);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        const id = run({
          type: "pay",
          supplierId,
          date,
          amount,
          method,
          reference,
          paymentDetails: details.forMethod(method),
          notes,
          purchaseId: allocation || undefined,
        });
        if (id) {
          setAmount(0);
          onSaved?.(id);
        }
        setBusy(false);
      }}
    >
      <div className="form-grid">
        <Field label="Supplier *" className="span-2">
          <Select
            label="Select supplier"
            value={supplierId}
            onChange={(v) => {
              setSupplierId(v);
              setAllocation("");
            }}
            options={s.suppliers.map((x) => ({ value: x.id, label: x.name }))}
          />
        </Field>
        <Field label="Payment date *">
          <DatePicker
            required
            max={today()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field label="Payment amount *">
          <MoneyInput required value={amount} onChange={setAmount} />
        </Field>
        <Field label="Payment method">
          <Select
            label="Select payment method"
            value={method}
            onChange={(v) => setMethod(v as Method)}
            options={s.settings.paymentMethods.map((x) => ({
              value: x,
              label: x,
            }))}
          />
        </Field>
        <PaymentDetailsFields
          method={method}
          amount={amount}
          reference={reference}
          onReference={setReference}
          details={details}
          recipient="supplier receiving"
        />
        <Field label="Payment allocation" className="span-2">
          <Select
            label="Oldest unpaid first (default)"
            value={allocation}
            onChange={setAllocation}
            options={s.purchases
              .filter(
                (p) => p.supplierId === supplierId && purchaseDue(s, p.id) > 0,
              )
              .map((p) => ({
                value: p.id,
                label: `${p.id} · Due ${money(purchaseDue(s, p.id))}`,
              }))}
          />
        </Field>
        <Field label="Notes" className="span-2">
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      <div className="notice" style={{ marginTop: 20, display: "block" }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span>Outstanding before payment</span>
          <strong>{money(Math.max(0, balance))}</strong>
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginTop: 8,
          }}
        >
          <span>Outstanding after payment</span>
          <strong>{money(Math.max(0, balance - amount))}</strong>
        </div>
        {balance - amount < 0 && (
          <p>
            Advance balance after payment: {money(amount - balance)}.{" "}
            {s.settings.allowAdvances
              ? "Advances enabled."
              : "Overpayment is blocked."}
          </p>
        )}
      </div>
      <div className="form-footer">
        <Button disabled={!supplierId || !amount || busy}>
          <Banknote size={15} />
          Record payment
        </Button>
      </div>
    </form>
  );
}
export function PaymentReceipt({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const { s } = useDemo();
  const p = s.payments.find((p) => p.id === id);
  if (!p) return null;
  return (
    <Modal title="Supplier payment receipt" onClose={onClose}>
      <div id="payment-receipt">
        <h2>{s.settings.name}</h2>
        <p style={{ marginTop: 6 }}>Payment receipt · {p.id}</p>
        <dl className="detail-grid" style={{ margin: "24px 0" }}>
          <div>
            <dt>Supplier</dt>
            <dd>{s.suppliers.find((x) => x.id === p.supplierId)?.name}</dd>
          </div>
          <div>
            <dt>Date</dt>
            <dd>{dateLabel(p.date)}</dd>
          </div>
          <div>
            <dt>Amount paid</dt>
            <dd>{money(p.amount)}</dd>
          </div>
          <div>
            <dt>Method</dt>
            <dd>
              {p.method}
              <small>{paymentDescription(p.paymentDetails)}</small>
            </dd>
          </div>
          <div>
            <dt>Reference</dt>
            <dd>{p.reference || "—"}</dd>
          </div>
        </dl>
        {p.allocations.map((a) => (
          <div className="summary-line" key={a.purchaseId}>
            <span>{a.purchaseId}</span>
            <strong>{money(a.amount)}</strong>
          </div>
        ))}
        {p.openingAllocation > 0 && (
          <p>Opening balance allocation: {money(p.openingAllocation)}</p>
        )}
        {p.advance > 0 && (
          <p>Unallocated supplier advance: {money(p.advance)}</p>
        )}
        <p>{p.notes}</p>
      </div>
      <div className="form-footer">
        <Button
          variant="secondary"
          onClick={() =>
            csv(
              p.id,
              [
                "Receipt",
                "Date",
                "Supplier",
                "Amount BDT",
                "Method",
                "Reference",
                "Account details",
              ],
              [
                [
                  p.id,
                  p.date,
                  s.suppliers.find((x) => x.id === p.supplierId)?.name ?? "",
                  p.amount / 100,
                  p.method,
                  p.reference,
                  paymentDescription(p.paymentDetails),
                ],
              ],
            )
          }
        >
          <Download size={15} />
          Download receipt
        </Button>
        <Button
          onClick={() =>
            printReceipt(
              p.id,
              s.settings.name,
              p.date,
              s.suppliers.find((x) => x.id === p.supplierId)?.name ?? "",
              p.amount,
              p.method,
              p.reference,
              paymentDescription(p.paymentDetails),
            )
          }
        >
          <Printer size={15} />
          Print receipt
        </Button>
      </div>
    </Modal>
  );
}
function printReceipt(
  id: string,
  name: string,
  date: string,
  supplier: string,
  value: number,
  method: string,
  reference: string,
  details: string,
) {
  const frame = document.createElement("iframe");
  frame.style.display = "none";
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (doc) {
    const body = doc.createElement("body");
    body.style.fontFamily = "Arial";
    for (const text of [
      name,
      "SUPPLIER PAYMENT RECEIPT",
      id,
      dateLabel(date),
      `Paid to: ${supplier}`,
      `Amount: ${money(value)}`,
      `Method: ${method}`,
      `Reference: ${reference || "—"}`,
      details,
    ]) {
      const p = doc.createElement("p");
      p.textContent = text;
      body.appendChild(p);
    }
    doc.documentElement.appendChild(body);
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  }
  setTimeout(() => frame.remove(), 1000);
}

export default function Suppliers({ id }: { id?: string }) {
  const { s } = useDemo();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [edit, setEdit] = useState<Supplier | "new" | null>(null);
  const [tab, setTab] = useState("Overview");
  const sections = useSectionVisibility(
    "supplier-profile",
    sectionGroups.suppliers,
    tab,
  );
  const [payOpen, setPayOpen] = useState(false);
  const [receipt, setReceipt] = useState("");
  const supplier = s.suppliers.find((x) => x.id === id);
  const rows = s.suppliers.filter(
    (x) =>
      `${x.name} ${x.phone} ${x.contact}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (!status || String(x.active) === status),
  );
  const balances = s.suppliers.reduce(
    (a, x) => a + Math.max(0, supplierBalance(s, x.id)),
    0,
  );
  const paymentsPage = id === "payments";
  const exportDirectory = () =>
    csv(
      "suppliers",
      ["Supplier", "Mobile", "Contact", "Outstanding BDT", "Status"],
      rows.map((x) => [
        x.name,
        x.phone,
        x.contact,
        Math.max(0, supplierBalance(s, x.id)) / 100,
        x.active ? "Active" : "Inactive",
      ]),
    );
  if (id && !supplier && !paymentsPage)
    return <PageHead title="Supplier not found" />;
  const ledgerRows = supplier
    ? s.ledger
        .filter((l) => l.supplierId === supplier.id)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((l, i, all) => ({
          ...l,
          balance: all
            .slice(0, i + 1)
            .reduce((a, x) => a + x.credit - x.debit, 0),
        }))
    : [];
  const purchaseRows = s.purchases.filter((p) => p.supplierId === id);
  const paymentRows = s.payments
    .filter(
      (p) =>
        p.kind === "Supplier payment" && (!supplier || p.supplierId === id),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <>
      <PageHead
        title={
          paymentsPage ? "Supplier payments" : (supplier?.name ?? "Suppliers")
        }
        description={
          paymentsPage
            ? "Keep every payment linked, allocated and accounted for."
            : supplier
              ? `${supplier.contact} · ${supplier.phone} · ${supplier.address}`
              : "Your supply partners, purchase history and balances in one place."
        }
        action={
          supplier ? (
            <>
              <Button variant="secondary" onClick={() => setEdit(supplier)}>
                <Pencil size={14} />
                Edit supplier
              </Button>
              <Button onClick={() => setPayOpen(true)}>
                <Wallet size={15} />
                Make payment
              </Button>
            </>
          ) : !paymentsPage ? (
            <>
              <Link className="btn btn-secondary" href="/suppliers/payments">
                Payment history
              </Link>
              <AddButton onClick={() => setEdit("new")}>New supplier</AddButton>
            </>
          ) : (
            <Link href="/suppliers" className="btn btn-secondary">
              Supplier directory
            </Link>
          )
        }
      />
      {paymentsPage ? (
        <div className="grid-2">
          <Section
            title="Record supplier payment"
            subtitle="Partial and full payments, with clear allocation"
          >
            <div className="card-body">
              <PaymentForm onSaved={setReceipt} />
            </div>
          </Section>
          <Section
            title="Payment history"
            subtitle="Open a receipt for allocation details"
          >
            <Table
              rows={paymentRows}
              rowKey={(p) => p.id}
              columns={[
                {
                  label: "Receipt / supplier",
                  render: (p) => (
                    <>
                      <button className="link" onClick={() => setReceipt(p.id)}>
                        {p.id}
                      </button>
                      <small>
                        {s.suppliers.find((x) => x.id === p.supplierId)?.name}
                      </small>
                    </>
                  ),
                },
                { label: "Date", render: (p) => dateLabel(p.date) },
                { label: "Amount", render: (p) => money(p.amount) },
                {
                  label: "Method",
                  render: (p) => (
                    <>
                      {p.method}
                      <small>{paymentDescription(p.paymentDetails)}</small>
                    </>
                  ),
                },
              ]}
            />
          </Section>
        </div>
      ) : supplier ? (
        <>
          <div className="stats-grid">
            <Stat
              label="Current outstanding"
              value={money(Math.max(0, supplierBalance(s, supplier.id)))}
              icon={<Wallet size={17} />}
              detail={
                supplierBalance(s, supplier.id) < 0
                  ? `Advance balance: ${money(-supplierBalance(s, supplier.id))}`
                  : "Current supplier payable"
              }
              color="amber"
            />
            <Stat
              label="Total purchases"
              value={money(purchaseRows.reduce((a, p) => a + p.total, 0))}
              icon={<Banknote size={17} />}
              detail={`${purchaseRows.length} purchase records`}
            />
            <Stat
              label="Available devices"
              value={
                s.devices.filter(
                  (d) => d.supplierId === id && d.status === "In Stock",
                ).length
              }
              icon={<Users size={17} />}
              detail="Currently saleable devices"
              color="green"
            />
          </div>
          <SectionNavigation sections={sections}>
            <Tabs
              items={sections.visibleItems}
              idPrefix={sections.idPrefix}
              value={tab}
              onChange={setTab}
            />
          </SectionNavigation>
          <div {...sections.panelProps}>
            {tab === "Overview" && (
              <div className="grid-2">
                <Section title="Supplier information">
                  <div className="card-body">
                    <dl className="detail-grid">
                      <div>
                        <dt>Contact person</dt>
                        <dd>{supplier.contact || "—"}</dd>
                      </div>
                      <div>
                        <dt>Mobile</dt>
                        <dd>{supplier.phone || "—"}</dd>
                      </div>
                      <div>
                        <dt>Status</dt>
                        <dd>
                          <Badge>
                            {supplier.active ? "Active" : "Inactive"}
                          </Badge>
                        </dd>
                      </div>
                      <div>
                        <dt>Opening balance</dt>
                        <dd>{money(supplier.opening)}</dd>
                      </div>
                      <div>
                        <dt>Opening date</dt>
                        <dd>{dateLabel(supplier.openingDate)}</dd>
                      </div>
                      <div>
                        <dt>Notes</dt>
                        <dd>{supplier.notes || "—"}</dd>
                      </div>
                    </dl>
                  </div>
                </Section>
                <Section title="Recent activity">
                  {s.ledger
                    .filter((x) => x.supplierId === id)
                    .slice(-5)
                    .reverse()
                    .map((l) => (
                      <div className="list-row" key={l.id}>
                        <div>
                          <strong>{l.type}</strong>
                          <small>
                            {dateLabel(l.date)} · {l.reference}
                          </small>
                        </div>
                        <strong>{money(l.credit || l.debit)}</strong>
                      </div>
                    ))}
                </Section>
              </div>
            )}
            {tab === "Purchases" && (
              <Card>
                <Table
                  rows={purchaseRows}
                  rowKey={(p) => p.id}
                  columns={[
                    {
                      label: "Purchase reference",
                      render: (p) => (
                        <Link
                          className="link"
                          href={`/inventory/purchases/${p.id}`}
                        >
                          {p.id}
                        </Link>
                      ),
                    },
                    { label: "Date", render: (p) => dateLabel(p.date) },
                    {
                      label: "Models / quantity",
                      render: (p) => (
                        <>
                          {p.lines.reduce((a, l) => a + l.quantity, 0)} devices
                          <small>
                            {p.lines
                              .map(
                                (l) =>
                                  s.models.find(
                                    (m) =>
                                      m.id ===
                                      s.variants.find(
                                        (v) => v.id === l.variantId,
                                      )?.modelId,
                                  )?.name,
                              )
                              .join(", ")}
                          </small>
                        </>
                      ),
                    },
                    { label: "Cost", render: (p) => money(p.total) },
                    {
                      label: "Paid",
                      render: (p) => money(paidPurchase(s, p.id)),
                    },
                    {
                      label: "Due",
                      render: (p) => money(purchaseDue(s, p.id)),
                    },
                  ]}
                />
              </Card>
            )}
            {tab === "Ledger" && (
              <Card>
                <Toolbar
                  search={search}
                  onSearch={setSearch}
                  placeholder="Search ledger..."
                  onPrint={() => window.print()}
                  onExport={() =>
                    csv(
                      `${supplier.name}-ledger`,
                      [
                        "Date",
                        "Event",
                        "Reference",
                        "Payment / credit BDT",
                        "Purchase BDT",
                        "Outstanding BDT",
                      ],
                      ledgerRows
                        .filter((l) =>
                          `${l.type} ${l.reference}`
                            .toLowerCase()
                            .includes(search.toLowerCase()),
                        )
                        .map((l) => [
                          l.date,
                          l.type,
                          l.reference,
                          l.debit / 100,
                          l.credit / 100,
                          l.balance / 100,
                        ]),
                    )
                  }
                />
                <Table
                  rows={ledgerRows.filter((l) =>
                    `${l.type} ${l.reference}`
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )}
                  rowKey={(l) => l.id}
                  columns={[
                    { label: "Date", render: (l) => dateLabel(l.date) },
                    {
                      label: "Event",
                      render: (l) => (
                        <>
                          <strong>{l.type}</strong>
                          <small>{l.reference}</small>
                        </>
                      ),
                    },
                    {
                      label: "Purchase / payable",
                      render: (l) => (l.credit ? money(l.credit) : "—"),
                    },
                    {
                      label: "Payment / credit",
                      render: (l) => (l.debit ? money(l.debit) : "—"),
                    },
                    {
                      label: "Outstanding balance",
                      render: (l) => <strong>{money(l.balance)}</strong>,
                    },
                  ]}
                />
              </Card>
            )}
            {tab === "Payments" && (
              <Card>
                <Table
                  rows={paymentRows}
                  rowKey={(p) => p.id}
                  columns={[
                    {
                      label: "Receipt",
                      render: (p) => (
                        <button
                          className="link"
                          onClick={() => setReceipt(p.id)}
                        >
                          {p.id}
                        </button>
                      ),
                    },
                    { label: "Date", render: (p) => dateLabel(p.date) },
                    { label: "Amount", render: (p) => money(p.amount) },
                    {
                      label: "Method",
                      render: (p) => (
                        <>
                          {p.method}
                          <small>{paymentDescription(p.paymentDetails)}</small>
                        </>
                      ),
                    },
                    {
                      label: "Allocation",
                      render: (p) =>
                        p.allocations.map((a) => a.purchaseId).join(", ") ||
                        "Opening / Advance",
                    },
                  ]}
                />
              </Card>
            )}
            {tab === "Devices" && (
              <Card>
                <Table
                  rows={s.devices.filter((d) => d.supplierId === id)}
                  rowKey={(d) => d.id}
                  columns={[
                    {
                      label: "Product / variant",
                      render: (d) => <strong>{deviceLabel(s, d)}</strong>,
                    },
                    {
                      label: "IMEI",
                      render: (d) => (
                        <Link
                          href={`/inventory/devices/${d.id}`}
                          className="link mono"
                        >
                          {d.imei1}
                        </Link>
                      ),
                    },
                    { label: "Received", render: (d) => dateLabel(d.acquired) },
                    {
                      label: "Status",
                      render: (d) => <Badge>{d.status}</Badge>,
                    },
                  ]}
                />
              </Card>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="stats-grid">
            <Stat
              label="Supply partners"
              value={s.suppliers.length}
              icon={<Users size={17} />}
              detail={`${s.suppliers.filter((x) => x.active).length} active suppliers`}
            />
            <Stat
              label="Total outstanding"
              value={money(balances)}
              icon={<Wallet size={17} />}
              detail="Current payable across suppliers"
              color="amber"
            />
            <Stat
              label="Payments recorded"
              value={money(
                s.payments
                  .filter((p) => p.kind === "Supplier payment")
                  .reduce((a, p) => a + p.amount, 0),
              )}
              icon={<Banknote size={17} />}
              detail="All-time supplier payments"
              color="green"
            />
          </div>
          <Card>
            <Toolbar
              search={search}
              onSearch={setSearch}
              placeholder="Search supplier, mobile or contact..."
              onExport={exportDirectory}
            >
              <Select
                label="All statuses"
                value={status}
                onChange={setStatus}
                options={[
                  { value: "true", label: "Active" },
                  { value: "false", label: "Inactive" },
                ]}
              />
            </Toolbar>
            <Table
              rows={rows}
              rowKey={(x) => x.id}
              columns={[
                {
                  label: "Supplier",
                  sort: (x) => x.name,
                  render: (x) => (
                    <>
                      <Link href={`/suppliers/${x.id}`} className="link">
                        {x.name}
                      </Link>
                      <small>{x.address}</small>
                    </>
                  ),
                },
                {
                  label: "Contact",
                  render: (x) => (
                    <>
                      {x.contact}
                      <small>{x.phone}</small>
                    </>
                  ),
                },
                {
                  label: "Outstanding",
                  sort: (x) => supplierBalance(s, x.id),
                  render: (x) => (
                    <strong>
                      {money(Math.max(0, supplierBalance(s, x.id)))}
                    </strong>
                  ),
                },
                {
                  label: "Last purchase",
                  render: (x) => {
                    const date = s.purchases
                      .filter((p) => p.supplierId === x.id)
                      .map((p) => p.date)
                      .sort()
                      .at(-1);
                    return date ? dateLabel(date) : "—";
                  },
                },
                {
                  label: "Status",
                  render: (x) => (
                    <Badge>{x.active ? "Active" : "Inactive"}</Badge>
                  ),
                },
                {
                  label: "Actions",
                  render: (x) => (
                    <div className="row-actions">
                      <Button
                        variant="ghost"
                        aria-label={`Edit ${x.name}`}
                        onClick={() => setEdit(x)}
                      >
                        <Pencil size={14} />
                      </Button>
                      <Link
                        className="btn btn-secondary"
                        href={`/suppliers/${x.id}`}
                      >
                        View
                      </Link>
                    </div>
                  ),
                },
              ]}
            />
          </Card>
        </>
      )}
      {edit && (
        <SupplierDialog
          record={edit === "new" ? undefined : edit}
          onClose={() => setEdit(null)}
        />
      )}
      {payOpen && supplier && (
        <Modal title={`Pay ${supplier.name}`} onClose={() => setPayOpen(false)}>
          <PaymentForm
            supplierId={supplier.id}
            onSaved={(id) => {
              setPayOpen(false);
              setReceipt(id);
            }}
          />
        </Modal>
      )}
      {receipt && (
        <PaymentReceipt id={receipt} onClose={() => setReceipt("")} />
      )}
    </>
  );
}
