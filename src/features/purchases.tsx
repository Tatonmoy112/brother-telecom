"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileText,
  Plus,
  Printer,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import toast from "react-hot-toast";
import { useDemo } from "@/store/provider";
import {
  dateLabel,
  deviceLabel,
  makeImei,
  money,
  paidPurchase,
  purchaseDue,
  supplierAdvance,
  today,
  uid,
  validImei,
  variantLabel,
} from "@/domain/engine";
import type {
  DeviceInput,
  Method,
  PurchaseInput,
  PurchaseEntryInput,
} from "@/domain/types";
import { entryName } from "@/domain/purchase-entry";
import { PurchaseProductFields, typedEntry } from "./purchase-product-fields";
import {
  closeProductEntry,
  emptyProductEntry,
  openProductEntry,
  selectProductEntry,
  typeProductEntry,
  type PurchaseProductEntry,
} from "./purchase-product-entry";
import {
  Badge,
  Button,
  Card,
  Combo,
  Field,
  FormDialog,
  MoneyInput,
  PageHead,
  Section,
  Select,
  SummaryLine,
  Table,
  Toolbar,
  TransactionLayout,
} from "@/components/ui";
import { SupplierDialog } from "./suppliers";
import { ModelDialog, VariantDialog } from "./products";
import { csv } from "@/lib/export";

const emptyDevice = (): DeviceInput => ({
  imei1: "",
  imei2: "",
  serial: "",
  condition: "New",
  warranty: "",
});
type PurchaseForm = Omit<PurchaseInput, "lines"> & {
  lines: (PurchaseInput["lines"][number] &
    PurchaseProductEntry & {
      key: string;
    })[];
};
const emptyLine = (): PurchaseForm["lines"][number] => ({
  key: uid("LINE"),
  ...emptyProductEntry(),
  quantity: 1,
  rate: 0,
  devices: [emptyDevice()],
});
export function NewPurchase() {
  const { s, user, run } = useDemo();
  const router = useRouter();
  const key = useRef(uid("REQ"));
  const [busy, setBusy] = useState(false);
  const [showSupplier, setShowSupplier] = useState(false);
  const [showModel, setShowModel] = useState<string | null>(null);
  const [showVariant, setShowVariant] = useState<string | null>(null);
  const [dialogModelId, setDialogModelId] = useState("");
  const [supplierEntry, setSupplierEntry] = useState<
    PurchaseEntryInput["supplier"]
  >({ kind: "existing", id: "" });
  const [form, setForm] = useState<PurchaseForm>({
    supplierId: "",
    date: today(),
    bill: "",
    notes: "",
    lines: [emptyLine()],
    discount: 0,
    incidental: 0,
    paid: 0,
    method: s.settings.paymentMethods[0],
    reference: "",
  });
  const update = <K extends keyof PurchaseForm>(k: K, v: PurchaseForm[K]) =>
    setForm((previous) => ({ ...previous, [k]: v }));
  const updateLine = (
    i: number,
    patch: Partial<PurchaseForm["lines"][number]>,
  ) =>
    setForm((previous) => ({
      ...previous,
      lines: previous.lines.map((line, n) =>
        n === i ? { ...line, ...patch } : line,
      ),
    }));
  const productOptions = s.variants
    .filter(
      (variant) =>
        variant.active &&
        s.models.some(
          (model) =>
            model.id === variant.modelId &&
            model.active &&
            s.brands.some(
              (brand) => brand.id === model.brandId && brand.active,
            ),
        ),
    )
    .map((variant) => ({
      value: variant.id,
      label: `${s.models.find((model) => model.id === variant.modelId)?.name} · ${variantLabel(s, variant.id)}`,
    }));
  function updateProduct(
    key: string,
    change: (entry: PurchaseProductEntry) => PurchaseProductEntry,
  ) {
    setForm((previous) => ({
      ...previous,
      lines: previous.lines.map((line) =>
        line.key === key ? { ...line, ...change(line) } : line,
      ),
    }));
  }
  const updateDevice = (i: number, j: number, patch: Partial<DeviceInput>) =>
    updateLine(i, {
      devices: form.lines[i].devices.map((d, n) =>
        n === j ? { ...d, ...patch } : d,
      ),
    });
  const subtotal = form.lines.reduce((a, l) => a + l.quantity * l.rate, 0);
  const total = subtotal - form.discount + form.incidental;
  const advanceApplied = Math.min(
    Math.max(0, total),
    supplierAdvance(s, form.supplierId, form.date),
  );
  function selectSupplier(id: string) {
    setSupplierEntry({ kind: "existing", id });
    update("supplierId", id);
  }
  function typeSupplier(name: string) {
    const entry = typedEntry(name, s.suppliers);
    setSupplierEntry((previous) =>
      entry.kind === "existing"
        ? entry
        : {
            kind: "new",
            name,
            contact: previous.kind === "new" ? previous.contact : "",
            phone: previous.kind === "new" ? previous.phone : "",
            address: previous.kind === "new" ? previous.address : "",
            notes: previous.kind === "new" ? previous.notes : "",
          },
    );
    update("supplierId", entry.kind === "existing" ? entry.id : "");
  }
  const supplierWarning =
    supplierEntry.kind === "new" &&
    (s.suppliers.filter(
      (supplier) =>
        supplier.active &&
        entryName(supplier.name).toLowerCase() ===
          entryName(supplierEntry.name).toLowerCase(),
    ).length > 1
      ? "Several suppliers share this name. Select the correct existing record from the list."
      : s.suppliers.some(
            (supplier) =>
              !supplier.active &&
              entryName(supplier.name).toLowerCase() ===
                entryName(supplierEntry.name).toLowerCase(),
          )
        ? "A supplier with this name is inactive. Use Create supplier to review the record."
        : supplierEntry.phone.trim() &&
            s.suppliers.some(
              (supplier) =>
                supplier.phone.replace(/\D/g, "") ===
                supplierEntry.phone.replace(/\D/g, ""),
            )
          ? "This mobile number matches another supplier. Select that supplier or use Create supplier to review the duplicate."
          : "");
  function sampleImeis() {
    let n = 5000;
    const exists = new Set(s.devices.flatMap((d) => [d.imei1, d.imei2]));
    update(
      "lines",
      form.lines.map((l) => ({
        ...l,
        devices: l.devices.map((d) => {
          let imei = makeImei(n++);
          while (exists.has(imei)) imei = makeImei(n++);
          exists.add(imei);
          return { ...d, imei1: imei };
        }),
      })),
    );
    toast.success("IMEI fields filled successfully");
  }
  function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const { supplierId: _supplierId, lines, ...purchase } = form;
    void _supplierId;
    const input: PurchaseEntryInput = {
      ...purchase,
      supplier: supplierEntry,
      lines: lines.map((line) => ({
        quantity: line.quantity,
        rate: line.rate,
        devices: line.devices,
        product:
          line.productMode !== "search" && line.inline
            ? { kind: "new", details: line.inline }
            : { kind: "existing", id: line.variantId },
      })),
    };
    const id = run({ type: "purchaseEntry", input }, key.current);
    if (id) router.push(`/inventory/purchases/${id}`);
    else setBusy(false);
  }
  return (
    <>
      <PageHead
        title="New purchase"
        description="Receive phones, register each IMEI, and update supplier credit in one entry."
        action={
          <Link className="btn btn-secondary" href="/inventory/purchases">
            Purchase history
          </Link>
        }
      />
      <form onSubmit={save}>
        <TransactionLayout>
          <div className="stack">
            <Section
              title="Purchase information"
              subtitle="One supplier per purchase"
            >
              <div className="card-body form-grid">
                <div className="supplier-entry">
                  <Field label="Supplier *">
                    <Combo
                      label="Search active suppliers"
                      placeholder={
                        user?.role === "Owner"
                          ? "Search or type supplier name"
                          : "Search active suppliers"
                      }
                      value={form.supplierId}
                      onChange={selectSupplier}
                      required
                      freeText={
                        supplierEntry.kind === "new"
                          ? supplierEntry.name
                          : (s.suppliers.find(
                              (supplier) => supplier.id === supplierEntry.id,
                            )?.name ?? "")
                      }
                      onTextChange={
                        user?.role === "Owner" ? typeSupplier : undefined
                      }
                      options={s.suppliers
                        .filter((x) => x.active)
                        .map((x) => ({
                          value: x.id,
                          label:
                            s.suppliers.filter(
                              (supplier) =>
                                supplier.active &&
                                entryName(supplier.name).toLowerCase() ===
                                  entryName(x.name).toLowerCase(),
                            ).length > 1
                              ? `${x.name} · ${x.phone || x.contact || x.id}`
                              : x.name,
                        }))}
                    />
                  </Field>
                  {supplierEntry.kind === "new" &&
                    supplierEntry.name.trim() && (
                      <div className="inline-entry">
                        <p className="inline-entry-status" role="status">
                          <Badge>New supplier</Badge> Saved with this purchase
                        </p>
                        {supplierWarning && (
                          <p className="inline-entry-warning" role="alert">
                            {supplierWarning}
                          </p>
                        )}
                        <details>
                          <summary>Additional details</summary>
                          <div className="stack">
                            {(
                              [
                                ["contact", "Contact person"],
                                ["phone", "Mobile number"],
                                ["address", "Address"],
                                ["notes", "Supplier notes"],
                              ] as const
                            ).map(([field, label]) => (
                              <Field key={field} label={label}>
                                <input
                                  aria-label={label}
                                  value={supplierEntry[field]}
                                  onChange={(e) =>
                                    setSupplierEntry({
                                      ...supplierEntry,
                                      [field]: e.target.value,
                                    })
                                  }
                                />
                              </Field>
                            ))}
                          </div>
                        </details>
                      </div>
                    )}
                  {user?.role === "Owner" && (
                    <button
                      type="button"
                      className="link"
                      style={{ fontSize: 10 }}
                      onClick={() => setShowSupplier(true)}
                    >
                      + Create supplier
                    </button>
                  )}
                </div>
                <Field label="Purchase date *">
                  <input
                    type="date"
                    required
                    max={today()}
                    value={form.date}
                    onChange={(e) => update("date", e.target.value)}
                  />
                </Field>
                <Field label="Supplier bill number">
                  <input
                    value={form.bill}
                    onChange={(e) => update("bill", e.target.value)}
                    placeholder="Optional supplier invoice reference"
                  />
                </Field>
                <Field label="Notes">
                  <input
                    value={form.notes}
                    onChange={(e) => update("notes", e.target.value)}
                    placeholder="Optional purchase notes"
                  />
                </Field>
              </div>
            </Section>
            <Section
              title="Phones being received"
              subtitle="The quantity must match the number of registered devices"
            >
              <div className="card-body">
                {form.lines.map((line, i) => (
                  <div key={line.key} className="purchase-line">
                    <div className="line-header">
                      <h3>Item {String(i + 1).padStart(2, "0")}</h3>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={form.lines.length === 1}
                        aria-label={`Remove purchase item ${i + 1}`}
                        onClick={() =>
                          update(
                            "lines",
                            form.lines.filter((_, n) => n !== i),
                          )
                        }
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                    <div className="line-body">
                      <div
                        className={`line-fields ${line.productMode !== "search" ? "with-inline" : ""}`}
                      >
                        <div className="field">
                          <span>Product / variant *</span>
                          <Combo
                            value={line.variantId}
                            freeText={
                              line.productQuery ||
                              productOptions.find(
                                (option) => option.value === line.variantId,
                              )?.label ||
                              ""
                            }
                            onTextChange={
                              user?.role === "Owner"
                                ? (text) =>
                                    updateProduct(line.key, (entry) =>
                                      typeProductEntry(
                                        entry,
                                        text,
                                        productOptions,
                                      ),
                                    )
                                : undefined
                            }
                            onChange={(id) =>
                              updateProduct(line.key, (entry) =>
                                selectProductEntry(
                                  entry,
                                  productOptions.find(
                                    (option) => option.value === id,
                                  ) ?? { value: id, label: "" },
                                ),
                              )
                            }
                            normalizeSearch
                            placeholder={
                              user?.role === "Owner"
                                ? "Search or type a product name"
                                : undefined
                            }
                            onCreate={
                              user?.role === "Owner"
                                ? (name) =>
                                    updateProduct(line.key, (entry) =>
                                      openProductEntry(entry, name),
                                    )
                                : undefined
                            }
                            createLabel="Enter product details"
                            label="Search model, storage, color or region"
                            options={productOptions}
                          />
                          {user?.role === "Owner" && (
                            <div className="row-actions purchase-product-actions">
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() =>
                                  updateProduct(line.key, (entry) =>
                                    entry.productMode === "search"
                                      ? openProductEntry(entry)
                                      : closeProductEntry(entry),
                                  )
                                }
                              >
                                {line.productMode !== "search"
                                  ? "Select an existing product"
                                  : "Enter new product details"}
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => setShowModel(line.key)}
                              >
                                + Model
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => {
                                  setDialogModelId("");
                                  setShowVariant(line.key);
                                }}
                              >
                                + Variant
                              </Button>
                            </div>
                          )}
                        </div>
                        {line.productMode !== "search" && line.inline && (
                          <PurchaseProductFields
                            item={i + 1}
                            value={line.inline}
                            autoFocusBrand={line.productMode === "manual"}
                            onChange={(inline, modelEdited) =>
                              updateProduct(line.key, (entry) => ({
                                ...entry,
                                inline,
                                modelEdited: entry.modelEdited || !!modelEdited,
                              }))
                            }
                          />
                        )}
                        <Field label="Quantity *">
                          <input
                            aria-label={`Quantity for item ${i + 1}`}
                            type="number"
                            min={1}
                            max={50}
                            value={line.quantity}
                            required
                            onChange={(e) => {
                              const qty = Math.min(
                                50,
                                Math.max(1, Math.floor(Number(e.target.value))),
                              );
                              updateLine(i, {
                                quantity: qty,
                                devices: Array.from(
                                  { length: qty },
                                  (_, j) => line.devices[j] ?? emptyDevice(),
                                ),
                              });
                            }}
                          />
                        </Field>
                        <Field
                          label="Purchase rate *"
                          hint="Purchase price per phone before discounts and additional costs."
                        >
                          <MoneyInput
                            aria-label={`Purchase rate for item ${i + 1}`}
                            required
                            value={line.rate}
                            onChange={(v) => updateLine(i, { rate: v })}
                          />
                        </Field>
                      </div>
                      <details>
                        <summary>Paste multiple IMEIs / scanner input</summary>
                        <textarea
                          placeholder="Paste IMEI 1 values separated by lines, commas or spaces"
                          onBlur={(e) => {
                            const values = e.target.value
                              .trim()
                              .split(/[\s,;]+/)
                              .filter(Boolean);
                            if (!values.length) return;
                            if (values.length > 50) {
                              toast.error("Add at most 50 devices per line.");
                              return;
                            }
                            updateLine(i, {
                              quantity: values.length,
                              devices: values.map((imei1, j) => ({
                                ...(line.devices[j] ?? emptyDevice()),
                                imei1,
                              })),
                            });
                          }}
                        />
                      </details>
                      {line.devices.map((d, j) => (
                        <div key={j} className="device-input">
                          <span>{String(j + 1).padStart(2, "0")}</span>
                          <Field
                            label="IMEI 1 *"
                            error={
                              d.imei1 && !validImei(d.imei1)
                                ? "15 digits with a valid checksum required"
                                : undefined
                            }
                          >
                            <input
                              aria-label={`Item ${i + 1} device ${j + 1} IMEI 1`}
                              required
                              inputMode="numeric"
                              maxLength={15}
                              value={d.imei1}
                              onChange={(e) =>
                                updateDevice(i, j, {
                                  imei1: e.target.value.trim(),
                                })
                              }
                              placeholder="Scan or enter 15-digit IMEI"
                              onKeyDown={(e) => {
                                if (e.key === "Enter") e.preventDefault();
                              }}
                            />
                            <details>
                              <summary>Condition, serial & warranty</summary>
                              <div className="stack" style={{ gap: 9 }}>
                                <input
                                  placeholder="Serial number (optional)"
                                  value={d.serial}
                                  onChange={(e) =>
                                    updateDevice(i, j, {
                                      serial: e.target.value,
                                    })
                                  }
                                />
                                <Select
                                  label="Condition"
                                  value={d.condition}
                                  options={["New", "Open Box", "Used"].map(
                                    (value) => ({ value, label: value }),
                                  )}
                                  onChange={(v) =>
                                    updateDevice(i, j, { condition: v })
                                  }
                                />
                                <input
                                  placeholder="Warranty type and duration"
                                  value={d.warranty}
                                  onChange={(e) =>
                                    updateDevice(i, j, {
                                      warranty: e.target.value,
                                    })
                                  }
                                />
                              </div>
                            </details>
                          </Field>
                          <Field label="IMEI 2 (optional)">
                            <input
                              aria-label={`Item ${i + 1} device ${j + 1} IMEI 2`}
                              inputMode="numeric"
                              maxLength={15}
                              value={d.imei2}
                              onChange={(e) =>
                                updateDevice(i, j, {
                                  imei2: e.target.value.trim(),
                                })
                              }
                              placeholder="Second SIM IMEI"
                            />
                          </Field>
                        </div>
                      ))}
                      <div className="summary-line">
                        <span>{line.quantity} physical devices</span>
                        <strong>{money(line.quantity * line.rate)}</strong>
                      </div>
                    </div>
                  </div>
                ))}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      update("lines", [...form.lines, emptyLine()])
                    }
                  >
                    <Plus size={15} />
                    Add product line
                  </Button>
                  <Button type="button" variant="ghost" onClick={sampleImeis}>
                    Fill IMEI fields
                  </Button>
                </div>
              </div>
            </Section>
          </div>
          <Card className="summary-card">
            <div className="section-heading">
              <h2>Purchase summary</h2>
              <FileText size={17} color="#94a3b8" />
            </div>
            <div className="card-body">
              <div className="summary-line">
                <span>Total devices</span>
                <strong>
                  {form.lines.reduce((a, l) => a + l.quantity, 0)}
                </strong>
              </div>
              <SummaryLine label="Subtotal" value={subtotal} />
              <Field label="Purchase discount">
                <MoneyInput
                  value={form.discount}
                  onChange={(v) => update("discount", v)}
                />
              </Field>
              <Field
                label="Incidental costs"
                hint="Included in supplier invoice and device acquisition costs."
              >
                <MoneyInput
                  value={form.incidental}
                  onChange={(v) => update("incidental", v)}
                />
              </Field>
              <SummaryLine label="Invoice total" value={total} total />
              <Field label="Paid at purchase">
                <MoneyInput
                  value={form.paid}
                  onChange={(v) => update("paid", v)}
                />
              </Field>
              <Field label="Payment method">
                <Select
                  value={form.method}
                  label="Payment method"
                  onChange={(v) => update("method", v as Method)}
                  options={s.settings.paymentMethods.map((value) => ({
                    value,
                    label: value,
                  }))}
                />
              </Field>
              <Field label="Payment reference">
                <input
                  value={form.reference}
                  onChange={(e) => update("reference", e.target.value)}
                />
              </Field>
              {advanceApplied > 0 && (
                <SummaryLine
                  label="Supplier advance applied"
                  value={advanceApplied}
                />
              )}
              <SummaryLine
                label="Supplier due"
                value={total - advanceApplied - form.paid}
              />
              <Button
                disabled={
                  busy ||
                  (supplierEntry.kind === "existing"
                    ? !supplierEntry.id
                    : !supplierEntry.name.trim()) ||
                  !!supplierWarning
                }
              >
                <Save size={15} />
                {busy ? "Saving…" : "Save purchase"}
              </Button>
              <p style={{ fontSize: 10, textAlign: "center", marginTop: 12 }}>
                Stock and supplier ledger update together.
              </p>
            </div>
          </Card>
        </TransactionLayout>
      </form>
      {showSupplier && (
        <SupplierDialog
          onClose={() => setShowSupplier(false)}
          onSaved={selectSupplier}
        />
      )}
      {showModel && (
        <ModelDialog
          onClose={() => setShowModel(null)}
          onSaved={(id) => {
            setDialogModelId(id);
            setShowVariant(showModel);
            setShowModel(null);
          }}
        />
      )}
      {showVariant && (
        <VariantDialog
          modelId={dialogModelId}
          onClose={() => setShowVariant(null)}
          onSaved={(id) =>
            setForm((previous) => ({
              ...previous,
              lines: previous.lines.map((line) =>
                line.key === showVariant
                  ? {
                      ...line,
                      ...selectProductEntry(line, {
                        value: id,
                        label:
                          productOptions.find((option) => option.value === id)
                            ?.label ?? "",
                      }),
                    }
                  : line,
              ),
            }))
          }
        />
      )}
    </>
  );
}

export default function Purchases({ id }: { id?: string }) {
  const { s, user, run } = useDemo();
  const [search, setSearch] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amend, setAmend] = useState(false);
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
        (!status || paymentStatus(p) === status) &&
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
              {user?.role === "Owner" && (
                <Button variant="secondary" onClick={() => setAmend(true)}>
                  <ShieldCheck size={14} />
                  Authorized correction
                </Button>
              )}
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
          <div className="grid-3">
            <Card className="stat">
              <span className="stat-top">Invoice total</span>
              <strong>{money(purchase.total)}</strong>
              <div className="stat-detail">
                Bill: {purchase.bill || "Not provided"}
              </div>
            </Card>
            <Card className="stat">
              <span className="stat-top">Paid / credits</span>
              <strong>{money(paidPurchase(s, purchase.id))}</strong>
              <div className="stat-detail">
                Supplier credits: {money(purchase.credits)}
              </div>
            </Card>
            <Card className="stat">
              <span className="stat-top">Outstanding</span>
              <strong>{money(purchaseDue(s, purchase.id))}</strong>
              <div className="stat-detail">
                <Badge>{paymentStatus(purchase)}</Badge>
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
                  { label: "Method", render: (p) => p.method },
                ]}
              />
            </Section>
          )}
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
                  "Credits BDT",
                  "Due BDT",
                ],
                rows.map((p) => [
                  p.id,
                  p.date,
                  s.suppliers.find((x) => x.id === p.supplierId)?.name ?? "",
                  p.lines.reduce((a, l) => a + l.quantity, 0),
                  p.total / 100,
                  paidPurchase(s, p.id) / 100,
                  p.credits / 100,
                  purchaseDue(s, p.id) / 100,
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
            <Select
              label="All payment statuses"
              value={status}
              onChange={setStatus}
              options={["Unpaid", "Partially Paid", "Paid"].map((value) => ({
                value,
                label: value,
              }))}
            />
            <input
              aria-label="Purchases from date"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <input
              aria-label="Purchases to date"
              type="date"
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
                label: "Due",
                render: (p) => <strong>{money(purchaseDue(s, p.id))}</strong>,
              },
              {
                label: "Status",
                render: (p) => <Badge>{paymentStatus(p)}</Badge>,
              },
            ]}
          />
        </Card>
      )}
      {amend && purchase && (
        <FormDialog
          title="Correct posted purchase"
          fields={[
            {
              name: "total",
              label: "Corrected invoice total",
              type: "money",
              required: true,
            },
            {
              name: "date",
              label: "Correction date",
              type: "date",
              required: true,
            },
            {
              name: "reason",
              label: "Correction reason",
              type: "textarea",
              required: true,
            },
          ]}
          initial={{ total: purchase.total, date: today() }}
          onClose={() => setAmend(false)}
          onSubmit={(v) =>
            !!run({
              type: "amendPurchase",
              purchaseId: purchase.id,
              total: Number(v.total),
              date: v.date,
              reason: v.reason,
            }) || false
          }
        >
          <div className="notice warning" style={{ marginTop: 16 }}>
            Cost corrections are blocked if any device has been sold or left
            available stock. The original reference and amendment history are
            preserved.
          </div>
        </FormDialog>
      )}
    </>
  );
}
