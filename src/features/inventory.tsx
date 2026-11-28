"use client";
import {
  PaymentDetailsFields,
  usePaymentDetails,
} from "@/components/payment-details-fields";
import { DatePicker } from "@/components/date-picker";
import {
  SectionNavigation,
  useSectionVisibility,
} from "@/components/section-visibility";
import { inventoryDefaults, sectionGroups } from "@/lib/ui-preferences";
import { useState } from "react";
import Link from "next/link";
import { Download, Package, Plus, ShieldCheck, Smartphone } from "lucide-react";
import { useDemo } from "@/store/provider";
import {
  age,
  attributeValues,
  can,
  dateLabel,
  deviceLabel,
  modelFor,
  money,
  permittedSale,
  today,
  variantLabel,
} from "@/domain/engine";
import type { Command, Device, Method } from "@/domain/types";
import {
  Badge,
  Button,
  Card,
  Field,
  FilterLabel,
  FormDialog,
  PageHead,
  Section,
  Select,
  Stat,
  Table,
  Tabs,
  Toolbar,
  type Column,
} from "@/components/ui";
import { csv } from "@/lib/export";

export function DeviceActions({
  device,
  onClose,
}: {
  device: Device;
  onClose: () => void;
}) {
  const { s, run } = useDemo();
  const [mode, setMode] = useState("adjust");
  const details = usePaymentDetails();
  if (mode === "supplier")
    return (
      <FormDialog
        key="supplier-return"
        title="Return device to supplier"
        renderFields={(values, change) => (
          <PaymentDetailsFields
            method={values.method as Method}
            amount={values.settlement === "Refund" ? Number(values.amount) : 0}
            reference={values.paymentReference ?? ""}
            onReference={(value) => change("paymentReference", value)}
            details={details}
            recipient="shop receiving"
          />
        )}
        onClose={onClose}
        fields={[
          {
            name: "amount",
            label: "Refund amount",
            type: "money",
            required: true,
          },
          { name: "date", label: "Return date", type: "date", required: true },
          {
            name: "method",
            label: "Refund method",
            type: "select",
            options: s.settings.paymentMethods.map((value) => ({
              value,
              label: value,
            })),
          },
          {
            name: "reason",
            label: "Return reason",
            type: "textarea",
            required: true,
          },
        ]}
        initial={{
          amount: device.cost,
          settlement: "Refund",
          date: today(),
          method: "Cash",
        }}
        onSubmit={(v) =>
          !!run({
            type: "supplierReturn",
            deviceId: device.id,
            amount: Number(v.amount),
            settlement: "Refund",
            reason: v.reason,
            method: v.method as Method,
            paymentDetails: details.forMethod(v.method as Method),
            paymentReference: v.paymentReference,
            date: v.date,
          }) || false
        }
      >
        <div className="notice" style={{ marginTop: 16 }}>
          {device.imei1} ·{" "}
          {s.suppliers.find((x) => x.id === device.supplierId)?.name}
          <br />
          The original purchase must be settled. The refund is recorded
          immediately.
        </div>
      </FormDialog>
    );
  const actions =
    device.status === "In Stock"
      ? ["Quarantine", "Write off"]
      : device.status === "Quarantined"
        ? ["Release after inspection", "Write off"]
        : device.status === "Written Off"
          ? ["Recover"]
          : [];
  return (
    <FormDialog
      title="Authorized stock action"
      onClose={onClose}
      fields={[
        {
          name: "action",
          label: "Adjustment type",
          type: "select",
          options: actions.map((value) => ({ value, label: value })),
          required: true,
        },
        {
          name: "date",
          label: "Adjustment date",
          type: "date",
          required: true,
        },
        {
          name: "reason",
          label: "Inspection result / reason",
          type: "textarea",
          required: true,
        },
      ]}
      initial={{ action: actions[0], date: today() }}
      onSubmit={(v) =>
        !!run({
          type: "adjust",
          deviceId: device.id,
          action: v.action as Extract<Command, { type: "adjust" }>["action"],
          date: v.date,
          reason: v.reason,
        }) || false
      }
    >
      <div className="notice" style={{ marginTop: 16 }}>
        <ShieldCheck size={16} />
        <span>
          Owner authorization · {device.imei1}
          <br />
          Current status: {device.status}. Every change is recorded in device
          history.
        </span>
      </div>
      {["In Stock", "Quarantined"].includes(device.status) && (
        <Button
          type="button"
          variant="secondary"
          style={{ marginTop: 14 }}
          onClick={() => setMode("supplier")}
        >
          Return to original supplier instead
        </Button>
      )}
    </FormDialog>
  );
}
export function DeviceDetails({ id }: { id: string }) {
  const { s, user } = useDemo();
  const [action, setAction] = useState(false);
  const d = s.devices.find((x) => x.id === id);
  if (!d) return <PageHead title="Device not found" />;
  const owner = user?.role === "Owner";
  const model = modelFor(s, d.variantId);
  const variant = s.variants.find((v) => v.id === d.variantId)!;
  const linkedSales = s.sales.filter(
    (x) =>
      x.lines.some((l) => l.deviceId === d.id) &&
      user &&
      permittedSale(user, x),
  );
  return (
    <>
      <PageHead
        title="Device details"
        description={`${d.id} · Every event, from stock-in to its current status.`}
        action={
          <>
            {d.status === "In Stock" && (
              <Link className="btn btn-primary" href={`/sales/new/${d.id}`}>
                Sell this device
              </Link>
            )}
            {owner && !["Sold", "Returned to Supplier"].includes(d.status) && (
              <Button variant="secondary" onClick={() => setAction(true)}>
                <ShieldCheck size={15} />
                Stock action
              </Button>
            )}
          </>
        }
      />
      <div className="grid-2">
        <Section
          title={model?.name ?? "Device"}
          subtitle={variantLabel(s, d.variantId)}
          action={<Badge>{d.status}</Badge>}
        >
          <div className="card-body">
            <dl className="detail-grid">
              <div>
                <dt>Internal device ID</dt>
                <dd className="mono">{d.id}</dd>
              </div>
              <div>
                <dt>IMEI 1</dt>
                <dd className="mono">{d.imei1}</dd>
              </div>
              <div>
                <dt>IMEI 2</dt>
                <dd className="mono">{d.imei2 || "—"}</dd>
              </div>
              <div>
                <dt>Serial number</dt>
                <dd>{d.serial || "—"}</dd>
              </div>
              <div>
                <dt>Brand</dt>
                <dd>{s.brands.find((b) => b.id === model?.brandId)?.name}</dd>
              </div>
              <div>
                <dt>Condition</dt>
                <dd>{d.condition}</dd>
              </div>
              <div>
                <dt>Storage / RAM</dt>
                <dd>
                  {variant.storage} {variant.ram}
                </dd>
              </div>
              <div>
                <dt>Color / region</dt>
                <dd>
                  {variant.color} · {variant.region}
                </dd>
              </div>
              <div>
                <dt>Warranty</dt>
                <dd>{d.warranty || "Not specified"}</dd>
              </div>
              <div>
                <dt>Model code</dt>
                <dd>{variant.code || "—"}</dd>
              </div>
              <div>
                <dt>Other attributes</dt>
                <dd>{variant.attributes || "—"}</dd>
              </div>
              <div>
                <dt>Target price</dt>
                <dd>
                  {d.targetPrice === undefined
                    ? "Not recorded"
                    : money(d.targetPrice)}
                </dd>
              </div>
              <div>
                <dt>Received</dt>
                <dd>
                  {dateLabel(d.acquired)} · {age(d.acquired)} days
                </dd>
              </div>
              {owner && (
                <>
                  <div>
                    <dt>Supplier</dt>
                    <dd>
                      <Link
                        className="link"
                        href={`/suppliers/${d.supplierId}`}
                      >
                        {s.suppliers.find((x) => x.id === d.supplierId)?.name}
                      </Link>
                    </dd>
                  </div>
                  <div>
                    <dt>Purchase</dt>
                    <dd>
                      <Link
                        className="link"
                        href={`/inventory/purchases/${d.purchaseId}`}
                      >
                        {d.purchaseId}
                      </Link>
                    </dd>
                  </div>
                  <div>
                    <dt>Acquisition cost</dt>
                    <dd>{money(d.cost)}</dd>
                  </div>
                  <div>
                    <dt>Internal notes</dt>
                    <dd>{d.notes || "—"}</dd>
                  </div>
                </>
              )}
            </dl>
          </div>
        </Section>
        <Section
          title="Device timeline"
          subtitle="Identity and history stay with this exact IMEI"
        >
          <div className="timeline">
            {s.events
              .filter((e) => e.deviceId === d.id)
              .map((e) => (
                <div key={e.id} className="timeline-item">
                  <h3>{e.title}</h3>
                  <p>
                    {dateLabel(e.date)} · {e.reference}
                  </p>
                  <p>{e.notes}</p>
                </div>
              ))}
          </div>
        </Section>
      </div>
      {linkedSales.length > 0 && (
        <div style={{ marginTop: 22 }}>
          <Section title="Linked sales">
            <Table
              rows={linkedSales}
              rowKey={(x) => x.id}
              columns={[
                {
                  label: "Invoice",
                  render: (x) => (
                    <Link className="link" href={`/sales/${x.id}`}>
                      {x.id}
                    </Link>
                  ),
                },
                { label: "Date", render: (x) => dateLabel(x.date) },
                {
                  label: "Selling price",
                  render: (x) =>
                    money(
                      x.lines.find((l) => l.deviceId === d.id)!.price -
                        x.lines.find((l) => l.deviceId === d.id)!.discount,
                    ),
                },
                ...(owner
                  ? [
                      {
                        label: "Gross profit at sale",
                        render: (x: (typeof linkedSales)[number]) => {
                          const l = x.lines.find((l) => l.deviceId === d.id)!;
                          return money(l.price - l.discount - l.cost);
                        },
                      },
                    ]
                  : []),
                { label: "Status", render: (x) => <Badge>{x.status}</Badge> },
              ]}
            />
          </Section>
        </div>
      )}
      {action && <DeviceActions device={d} onClose={() => setAction(false)} />}
    </>
  );
}

export default function Inventory({
  modelId,
  mode,
}: {
  modelId?: string;
  mode?: string;
}) {
  const { s, user } = useDemo();
  const owner = user?.role === "Owner";
  const [tab, setTab] = useState(
    mode === "verification"
      ? "Stock verification"
      : mode === "adjustments"
        ? "Adjustments"
        : "All devices",
  );
  const activeTab =
    owner || ["Stock overview", "All devices"].includes(tab)
      ? tab
      : "All devices";
  const sections = useSectionVisibility(
    "inventory",
    owner
      ? sectionGroups.inventory
      : sectionGroups.inventory.filter((item) =>
          ["stock-overview", "all-devices"].includes(item.id),
        ),
    activeTab,
    inventoryDefaults,
  );
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("In Stock");
  const [supplier, setSupplier] = useState("");
  const [variant, setVariant] = useState("");
  const [region, setRegion] = useState("");
  const [storage, setStorage] = useState("");
  const [color, setColor] = useState("");
  const [brand, setBrand] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [scanned, setScanned] = useState("");
  const model = s.models.find((m) => m.id === modelId);
  const devices = s.devices.filter((d) => {
    const v = s.variants.find((v) => v.id === d.variantId)!;
    const m = modelFor(s, d.variantId);
    return (
      (!modelId || m?.id === modelId) &&
      (!status || d.status === status) &&
      (!supplier || d.supplierId === supplier) &&
      (!variant || d.variantId === variant) &&
      (!region || v.region === region) &&
      (!storage || v.storage === storage) &&
      (!color || v.color === color) &&
      (!brand || m?.brandId === brand) &&
      (!from || d.acquired >= from) &&
      (!to || d.acquired <= to) &&
      `${deviceLabel(s, d)} ${s.brands.find((b) => b.id === m?.brandId)?.name} ${d.imei1} ${d.imei2} ${owner ? s.suppliers.find((x) => x.id === d.supplierId)?.name : ""}`
        .toLowerCase()
        .includes(search.toLowerCase())
    );
  });
  const counts = s.models
    .map((m) => ({
      ...m,
      devices: devices.filter((d) => modelFor(s, d.variantId)?.id === m.id),
    }))
    .filter((m) => m.devices.length > 0);
  const available = s.devices.filter(
    (d) =>
      d.status === "In Stock" &&
      (!modelId || modelFor(s, d.variantId)?.id === modelId),
  );
  const columns: Column<Device>[] = [
    {
      label: "Target price",
      render: (d) =>
        d.targetPrice === undefined ? "Not recorded" : money(d.targetPrice),
    },
    {
      label: "Device / product",
      render: (d) => (
        <>
          <Link className="link" href={`/inventory/devices/${d.id}`}>
            {modelFor(s, d.variantId)?.name}
          </Link>
          <small>{variantLabel(s, d.variantId)}</small>
        </>
      ),
    },
    {
      label: "IMEI / ID",
      render: (d) => (
        <>
          <Link className="link mono" href={`/inventory/devices/${d.id}`}>
            {d.imei1}
          </Link>
          <small className="mono">{d.id}</small>
        </>
      ),
    },
    ...(owner
      ? [
          {
            label: "Supplier",
            render: (d: Device) => (
              <Link className="link" href={`/suppliers/${d.supplierId}`}>
                {s.suppliers.find((x) => x.id === d.supplierId)?.name}
              </Link>
            ),
          },
          {
            label: "Acquisition cost",
            sort: (d: Device) => d.cost,
            render: (d: Device) => money(d.cost),
          },
        ]
      : []),
    {
      label: "Received / age",
      render: (d) => (
        <>
          {dateLabel(d.acquired)}
          <small>{age(d.acquired)} days</small>
        </>
      ),
    },
    { label: "Status", render: (d) => <Badge>{d.status}</Badge> },
    {
      label: "Action",
      render: (d) =>
        d.status === "In Stock" ? (
          <Link href={`/sales/new/${d.id}`} className="btn btn-secondary">
            Sell
          </Link>
        ) : (
          <Link href={`/inventory/devices/${d.id}`} className="link">
            Details
          </Link>
        ),
    },
  ];
  const tokens = [...new Set(scanned.split(/[\s,;]+/).filter(Boolean))];
  const expected = s.devices.filter((d) => d.status === "In Stock");
  const matched = expected.filter(
    (d) => tokens.includes(d.imei1) || (!!d.imei2 && tokens.includes(d.imei2)),
  );
  const missing = expected.filter((d) => !matched.some((m) => m.id === d.id));
  const unexpected = tokens.filter(
    (t) => !expected.some((d) => d.imei1 === t || d.imei2 === t),
  );
  if (modelId && !model) return <PageHead title="Stock model not found" />;
  return (
    <>
      <PageHead
        title={model ? `${model.name} stock` : "Inventory"}
        description={
          model
            ? "Explore the supplier and variant breakdown, then open an exact device."
            : "Know what’s on your shelves, down to the individual IMEI."
        }
        action={
          <>
            {(owner || can(user, "purchase")) && (
              <>
                <Link className="btn btn-secondary" href="/inventory/purchases">
                  Purchase history
                </Link>
                <Link
                  className="btn btn-primary"
                  href="/inventory/purchases/new"
                >
                  <Plus size={15} />
                  New purchase
                </Link>
              </>
            )}
          </>
        }
      />
      <div className="stats-grid">
        <Stat
          label="Available devices"
          value={available.length}
          icon={<Package size={17} />}
          detail={
            model
              ? `${new Set(available.map((d) => d.supplierId)).size} suppliers · ${new Set(available.map((d) => d.variantId)).size} variants`
              : "Current saleable stock"
          }
        />
        {owner ? (
          <Stat
            label="Available stock cost"
            value={money(available.reduce((a, d) => a + d.cost, 0))}
            icon={<WalletIcon />}
            detail="Actual acquisition costs"
            color="green"
          />
        ) : (
          <Stat
            label="Available models"
            value={
              new Set(available.map((d) => modelFor(s, d.variantId)?.id)).size
            }
            icon={<Smartphone size={17} />}
            detail="Ready to sell"
            color="green"
          />
        )}
        <Stat
          label="Quarantined devices"
          value={
            s.devices.filter(
              (d) =>
                d.status === "Quarantined" &&
                (!modelId || modelFor(s, d.variantId)?.id === modelId),
            ).length
          }
          icon={<ShieldCheck size={17} />}
          detail="Inspection required before sale"
          color="amber"
        />
      </div>
      {!model && (
        <SectionNavigation sections={sections}>
          <Tabs
            items={sections.visibleItems}
            idPrefix={sections.idPrefix}
            value={activeTab}
            onChange={setTab}
          />
        </SectionNavigation>
      )}
      <div {...(!model ? sections.panelProps : {})}>
        {activeTab === "Stock verification" && owner ? (
          <div className="stack">
            <Section
              title="Physical stock verification"
              subtitle="Scan or paste IMEIs. This check never changes inventory."
            >
              <div className="card-body">
                <Field
                  label="Scanned IMEIs"
                  hint="One IMEI per line. Keyboard barcode scanners are supported."
                >
                  <textarea
                    rows={6}
                    value={scanned}
                    onChange={(e) => setScanned(e.target.value)}
                    placeholder="Scan IMEIs here…"
                  />
                </Field>
                <div className="grid-3" style={{ marginTop: 20 }}>
                  <div className="notice">
                    {expected.length} expected devices
                  </div>
                  <div className="notice">{matched.length} devices matched</div>
                  <div className="notice warning">
                    {missing.length} missing · {unexpected.length} unexpected
                    scans
                  </div>
                </div>
              </div>
            </Section>
            {tokens.length > 0 && (
              <div className="grid-2">
                <Section title="Missing devices">
                  <Table
                    rows={missing}
                    rowKey={(d) => d.id}
                    columns={[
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
                        label: "Product",
                        render: (d) => modelFor(s, d.variantId)?.name,
                      },
                    ]}
                  />
                </Section>
                <Section title="Unexpected scans">
                  {unexpected.length ? (
                    unexpected.map((t) => (
                      <div className="list-row" key={t}>
                        <strong className="mono">{t}</strong>
                        <span>
                          {s.devices.find((d) => d.imei1 === t || d.imei2 === t)
                            ?.status ?? "Not registered"}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="empty">No unexpected scans</div>
                  )}
                </Section>
              </div>
            )}
          </div>
        ) : activeTab === "Adjustments" && owner ? (
          <Section
            title="Adjustment history"
            subtitle="Open a device to quarantine, inspect, release, recover or write off stock"
          >
            <Table
              rows={[...s.adjustments].reverse()}
              rowKey={(a) => a.id}
              columns={[
                { label: "Reference", render: (a) => a.id },
                {
                  label: "Device",
                  render: (a) => (
                    <Link
                      className="link"
                      href={`/inventory/devices/${a.deviceId}`}
                    >
                      {s.devices.find((d) => d.id === a.deviceId)?.imei1}
                    </Link>
                  ),
                },
                { label: "Action", render: (a) => a.type },
                { label: "Date", render: (a) => dateLabel(a.date) },
                { label: "Reason", render: (a) => a.reason },
                { label: "From → to", render: (a) => `${a.from} → ${a.to}` },
              ]}
            />
          </Section>
        ) : (
          <>
            <Card>
              <Toolbar
                search={search}
                onSearch={setSearch}
                placeholder="Search model, brand, variant or IMEI..."
                onExport={() =>
                  csv(
                    "inventory",
                    [
                      "Device",
                      "Model",
                      "Variant",
                      "IMEI 1",
                      "IMEI 2",
                      "Status",
                      "Target price BDT",
                      ...(owner ? ["Supplier", "Cost BDT"] : []),
                    ],
                    devices.map((d) => [
                      d.id,
                      modelFor(s, d.variantId)?.name ?? "",
                      variantLabel(s, d.variantId),
                      d.imei1,
                      d.imei2,
                      d.status,
                      d.targetPrice === undefined ? "" : d.targetPrice / 100,
                      ...(owner
                        ? [
                            s.suppliers.find((x) => x.id === d.supplierId)
                              ?.name ?? "",
                            d.cost / 100,
                          ]
                        : []),
                    ]),
                  )
                }
              />
              <div className="filter-bar">
                <FilterLabel />
                <Select
                  label="All statuses"
                  value={status}
                  onChange={setStatus}
                  options={(owner
                    ? [
                        "In Stock",
                        "Sold",
                        "Quarantined",
                        "Returned to Supplier",
                        "Written Off",
                      ]
                    : ["In Stock", "Sold", "Quarantined"]
                  ).map((value) => ({ value, label: value }))}
                />
                {owner && (
                  <Select
                    label="All suppliers"
                    value={supplier}
                    onChange={setSupplier}
                    options={s.suppliers.map((x) => ({
                      value: x.id,
                      label: x.name,
                    }))}
                  />
                )}
                <Select
                  label="All brands"
                  value={brand}
                  onChange={setBrand}
                  options={s.brands.map((b) => ({
                    value: b.id,
                    label: b.name,
                  }))}
                />
                {(["Region", "Storage", "Color"] as const).map((label, i) => (
                  <Select
                    key={label}
                    label={`All ${label.toLowerCase()}s`}
                    value={[region, storage, color][i]}
                    onChange={[setRegion, setStorage, setColor][i]}
                    options={attributeValues(s, label).map((value) => ({
                      value,
                      label: value,
                    }))}
                  />
                ))}
                {model && (
                  <Select
                    label="All variants"
                    value={variant}
                    onChange={setVariant}
                    options={s.variants
                      .filter((v) => v.modelId === model.id)
                      .map((v) => ({
                        value: v.id,
                        label: variantLabel(s, v.id),
                      }))}
                  />
                )}
                <DatePicker
                  aria-label="Stock received from"

                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
                <DatePicker
                  aria-label="Stock received to"

                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </div>
              {model || activeTab === "All devices" ? (
                <Table rows={devices} columns={columns} rowKey={(d) => d.id} />
              ) : (
                <Table
                  rows={counts}
                  rowKey={(m) => m.id}
                  columns={[
                    {
                      label: "Product model",
                      sort: (m) => m.name,
                      render: (m) => (
                        <div className="product-cell">
                          <div className="device-mark">
                            <Smartphone size={24} strokeWidth={1.3} />
                          </div>
                          <div>
                            <Link
                              className="link"
                              href={`/inventory/models/${m.id}`}
                            >
                              {m.name}
                            </Link>
                            <small>
                              {s.brands.find((b) => b.id === m.brandId)?.name}
                            </small>
                          </div>
                        </div>
                      ),
                    },
                    {
                      label: "Matching units",
                      sort: (m) => m.devices.length,
                      render: (m) => (
                        <strong>{m.devices.length} devices</strong>
                      ),
                    },
                    ...(owner
                      ? [
                          {
                            label: "Suppliers",
                            render: (m: (typeof counts)[number]) =>
                              `${new Set(m.devices.map((d) => d.supplierId)).size} suppliers`,
                          },
                        ]
                      : []),
                    {
                      label: "Variants",
                      render: (m) =>
                        `${new Set(m.devices.map((d) => d.variantId)).size} variants`,
                    },
                    ...(owner
                      ? [
                          {
                            label: "Stock value",
                            render: (m: (typeof counts)[number]) =>
                              money(m.devices.reduce((a, d) => a + d.cost, 0)),
                          },
                        ]
                      : []),
                    {
                      label: "Status",
                      render: (m) => (
                        <Badge>
                          {m.devices.length <= s.settings.lowStock
                            ? "Low stock"
                            : "Available"}
                        </Badge>
                      ),
                    },
                    {
                      label: "Action",
                      render: (m) => (
                        <Link
                          href={`/inventory/models/${m.id}`}
                          className="btn btn-secondary"
                        >
                          View devices
                        </Link>
                      ),
                    },
                  ]}
                />
              )}
            </Card>
            {model && (
              <div className="grid-2" style={{ marginTop: 22 }}>
                {owner && (
                  <Section
                    title="Supplier breakdown"
                    subtitle="Click to show only this supplier’s matching devices"
                  >
                    {s.suppliers
                      .filter((x) => devices.some((d) => d.supplierId === x.id))
                      .map((x) => (
                        <button
                          key={x.id}
                          className="list-row"
                          style={{
                            width: "100%",
                            border: 0,
                            background: "white",
                            textAlign: "left",
                          }}
                          onClick={() =>
                            setSupplier(supplier === x.id ? "" : x.id)
                          }
                        >
                          <strong>{x.name}</strong>
                          <Badge>
                            {
                              devices.filter((d) => d.supplierId === x.id)
                                .length
                            }{" "}
                            devices
                          </Badge>
                        </button>
                      ))}
                  </Section>
                )}
                <Section
                  title="Variant breakdown"
                  subtitle="Combine a variant with the supplier filter"
                >
                  {s.variants
                    .filter((v) => v.modelId === model.id)
                    .map((v) => (
                      <button
                        key={v.id}
                        className="list-row"
                        style={{
                          width: "100%",
                          border: 0,
                          background: "white",
                          textAlign: "left",
                        }}
                        onClick={() => setVariant(variant === v.id ? "" : v.id)}
                      >
                        <strong>{variantLabel(s, v.id)}</strong>
                        <Badge>
                          {devices.filter((d) => d.variantId === v.id).length}{" "}
                          devices
                        </Badge>
                      </button>
                    ))}
                </Section>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
function WalletIcon() {
  return <Download size={17} />;
}
