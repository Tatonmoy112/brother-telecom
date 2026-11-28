"use client";
import { useState } from "react";
import Link from "next/link";
import { Plus, Printer } from "lucide-react";
import { useDemo } from "@/store/provider";
import {
  dateLabel,
  deviceLabel,
  money,
  paidPurchase,
  purchaseDue,
} from "@/domain/engine";
import { paymentDescription } from "@/domain/payment-details";
import { DatePicker } from "@/components/date-picker";
import {
  Badge,
  Button,
  Card,
  PageHead,
  Section,
  Select,
  Table,
  Toolbar,
} from "@/components/ui";
import { csv } from "@/lib/export";
export { NewPurchase } from "./new-purchase";

export default function Purchases({ id }: { id?: string }) {
  const { s, user } = useDemo();
  const [search, setSearch] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const purchase = s.purchases.find((p) => p.id === id);
  const paymentStatus = (p: (typeof s.purchases)[number]) =>
    purchaseDue(s, p.id) === 0
      ? "Paid"
      : paidPurchase(s, p.id) > 0
        ? "Partially Paid"
        : "Unpaid";
  const rows = s.purchases
    .filter(
      (p) =>
        (!supplierId || p.supplierId === supplierId) &&
        (!from || p.date >= from) &&
        (!to || p.date <= to) &&
        `${p.id} ${p.bill} ${s.suppliers.find((x) => x.id === p.supplierId)?.name} ${s.devices
          .filter((d) => d.purchaseId === p.id)
          .map((d) => `${deviceLabel(s, d)} ${d.imei1} ${d.imei2}`)
          .join(" ")}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  if (id && !purchase) return <PageHead title="Purchase not found" />;
  return (
    <>
      <PageHead
        title={purchase ? purchase.id : "Purchase history"}
        description={
          purchase
            ? `Received ${dateLabel(purchase.date)} · ${s.suppliers.find((x) => x.id === purchase.supplierId)?.name}`
            : "Every stock receipt, supplier invoice and payment status."
        }
        action={
          purchase ? (
            <>
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer size={14} />
                Print summary
              </Button>
            </>
          ) : (
            <Link className="btn btn-primary" href="/inventory/purchases/new">
              <Plus size={15} />
              New purchase
            </Link>
          )
        }
      />
      {purchase ? (
        <div className="stack">
          <div className="grid-2">
            <Card className="stat">
              <span className="stat-top">Invoice total</span>
              <strong>{money(purchase.total)}</strong>
              <div className="stat-detail">
                Bill: {purchase.bill || "Not provided"}
              </div>
            </Card>
            <Card className="stat">
              <span className="stat-top">Paid</span>
              <strong>{money(paidPurchase(s, purchase.id))}</strong>
              <div className="stat-detail">
                Supplier refunds:{" "}
                {money(
                  s.returns
                    .filter(
                      (r) =>
                        r.kind === "Supplier" &&
                        r.transactionId === purchase.id,
                    )
                    .reduce((sum, r) => sum + r.amount, 0),
                )}
              </div>
            </Card>
          </div>
          <Section
            title="Received devices"
            subtitle="Each phone has its own identity and acquisition cost"
          >
            <Table
              rows={s.devices.filter((d) => d.purchaseId === purchase.id)}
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
                      className="link mono"
                      href={`/inventory/devices/${d.id}`}
                    >
                      {d.imei1}
                    </Link>
                  ),
                },
                ...(user?.role === "Owner"
                  ? [
                      {
                        label: "Acquisition cost",
                        render: (d: (typeof s.devices)[number]) =>
                          money(d.cost),
                      },
                    ]
                  : []),
                {
                  label: "Target price",
                  render: (d) =>
                    d.targetPrice === undefined
                      ? "Not recorded"
                      : money(d.targetPrice),
                },
                { label: "Condition", render: (d) => d.condition },
                { label: "Status", render: (d) => <Badge>{d.status}</Badge> },
              ]}
            />
          </Section>
          {user?.role === "Owner" && (
            <Section title="Associated payments">
              <Table
                rows={s.payments.filter((p) =>
                  p.allocations.some((a) => a.purchaseId === purchase.id),
                )}
                rowKey={(p) => p.id}
                columns={[
                  { label: "Receipt", render: (p) => p.id },
                  { label: "Date", render: (p) => dateLabel(p.date) },
                  {
                    label: "Allocated amount",
                    render: (p) =>
                      money(
                        p.allocations
                          .filter((a) => a.purchaseId === purchase.id)
                          .reduce((a, x) => a + x.amount, 0),
                      ),
                  },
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
                ]}
              />
            </Section>
          )}
          {(purchase.notes || purchase.amendments.length > 0) && (
            <Section title="Purchase notes & amendments">
              <div className="card-body">
                <p>{purchase.notes || "No internal notes."}</p>
                {purchase.amendments.map((a, i) => (
                  <div className="notice" key={i} style={{ marginTop: 12 }}>
                    {dateLabel(a.date)} · {a.reason} · {money(a.oldTotal)} →{" "}
                    {money(a.newTotal)}
                  </div>
                ))}
              </div>
            </Section>
          )}
        </div>
      ) : (
        <Card>
          <Toolbar
            search={search}
            onSearch={setSearch}
            placeholder="Search purchase, model, supplier or IMEI..."
            onExport={() =>
              csv(
                "purchases",
                [
                  "Reference",
                  "Date",
                  "Supplier",
                  "Units",
                  "Total BDT",
                  "Paid BDT",
                  "Refunds BDT",
                ],
                rows.map((p) => [
                  p.id,
                  p.date,
                  s.suppliers.find((x) => x.id === p.supplierId)?.name ?? "",
                  p.lines.reduce((a, l) => a + l.quantity, 0),
                  p.total / 100,
                  paidPurchase(s, p.id) / 100,
                  s.returns
                    .filter(
                      (r) => r.kind === "Supplier" && r.transactionId === p.id,
                    )
                    .reduce((sum, r) => sum + r.amount, 0) / 100,
                ]),
              )
            }
          />
          <div className="filter-bar">
            <Select
              label="All suppliers"
              value={supplierId}
              onChange={setSupplierId}
              options={s.suppliers.map((x) => ({ value: x.id, label: x.name }))}
            />
            <DatePicker
              aria-label="Purchases from date"

              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <DatePicker
              aria-label="Purchases to date"

              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <Table
            rows={rows}
            rowKey={(p) => p.id}
            columns={[
              {
                label: "Purchase / supplier",
                render: (p) => (
                  <>
                    <Link
                      className="link"
                      href={`/inventory/purchases/${p.id}`}
                    >
                      {p.id}
                    </Link>
                    <small>
                      {s.suppliers.find((x) => x.id === p.supplierId)?.name}
                    </small>
                  </>
                ),
              },
              {
                label: "Date",
                sort: (p) => p.date,
                render: (p) => dateLabel(p.date),
              },
              {
                label: "Products / units",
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
                                s.variants.find((v) => v.id === l.variantId)
                                  ?.modelId,
                            )?.name,
                        )
                        .join(", ")}
                    </small>
                  </>
                ),
              },
              {
                label: "Total",
                sort: (p) => p.total,
                render: (p) => money(p.total),
              },
              { label: "Paid", render: (p) => money(paidPurchase(s, p.id)) },
              {
                label: "Status",
                render: (p) => <Badge>{paymentStatus(p)}</Badge>,
              },
            ]}
          />
        </Card>
      )}
    </>
  );
}
