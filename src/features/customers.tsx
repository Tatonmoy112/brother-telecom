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
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Printer, Users, Wallet } from "lucide-react";
import { useDemo } from "@/store/provider";
import { dateLabel, money, permittedSale, today, uid } from "@/domain/engine";
import {
  customerBalance,
  normalizeMobile,
  saleSettlement,
} from "@/domain/customers";
import type { Customer, Method } from "@/domain/types";
import { AccessDenied } from "@/components/shell";
import {
  Badge,
  Button,
  Card,
  Combo,
  Field,
  FormDialog,
  Modal,
  MoneyInput,
  PageHead,
  Section,
  Select,
  Stat,
  SummaryLine,
  Table,
  Tabs,
  Toolbar,
} from "@/components/ui";
import { csv } from "@/lib/export";

type Contact = Omit<Customer, "id" | "active">;
export type CustomerChoice =
  | { kind: "walkin" }
  | { kind: "existing"; id: string }
  | { kind: "new"; details: Contact };
const emptyContact: Contact = {
  name: "",
  phone: "",
  email: "",
  address: "",
  notes: "",
};

export function CustomerDialog({
  customer,
  onClose,
  onSaved,
}: {
  customer?: Customer;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const { user, run } = useDemo();
  return (
    <FormDialog
      title={customer ? "Edit customer" : "New customer"}
      onClose={onClose}
      initial={customer ? { ...customer } : { ...emptyContact, active: true }}
      fields={[
        { name: "name", label: "Customer name", required: true },
        { name: "phone", label: "Customer mobile", type: "text" },
        { name: "email", label: "Email", type: "text" },
        { name: "address", label: "Address" },
        { name: "notes", label: "Notes", type: "textarea" },
        ...(user?.role === "Owner"
          ? [
              {
                name: "active",
                label: "Active customer",
                type: "checkbox" as const,
              },
            ]
          : []),
      ]}
      onSubmit={(v) => {
        const id = run({
          type: "customer",
          record: {
            id: customer?.id ?? uid("CUS"),
            name: v.name,
            phone: v.phone,
            email: v.email,
            address: v.address,
            notes: v.notes,
            active:
              user?.role === "Owner"
                ? v.active === "true"
                : (customer?.active ?? true),
          },
        });
        if (id) onSaved?.(id);
        return !!id;
      }}
    />
  );
}

/** A typed contact is only a draft until the sale transaction commits. */
export function CustomerEntry({
  value,
  onChange,
  onPending,
}: {
  value: CustomerChoice;
  onChange: (value: CustomerChoice) => void;
  onPending: (pending: boolean) => void;
}) {
  const { s } = useDemo();
  const [query, setQuery] = useState("");
  const [cached, setCached] = useState<Contact>(emptyContact);
  const [manual, setManual] = useState({ name: false, phone: false });
  const [dialog, setDialog] = useState<"new" | "edit" | null>(null);
  const options = (s.customers ?? []).filter((c) => c.active);
  const selected =
    value.kind === "existing"
      ? s.customers?.find((c) => c.id === value.id)
      : undefined;
  const label = (c: Customer) => `${c.name}${c.phone ? ` · ${c.phone}` : ""}`;
  const matches = (text: string) =>
    options.filter(
      (c) =>
        label(c)
          .toLowerCase()
          .replace(/\s+/g, " ")
          .includes(text.trim().toLowerCase().replace(/\s+/g, " ")) ||
        (!!normalizeMobile(text) && c.phone.includes(normalizeMobile(text))),
    );
  const details =
    selected ?? (value.kind === "new" ? value.details : emptyContact);
  const duplicate =
    value.kind === "new" && value.details.phone.trim()
      ? (s.customers ?? []).find(
          (c) =>
            c.phone &&
            normalizeMobile(c.phone) === normalizeMobile(value.details.phone),
        )
      : undefined;
  function draft(next: Contact) {
    setCached(next);
    onChange(
      Object.values(next).some((v) => v.trim())
        ? { kind: "new", details: next }
        : { kind: "walkin" },
    );
    onPending(false);
  }
  function prefill(text: string) {
    const numeric = /^[+\d\s().-]+$/.test(text);
    return {
      ...cached,
      ...(!numeric && !manual.name ? { name: text } : {}),
      ...(numeric && !manual.phone ? { phone: text } : {}),
    };
  }
  function type(text: string) {
    setQuery(text);
    if (text.trim() && !matches(text).length) draft(prefill(text));
    else {
      onChange(
        Object.values(cached).some((v) => v.trim())
          ? { kind: "new", details: cached }
          : { kind: "walkin" },
      );
      onPending(!!text.trim());
    }
  }
  function choose(id: string) {
    const c = options.find((c) => c.id === id);
    if (c) {
      setQuery(label(c));
      onChange({ kind: "existing", id });
      onPending(false);
    }
  }
  function clear() {
    setQuery("");
    setCached(emptyContact);
    setManual({ name: false, phone: false });
    onChange({ kind: "walkin" });
    onPending(false);
  }
  return (
    <div className="stack checkout-customer">
      <Field
        label="Find an existing customer"
        hint="Search by name or mobile, or enter a new customer's details below."
      >
        <Combo
          label="Search customer name or mobile"
          placeholder="Search customer name or mobile"
          value={selected?.id ?? ""}
          freeText={selected ? label(selected) : query}
          onTextChange={type}
          onChange={choose}
          normalizeSearch
          options={options.map((c) => ({ value: c.id, label: label(c) }))}
          filterOption={(option, text) =>
            matches(text).some((c) => c.id === option.value)
          }
          onCreate={
            matches(query).length ? undefined : () => draft(prefill(query))
          }
          createLabel="Use these details for a new customer"
        />
      </Field>
      <div className="head-actions">
        <Button
          type="button"
          variant="secondary"
          onClick={() => setDialog("new")}
        >
          <Plus size={14} />
          New customer
        </Button>
        {selected && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setDialog("edit")}
          >
            Edit customer
          </Button>
        )}
        {(query || value.kind !== "walkin") && (
          <Button type="button" variant="ghost" onClick={clear}>
            Use walk-in customer
          </Button>
        )}
      </div>
      {selected ? (
        <p className="checkout-contact-status" role="status">
          Existing customer selected. Use Edit customer to change their contact
          details.
        </p>
      ) : value.kind === "new" ? (
        <p className="checkout-contact-status" role="status">
          <strong>New customer</strong> · Saved with this sale
        </p>
      ) : (
        <p className="checkout-contact-status">
          Walk-in sale · Customer information is optional.
        </p>
      )}
      {duplicate && (
        <div className="notice warning" role="status">
          This mobile belongs to {duplicate.name}
          {duplicate.active
            ? ". Select the existing customer above."
            : ", an inactive customer. Update their status in Customers before using this contact."}
        </div>
      )}
      <div className="form-grid">
        {(
          [
            ["name", "Customer name"],
            ["phone", "Customer mobile"],
            ["email", "Customer email"],
            ["address", "Customer address"],
          ] as const
        ).map(([key, label]) => (
          <Field
            key={key}
            label={label + (key === "name" && value.kind === "new" ? " *" : "")}
          >
            <input
              type={
                key === "phone" ? "tel" : key === "email" ? "email" : "text"
              }
              required={key === "name" && value.kind === "new"}
              readOnly={!!selected}
              value={details[key]}
              onChange={(e) => {
                if (key === "name" || key === "phone")
                  setManual((m) => ({ ...m, [key]: true }));
                draft({ ...details, [key]: e.target.value });
              }}
            />
          </Field>
        ))}
        <Field
          label="Customer notes"
          className="span-2"
          hint="Internal contact notes; excluded from customer invoices."
        >
          <textarea
            aria-label="Customer notes"
            rows={2}
            readOnly={!!selected}
            value={details.notes}
            onChange={(e) => draft({ ...details, notes: e.target.value })}
          />
        </Field>
      </div>
      {dialog &&
        createPortal(
          <CustomerDialog
            customer={dialog === "edit" ? selected : undefined}
            onClose={() => setDialog(null)}
            onSaved={(id) => {
              onChange({ kind: "existing", id });
              onPending(false);
              const c = s.customers?.find((c) => c.id === id);
              setQuery(c ? label(c) : "");
            }}
          />,
          document.body,
        )}
    </div>
  );
}

export function CollectionDialog({
  customerId,
  saleId,
  onClose,
}: {
  customerId: string;
  saleId?: string;
  onClose: () => void;
}) {
  const { s, user, run } = useDemo();
  const router = useRouter();
  const [target, setTarget] = useState(saleId ?? "");
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState<Method>(s.settings.paymentMethods[0]);
  const details = usePaymentDetails();
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const key = useRef(uid("REQ"));
  // Capture the displayed allocation balances. A different tab cannot silently change them.
  const expected = useRef(
    s.sales
      .filter(
        (sale) =>
          sale.customerId === customerId && saleSettlement(s, sale).due > 0,
      )
      .map((sale) => ({
        saleId: sale.id,
        amount: saleSettlement(s, sale).due,
      })),
  );
  const customer = s.customers?.find((c) => c.id === customerId);
  const unpaid = s.sales.filter(
    (sale) => sale.customerId === customerId && saleSettlement(s, sale).due > 0,
  );
  const targetSale = s.sales.find((sale) => sale.id === target);
  const before = target
    ? targetSale
      ? saleSettlement(s, targetSale).due
      : 0
    : customerBalance(s, customerId);
  if (user?.role !== "Owner") return <AccessDenied />;
  return (
    <Modal
      title="Collect customer payment"
      subtitle={customer?.name}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          const id = run(
            {
              type: "collectCustomer",
              customerId,
              saleId: target || undefined,
              amount,
              date,
              method,
              reference,
              paymentDetails: details.forMethod(method),
              notes,
              expectedDues: expected.current.filter(
                (a) => !target || a.saleId === target,
              ),
            },
            key.current,
          );
          if (id) {
            onClose();
            router.push(`/customers/payments/${id}`);
          } else setBusy(false);
        }}
      >
        <div className="form-grid">
          <Field label="Allocation" className="span-2">
            <Select
              label="Oldest unpaid invoices first"
              value={target}
              onChange={setTarget}
              options={unpaid.map((sale) => ({
                value: sale.id,
                label: `${sale.id} · ${dateLabel(sale.date)} · ${money(saleSettlement(s, sale).due)}`,
              }))}
            />
          </Field>
          <Field label="Collection date *">
            <DatePicker
              required
              max={today()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          <Field label="Collection amount *">
            <MoneyInput
              aria-label="Collection amount"
              value={amount}
              onChange={setAmount}
              required
            />
          </Field>
          <Field label="Collection method">
            <Select
              label="Collection method"
              value={method}
              onChange={(v) => setMethod(v as Method)}
              options={s.settings.paymentMethods.map((value) => ({
                value,
                label: value,
              }))}
            />
          </Field>
          <PaymentDetailsFields
            method={method}
            amount={amount}
            reference={reference}
            onReference={setReference}
            details={details}
            recipient="shop receiving"
          />
          <Field label="Collection notes" className="span-2">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
        </div>
        <SummaryLine label="Outstanding before" value={before} />
        <SummaryLine label="Outstanding after" value={before - amount} total />
        <div className="form-footer">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy}>
            {busy ? "Saving…" : "Save collection"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Customers({
  id,
  receiptId,
}: {
  id?: string;
  receiptId?: string;
}) {
  const { s, user } = useDemo();
  const owner = user?.role === "Owner";
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [tab, setTab] = useState("Overview");
  const activeTab =
    owner || ["Overview", "Sales"].includes(tab) ? tab : "Overview";
  const sections = useSectionVisibility(
    "customer-profile",
    owner
      ? sectionGroups.customers
      : sectionGroups.customers.filter((item) =>
          ["overview", "sales"].includes(item.id),
        ),
    activeTab,
  );
  const [editing, setEditing] = useState(false);
  const [collectionCustomerId, setCollectionCustomerId] = useState<
    string | null
  >(null);
  const customer = s.customers?.find((c) => c.id === id);
  const receipt = s.payments.find(
    (p) => p.id === receiptId && p.kind === "Customer collection",
  );
  if (receiptId) {
    if (!owner) return <AccessDenied />;
    if (!receipt) return <PageHead title="Receipt not found" />;
    const contact = s.customers?.find((c) => c.id === receipt.customerId);
    return (
      <>
        <PageHead
          title="Collection receipt"
          action={
            <Button onClick={() => window.print()}>
              <Printer size={15} />
              Print receipt
            </Button>
          }
        />
        <Card>
          <article className="invoice">
            <div className="invoice-header">
              <div>
                <h1>{receipt.receipt?.business ?? s.settings.name}</h1>
                <p>{receipt.receipt?.address ?? s.settings.address}</p>
                <p>{receipt.receipt?.phone ?? s.settings.phone}</p>
              </div>
              <div>
                <h2>PAYMENT RECEIPT</h2>
                <p>{receipt.id}</p>
                <p>{dateLabel(receipt.date)}</p>
              </div>
            </div>
            <h3>{receipt.receipt?.customer ?? contact?.name}</h3>
            <p>{receipt.receipt?.mobile ?? contact?.phone}</p>
            <SummaryLine
              label="Amount collected"
              value={receipt.amount}
              total
            />
            <p>
              {receipt.method}{" "}
              {paymentDescription(receipt.paymentDetails, true)}{" "}
              {receipt.reference && `· ${receipt.reference}`}
            </p>
            <Table
              rows={receipt.customerAllocations ?? []}
              rowKey={(a) => a.saleId}
              columns={[
                {
                  label: "Invoice",
                  render: (a) => (
                    <Link className="link" href={`/sales/${a.saleId}`}>
                      {a.saleId}
                    </Link>
                  ),
                },
                { label: "Applied", render: (a) => money(a.amount) },
              ]}
            />
            {receipt.receipt && (
              <>
                <SummaryLine
                  label="Customer balance before"
                  value={receipt.receipt.before}
                />
                <SummaryLine
                  label="Customer balance after"
                  value={receipt.receipt.after}
                />
              </>
            )}
            <p>
              This receipt records a collection against the listed invoices.
            </p>
          </article>
        </Card>
      </>
    );
  }
  if (id && !customer) return <PageHead title="Customer not found" />;
  const sales = s.sales.filter(
    (sale) => sale.customerId === id && user && permittedSale(user, sale),
  );
  const contacts = (s.customers ?? []).filter(
    (c) =>
      (!status || String(c.active) === status) &&
      `${c.name} ${c.phone} ${c.email} ${c.address}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const balance = customer ? customerBalance(s, customer.id) : 0;
  const overdue = sales.filter((sale) => saleSettlement(s, sale).overdue);
  const ledger = (s.customerLedger ?? []).filter((l) => l.customerId === id);
  const ledgerRows = ledger.map((l, i) => ({
    ...l,
    balance: ledger
      .slice(0, i + 1)
      .reduce((sum, row) => sum + row.debit - row.credit, 0),
  }));
  const payments = s.payments.filter(
    (p) =>
      (p.kind === "Customer collection" && p.customerId === id) ||
      (["Sales collection", "Customer refund"].includes(p.kind) &&
        sales.some((sale) => sale.id === p.saleId)),
  );
  return (
    <>
      <PageHead
        title={customer?.name ?? "Customers"}
        description={
          customer
            ? `${customer.phone || "No mobile recorded"} · ${customer.active ? "Active" : "Inactive"}`
            : "Customer contacts, purchases and payment history."
        }
        action={
          <>
            {customer ? (
              <>
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  Edit customer
                </Button>
                {owner && balance > 0 && (
                  <Button onClick={() => setCollectionCustomerId(customer.id)}>
                    <Wallet size={15} />
                    Collect payment
                  </Button>
                )}
                {owner && (
                  <Button variant="secondary" onClick={() => window.print()}>
                    <Printer size={15} />
                    Print statement
                  </Button>
                )}
              </>
            ) : (
              <Button onClick={() => setEditing(true)}>
                <Plus size={15} />
                New customer
              </Button>
            )}
          </>
        }
      />
      {customer ? (
        <div className="customer-profile-screen">
          {owner && (
            <div className="stats-grid">
              <Stat
                label="Current outstanding"
                value={money(balance)}
                icon={<Wallet size={18} />}
                detail="All invoices, after returns and collections"
              />
              <Stat
                label="Overdue outstanding"
                value={money(
                  overdue.reduce(
                    (sum, sale) => sum + saleSettlement(s, sale).due,
                    0,
                  ),
                )}
                icon={<Users size={18} />}
                detail={`${overdue.length} overdue invoices`}
                color="amber"
              />
            </div>
          )}
          <SectionNavigation sections={sections}>
            <Tabs
              items={sections.visibleItems}
              idPrefix={sections.idPrefix}
              value={activeTab}
              onChange={setTab}
            />
          </SectionNavigation>
          <div {...sections.panelProps}>
            {activeTab === "Overview" && (
              <Section title="Contact details">
                <div className="card-body form-grid">
                  <div>
                    <h3>{customer.name}</h3>
                    <p>{customer.phone || "No mobile recorded"}</p>
                    <p>{customer.email}</p>
                    <p>{customer.address}</p>
                  </div>
                  <div>
                    <Badge>{customer.active ? "Active" : "Inactive"}</Badge>
                    <p style={{ whiteSpace: "pre-wrap" }}>{customer.notes}</p>
                    <p>
                      {owner ? sales.length : "Your"}{" "}
                      {owner ? "invoices" : "invoices are available in Sales"}
                    </p>
                  </div>
                </div>
              </Section>
            )}
            {activeTab === "Sales" && (
              <Card>
                <Table
                  rows={sales}
                  rowKey={(sale) => sale.id}
                  columns={[
                    {
                      label: "Invoice / date",
                      render: (sale) => (
                        <>
                          <Link className="link" href={`/sales/${sale.id}`}>
                            {sale.id}
                          </Link>
                          <small>{dateLabel(sale.date)}</small>
                        </>
                      ),
                    },
                    {
                      label: "Devices",
                      render: (sale) => (
                        <>
                          {sale.lines.map((l) => (
                            <div key={l.deviceId}>
                              {l.description}
                              <small className="mono">{l.imei1}</small>
                            </div>
                          ))}
                        </>
                      ),
                    },
                    {
                      label: "Invoice total",
                      render: (sale) => money(sale.total),
                    },
                    {
                      label: "Status",
                      render: (sale) => <Badge>{sale.status}</Badge>,
                    },
                    ...(owner
                      ? [
                          {
                            label: "Payment / due",
                            render: (sale: (typeof sales)[number]) => (
                              <>
                                <Badge>{saleSettlement(s, sale).status}</Badge>
                                <small>
                                  {money(saleSettlement(s, sale).due)} ·{" "}
                                  {sale.dueDate
                                    ? `Due ${dateLabel(sale.dueDate)}`
                                    : "No repayment date"}
                                </small>
                              </>
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
              </Card>
            )}
            {owner && activeTab === "Ledger" && (
              <Section
                title={`Customer statement · as of ${dateLabel(today())}`}
              >
                <Toolbar
                  search={search}
                  onSearch={setSearch}
                  placeholder="Search ledger"
                  onExport={() =>
                    csv(
                      "customer-statement",
                      [
                        "Date",
                        "Type",
                        "Reference",
                        "Invoice",
                        "Debit BDT",
                        "Credit BDT",
                        "Balance BDT",
                      ],
                      ledgerRows
                        .filter((l) =>
                          `${l.type} ${l.reference} ${l.saleId}`
                            .toLowerCase()
                            .includes(search.toLowerCase()),
                        )
                        .map((l) => [
                          l.date,
                          l.type,
                          l.reference,
                          l.saleId,
                          l.debit / 100,
                          l.credit / 100,
                          l.balance / 100,
                        ]),
                    )
                  }
                />
                <Table
                  rows={ledgerRows.filter((l) =>
                    `${l.type} ${l.reference} ${l.saleId}`
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )}
                  rowKey={(l) => l.id}
                  columns={[
                    { label: "Date", render: (l) => dateLabel(l.date) },
                    {
                      label: "Type / reference",
                      render: (l) => (
                        <>
                          {l.type}
                          <small>{l.reference}</small>
                        </>
                      ),
                    },
                    {
                      label: "Invoice",
                      render: (l) => (
                        <Link href={`/sales/${l.saleId}`} className="link">
                          {l.saleId}
                        </Link>
                      ),
                    },
                    { label: "Debit", render: (l) => money(l.debit) },
                    { label: "Credit", render: (l) => money(l.credit) },
                    { label: "Balance", render: (l) => money(l.balance) },
                  ]}
                />
              </Section>
            )}
            {owner && activeTab === "Payments" && (
              <Card>
                <Table
                  rows={payments}
                  rowKey={(p) => p.id}
                  columns={[
                    {
                      label: "Receipt",
                      render: (p) => (
                        <Link
                          className="link"
                          href={
                            p.kind === "Customer collection"
                              ? `/customers/payments/${p.id}`
                              : `/sales/${p.saleId}`
                          }
                        >
                          {p.id}
                        </Link>
                      ),
                    },
                    { label: "Date", render: (p) => dateLabel(p.date) },
                    { label: "Type", render: (p) => p.kind },
                    {
                      label: "Method / reference",
                      render: (p) => (
                        <>
                          {p.method}
                          <small>{p.reference}</small>
                          <small>{paymentDescription(p.paymentDetails)}</small>
                        </>
                      ),
                    },
                    {
                      label: "Invoices",
                      render: (p) =>
                        (
                          p.customerAllocations ??
                          (p.saleId
                            ? [{ saleId: p.saleId, amount: p.amount }]
                            : [])
                        ).map((a) => (
                          <div key={a.saleId}>
                            <Link className="link" href={`/sales/${a.saleId}`}>
                              {a.saleId}
                            </Link>{" "}
                            · {money(a.amount)}
                          </div>
                        )),
                    },
                    { label: "Amount", render: (p) => money(p.amount) },
                  ]}
                />
                <p className="card-body">
                  Payments and refunds remain linked to their original invoices.
                </p>
              </Card>
            )}
          </div>
        </div>
      ) : (
        <Card>
          <Toolbar
            search={search}
            onSearch={setSearch}
            placeholder="Search customers by name, mobile or address"
            onExport={
              owner
                ? () =>
                    csv(
                      "customers",
                      [
                        "Name",
                        "Mobile",
                        "Email",
                        "Address",
                        "Status",
                        "Outstanding BDT",
                      ],
                      contacts.map((c) => [
                        c.name,
                        c.phone,
                        c.email,
                        c.address,
                        c.active ? "Active" : "Inactive",
                        customerBalance(s, c.id) / 100,
                      ]),
                    )
                : undefined
            }
          />
          <div className="filter-bar">
            <Select
              label="All customer statuses"
              value={status}
              onChange={setStatus}
              options={[
                { value: "true", label: "Active" },
                { value: "false", label: "Inactive" },
              ]}
            />
          </div>
          <Table
            rows={contacts}
            rowKey={(c) => c.id}
            columns={[
              {
                label: "Customer",
                sort: (c) => c.name,
                render: (c) => (
                  <>
                    <Link className="link" href={`/customers/${c.id}`}>
                      {c.name}
                    </Link>
                    <small>{c.email}</small>
                  </>
                ),
              },
              { label: "Mobile", render: (c) => c.phone || "—" },
              { label: "Address", render: (c) => c.address || "—" },
              {
                label: "Status",
                render: (c) => (
                  <Badge>{c.active ? "Active" : "Inactive"}</Badge>
                ),
              },
              ...(owner
                ? [
                    {
                      label: "Outstanding",
                      render: (c: Customer) => money(customerBalance(s, c.id)),
                    },
                  ]
                : []),
              {
                label: "Action",
                render: (c) => (
                  <div className="head-actions">
                    <Link
                      className="btn btn-secondary"
                      href={`/customers/${c.id}`}
                    >
                      View
                    </Link>
                    {owner && customerBalance(s, c.id) > 0 && (
                      <Button
                        className="no-print"
                        aria-label={`Collect payment from ${c.name}`}
                        onClick={() => setCollectionCustomerId(c.id)}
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
      {owner && customer && (
        <article className="invoice customer-statement">
          <h1>{s.settings.name}</h1>
          <p>{s.settings.address}</p>
          <h2>Customer statement</h2>
          <h3>{customer.name}</h3>
          <p>
            {customer.phone} {customer.address}
          </p>
          <p>As of {dateLabel(today())}</p>
          <SummaryLine label="Current outstanding" value={balance} total />
          <Table
            rows={ledgerRows}
            rowKey={(l) => l.id}
            columns={[
              { label: "Date", render: (l) => dateLabel(l.date) },
              {
                label: "Type / reference",
                render: (l) => (
                  <>
                    {l.type}
                    <small>{l.reference}</small>
                  </>
                ),
              },
              { label: "Invoice", render: (l) => l.saleId },
              { label: "Debit", render: (l) => money(l.debit) },
              { label: "Credit", render: (l) => money(l.credit) },
              { label: "Balance", render: (l) => money(l.balance) },
            ]}
          />
        </article>
      )}
      {editing && (
        <CustomerDialog customer={customer} onClose={() => setEditing(false)} />
      )}
      {owner &&
        collectionCustomerId &&
        s.customers?.some((c) => c.id === collectionCustomerId) && (
          <CollectionDialog
            key={collectionCustomerId}
            customerId={collectionCustomerId}
            onClose={() => setCollectionCustomerId(null)}
          />
        )}
    </>
  );
}
