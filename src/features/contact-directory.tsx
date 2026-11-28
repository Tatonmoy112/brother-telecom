"use client";
import { Users } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { useDemo } from "@/store/provider";
import {
  dateLabel,
  deviceLabel,
  money,
  permittedSale,
  saleFinancials,
} from "@/domain/engine";
import {
  Badge,
  Button,
  Card,
  PageHead,
  Section,
  Select,
  Stat,
  Table,
  Tabs,
  Toolbar,
} from "@/components/ui";
import {
  SectionNavigation,
  useSectionVisibility,
} from "@/components/section-visibility";
import { sectionGroups } from "@/lib/ui-preferences";
import { csv } from "@/lib/export";
import type { Customer, Supplier, LedgerEntry } from "@/domain/types";

export function ContactDirectory({
  kind,
  id,
  receiptId,
  edit,
}: {
  kind: "supplier" | "customer";
  id?: string;
  receiptId?: string;
  edit: (record?: Supplier | Customer) => void;
}) {
  const { s, user } = useDemo();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [tab, setTab] = useState("overview");
  const supplier = kind === "supplier";
  const owner = user?.role === "Owner";
  const sections = useSectionVisibility(
    supplier ? "supplier-profile" : "customer-profile",
    supplier
      ? sectionGroups.suppliers
      : sectionGroups.customers.filter(
          (item) => owner || ["overview", "sales"].includes(item.id),
        ),
    tab,
  );
  const contacts = supplier ? s.suppliers : (s.customers ?? []);
  const contact = contacts.find((c) => c.id === id);
  const purchases = s.purchases.filter((p) => p.supplierId === id);
  const sales = s.sales.filter(
    (sale) => sale.customerId === id && user && permittedSale(user, sale),
  );
  const payments = s.payments.filter((p) =>
    supplier
      ? p.supplierId === id || (id === "payments" && !!p.supplierId)
      : p.customerId === id || sales.some((sale) => sale.id === p.saleId),
  );
  const ledgerRows: Pick<
    LedgerEntry,
    "id" | "date" | "type" | "reference" | "debit" | "credit"
  >[] = supplier
    ? s.ledger.filter((row) => row.supplierId === id)
    : (s.customerLedger ?? []).filter((row) => row.customerId === id);
  const rows = contacts.filter(
    (c) =>
      `${c.name} ${c.phone} ${"contact" in c ? c.contact : ""}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (!status || String(c.active) === status),
  );
  const receipt = receiptId
    ? s.payments.find((p) => p.id === receiptId)
    : undefined;
  if (receiptId)
    return receipt && owner ? (
      <>
        <PageHead title="Payment receipt" />
        <Section title={receipt.id}>
          <div className="card-body">
            <p>
              {dateLabel(receipt.date)} · {receipt.method}
            </p>
            <strong>{money(receipt.amount)}</strong>
          </div>
        </Section>
      </>
    ) : (
      <PageHead title="Receipt unavailable" />
    );
  if (id && !contact && id !== "payments")
    return <PageHead title="Contact not found" />;
  const paymentTable = (
    <Table
      rows={payments}
      rowKey={(p) => p.id}
      columns={[
        { label: "Receipt", render: (p) => p.id },
        { label: "Date", render: (p) => dateLabel(p.date) },
        { label: "Type", render: (p) => p.kind },
        { label: "Method", render: (p) => p.method },
        { label: "Amount", render: (p) => money(p.amount) },
      ]}
    />
  );
  return (
    <>
      <PageHead
        title={
          contact?.name ??
          (id === "payments"
            ? "Supplier payment history"
            : supplier
              ? "Suppliers"
              : "Customers")
        }
        description={
          contact
            ? `${contact.phone} · ${contact.address}`
            : "Contacts and completed transaction history."
        }
        action={
          <>
            {supplier && !id && (
              <Link className="btn btn-secondary" href="/suppliers/payments">
                Payment history
              </Link>
            )}
            {id !== "payments" && (
              <Button onClick={() => edit(contact)}>
                {contact ? "Edit " : "New "}
                {kind}
              </Button>
            )}
          </>
        }
      />
      {id === "payments" ? (
        <Section title="Payment history">{paymentTable}</Section>
      ) : contact ? (
        <>
          <div className="stats-grid">
            <Stat
              icon={<Users size={17} />}
              label={supplier ? "Total purchases" : "Net sales"}
              value={money(
                supplier
                  ? purchases.reduce((sum, p) => sum + p.total, 0)
                  : sales.reduce(
                      (sum, sale) => sum + saleFinancials(s, sale).revenue,
                      0,
                    ),
              )}
            />
            <Stat
              icon={<Users size={17} />}
              label="Transactions"
              value={supplier ? purchases.length : sales.length}
            />
          </div>
          <SectionNavigation sections={sections}>
            <Tabs
              items={sections.visibleItems}
              value={tab}
              idPrefix={sections.idPrefix}
              onChange={(label) =>
                setTab(
                  sections.items.find((item) => item.label === label)?.id ??
                    label,
                )
              }
            />
          </SectionNavigation>
          <div {...sections.panelProps}>
            <Section
              title={
                (supplier
                  ? sectionGroups.suppliers
                  : sectionGroups.customers
                ).find((item) => item.id === tab)?.label ?? "Overview"
              }
            >
              {tab === "overview" && (
                <div className="card-body">
                  <dl className="detail-grid">
                    <div>
                      <dt>Name</dt>
                      <dd>{contact.name}</dd>
                    </div>
                    <div>
                      <dt>Mobile number</dt>
                      <dd>{contact.phone}</dd>
                    </div>
                    <div>
                      <dt>Address</dt>
                      <dd>{contact.address}</dd>
                    </div>
                    <div>
                      <dt>Status</dt>
                      <dd>
                        <Badge>{contact.active ? "Active" : "Inactive"}</Badge>
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
              {tab === "purchases" && (
                <Table
                  rows={purchases}
                  rowKey={(p) => p.id}
                  columns={[
                    {
                      label: "Purchase",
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
                    { label: "Total", render: (p) => money(p.total) },
                  ]}
                />
              )}
              {tab === "sales" && (
                <Table
                  rows={sales}
                  rowKey={(sale) => sale.id}
                  columns={[
                    {
                      label: "Invoice",
                      render: (sale) => (
                        <Link className="link" href={`/sales/${sale.id}`}>
                          {sale.id}
                        </Link>
                      ),
                    },
                    { label: "Date", render: (sale) => dateLabel(sale.date) },
                    { label: "Total", render: (sale) => money(sale.total) },
                    {
                      label: "Status",
                      render: (sale) => <Badge>{sale.status}</Badge>,
                    },
                  ]}
                />
              )}
              {(tab === "payments" || tab === "ledger") &&
                (owner ? (
                  tab === "payments" ? (
                    paymentTable
                  ) : (
                    <Table
                      rows={ledgerRows}
                      rowKey={(row) => row.id}
                      columns={[
                        { label: "Date", render: (row) => dateLabel(row.date) },
                        { label: "Event", render: (row) => row.type },
                        { label: "Reference", render: (row) => row.reference },
                        {
                          label: "Amount",
                          render: (row) => money(row.debit || row.credit),
                        },
                      ]}
                    />
                  )
                ) : (
                  <div className="card-body">
                    Financial history is available to the Owner.
                  </div>
                ))}
              {tab === "devices" && (
                <Table
                  rows={s.devices.filter((d) => d.supplierId === id)}
                  rowKey={(d) => d.id}
                  columns={[
                    { label: "Phone", render: (d) => deviceLabel(s, d) },
                    {
                      label: "IMEI",
                      render: (d) => (
                        <Link
                          className="link mono"
                          href={`/inventory/devices/${d.id}`}
                        >
                          {d.imei1}
                        </Link>
                      ),
                    },
                    {
                      label: "Status",
                      render: (d) => <Badge>{d.status}</Badge>,
                    },
                  ]}
                />
              )}
            </Section>
          </div>
        </>
      ) : (
        <Card>
          <Toolbar
            search={search}
            onSearch={setSearch}
            placeholder={`Search ${kind}s...`}
            onExport={() =>
              csv(
                kind + "s",
                ["Name", "Mobile", "Address", "Status"],
                rows.map((c) => [
                  c.name,
                  c.phone,
                  c.address,
                  c.active ? "Active" : "Inactive",
                ]),
              )
            }
          />
          <div className="filter-bar">
            <Select
              label="All statuses"
              value={status}
              onChange={setStatus}
              options={[
                { value: "true", label: "Active" },
                { value: "false", label: "Inactive" },
              ]}
            />
          </div>
          <Table
            rows={rows}
            rowKey={(c) => c.id}
            columns={[
              {
                label: supplier ? "Supplier" : "Customer",
                render: (c) => (
                  <Link className="link" href={`/${kind}s/${c.id}`}>
                    {c.name}
                  </Link>
                ),
              },
              { label: "Mobile number", render: (c) => c.phone },
              { label: "Address", render: (c) => c.address },
              {
                label: "Status",
                render: (c) => (
                  <Badge>{c.active ? "Active" : "Inactive"}</Badge>
                ),
              },
              {
                label: "Action",
                render: (c) => (
                  <Button variant="secondary" onClick={() => edit(c)}>
                    Edit
                  </Button>
                ),
              },
            ]}
          />
        </Card>
      )}
    </>
  );
}
