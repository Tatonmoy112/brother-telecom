"use client";
import {
  SectionNavigation,
  useSectionVisibility,
} from "@/components/section-visibility";
import { sectionGroups } from "@/lib/ui-preferences";
import Link from "next/link";
import Image from "next/image";
import { useState } from "react";
import { Boxes, Pencil, Smartphone } from "lucide-react";
import { useDemo } from "@/store/provider";
import { attributeValues, money, uid, variantLabel } from "@/domain/engine";
import type { Brand, Model, Variant } from "@/domain/types";
import {
  AddButton,
  Badge,
  Button,
  Card,
  FormDialog,
  EmptyState,
  PageHead,
  Section,
  Select,
  Table,
  Tabs,
  Toolbar,
  type FormSpec,
} from "@/components/ui";

export function BrandDialog({
  record,
  onClose,
}: {
  record?: Brand;
  onClose: () => void;
}) {
  const { run } = useDemo();
  return (
    <FormDialog
      title={record ? "Edit brand" : "New brand"}
      onClose={onClose}
      fields={[
        { name: "name", label: "Brand name", required: true },
        { name: "active", label: "Active", type: "checkbox" },
      ]}
      initial={record ? { ...record } : { active: true }}
      onSubmit={(v) =>
        !!run({
          type: "brand",
          record: {
            id: record?.id ?? uid("BR"),
            name: v.name,
            active: v.active === "true",
          },
        }) || false
      }
    />
  );
}
export function ModelDialog({
  record,
  onClose,
  onSaved,
}: {
  record?: Model;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const { s, run } = useDemo();
  return (
    <FormDialog
      title={record ? "Edit product model" : "New product model"}
      onClose={onClose}
      fields={[
        {
          name: "brandId",
          label: "Brand",
          required: true,
          type: "select",
          options: s.brands
            .filter((b) => b.active || b.id === record?.brandId)
            .map((b) => ({ value: b.id, label: b.name })),
        },
        { name: "name", label: "Model name", required: true },
        {
          name: "image",
          label: "Product image URL",
          hint: "Optional. Use a trusted image URL.",
        },
        { name: "active", label: "Active model", type: "checkbox" },
        { name: "notes", label: "Description / notes", type: "textarea" },
      ]}
      initial={record ? { ...record } : { active: true }}
      onSubmit={(v) => {
        const id = record?.id ?? uid("MOD");
        if (
          !run({
            type: "model",
            record: {
              id,
              brandId: v.brandId,
              name: v.name ?? "",
              image: v.image ?? "",
              notes: v.notes ?? "",
              active: v.active === "true",
            },
          })
        )
          return false;
        onSaved?.(id);
      }}
    />
  );
}
export function VariantDialog({
  record,
  modelId,
  onClose,
  onSaved,
}: {
  record?: Variant;
  modelId?: string;
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const { s, run } = useDemo();
  const attribute = (name: "Storage" | "Color" | "Region" | "RAM") =>
    attributeValues(s, name).map((value) => ({
      value,
      label: value,
    }));
  const fields: FormSpec[] = [
    {
      name: "modelId",
      label: "Product model",
      type: "select",
      required: true,
      options: s.models
        .filter((m) => m.active || m.id === record?.modelId)
        .map((m) => ({ value: m.id, label: m.name })),
    },
    {
      name: "storage",
      label: "Storage",
      type: "select",
      required: true,
      options: attribute("Storage"),
    },
    {
      name: "color",
      label: "Color",
      type: "select",
      required: true,
      options: attribute("Color"),
    },
    {
      name: "region",
      label: "Market / region",
      type: "select",
      required: true,
      options: attribute("Region"),
    },
    {
      name: "ram",
      label: "RAM (optional)",
      type: "select",
      options: attribute("RAM"),
    },
    { name: "code", label: "Model code" },
    { name: "suggestedPrice", label: "Suggested selling price", type: "money" },
    { name: "active", label: "Active variant", type: "checkbox" },
    {
      name: "attributes",
      label: "Additional attributes",
      type: "textarea",
      hint: "Optional extra specifications, e.g. Connectivity: 5G.",
    },
  ];
  return (
    <FormDialog
      title={record ? "Edit product variant" : "New product variant"}
      fields={fields}
      initial={
        record
          ? { ...record }
          : { modelId: modelId ?? "", active: true, suggestedPrice: 0 }
      }
      onClose={onClose}
      onSubmit={(v) => {
        const id = record?.id ?? uid("VAR");
        if (
          !run({
            type: "variant",
            record: {
              id,
              modelId: v.modelId,
              storage: v.storage ?? "",
              color: v.color ?? "",
              region: v.region ?? "",
              ram: v.ram ?? "",
              code: v.code ?? "",
              suggestedPrice: Number(v.suggestedPrice) || 0,
              active: v.active === "true",
              attributes: v.attributes ?? "",
            },
          })
        )
          return false;
        onSaved?.(id);
      }}
    />
  );
}
export default function Products({ id }: { id?: string }) {
  const { s, user } = useDemo();
  const owner = user?.role === "Owner";
  const [tab, setTab] = useState("Product models");
  const sections = useSectionVisibility(
    "products",
    sectionGroups.products,
    tab,
  );
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [modelEdit, setModelEdit] = useState<Model | "new" | null>(null);
  const [brandEdit, setBrandEdit] = useState<Brand | "new" | null>(null);
  const [variantEdit, setVariantEdit] = useState<Variant | "new" | null>(null);
  const model = s.models.find((m) => m.id === id);
  const list = s.models.filter(
    (m) =>
      (!brand || m.brandId === brand) &&
      (m.active || showInactive) &&
      `${m.name} ${s.brands.find((b) => b.id === m.brandId)?.name}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const available = (modelId: string) =>
    s.devices.filter(
      (d) =>
        d.status === "In Stock" &&
        s.variants.find((v) => v.id === d.variantId)?.modelId === modelId,
    );
  if (id && !model) return <PageHead title="Product not found" />;
  return (
    <>
      <PageHead
        title={model?.name ?? "Products"}
        description={
          model
            ? `${s.brands.find((b) => b.id === model.brandId)?.name} · Reusable variants, individual devices.`
            : "Build your catalog once. Reuse it with every purchase."
        }
        action={
          owner &&
          (model ? (
            <>
              <Button variant="secondary" onClick={() => setModelEdit(model)}>
                <Pencil size={14} />
                Edit model
              </Button>
              <AddButton onClick={() => setVariantEdit("new")}>
                Add variant
              </AddButton>
            </>
          ) : (
            <AddButton
              onClick={() =>
                tab === "Brands"
                  ? setBrandEdit("new")
                  : tab === "Variants"
                    ? setVariantEdit("new")
                    : setModelEdit("new")
              }
            >
              {tab === "Brands"
                ? "New brand"
                : tab === "Variants"
                  ? "New variant"
                  : "New model"}
            </AddButton>
          ))
        }
      />
      {model ? (
        <div className="stack">
          <div className="stats-grid">
            <Card className="stat">
              <div className="stat-top">
                Available units <Boxes size={18} />
              </div>
              <strong>{available(model.id).length}</strong>
              <div className="stat-detail">
                Across {s.variants.filter((v) => v.modelId === model.id).length}{" "}
                variants
              </div>
            </Card>
            {owner && (
              <Card className="stat">
                <div className="stat-top">Current stock value</div>
                <strong>
                  {money(available(model.id).reduce((a, d) => a + d.cost, 0))}
                </strong>
                <div className="stat-detail">
                  Actual device acquisition costs
                </div>
              </Card>
            )}
            <Card className="stat">
              <div className="stat-top">Units sold (net returns)</div>
              <strong>
                {
                  s.devices.filter(
                    (d) =>
                      s.variants.find((v) => v.id === d.variantId)?.modelId ===
                        model.id && d.status === "Sold",
                  ).length
                }
              </strong>
              <div className="stat-detail">
                <Link className="link" href={`/inventory/models/${model.id}`}>
                  Open inventory breakdown
                </Link>
              </div>
            </Card>
          </div>
          <Section title="Product information">
            <div className="card-body">
              <p>{model.notes || "No additional notes."}</p>
              <div style={{ marginTop: 12 }}>
                <Badge>{model.active ? "Active" : "Inactive"}</Badge>
              </div>
            </div>
          </Section>
          <Section
            title="Variant combinations"
            subtitle="Only actual combinations are created"
          >
            <Table
              rows={s.variants.filter((v) => v.modelId === model.id)}
              rowKey={(v) => v.id}
              columns={[
                {
                  label: "Variant",
                  render: (v) => <strong>{variantLabel(s, v.id)}</strong>,
                },
                {
                  label: "Code / attributes",
                  render: (v) => (
                    <>
                      {v.code || "—"}
                      <small>{v.attributes}</small>
                    </>
                  ),
                },
                {
                  label: "Suggested price",
                  render: (v) => money(v.suggestedPrice),
                },
                {
                  label: "Available",
                  render: (v) =>
                    s.devices.filter(
                      (d) => d.variantId === v.id && d.status === "In Stock",
                    ).length,
                },
                {
                  label: "Status",
                  render: (v) => (
                    <Badge>{v.active ? "Active" : "Inactive"}</Badge>
                  ),
                },
                {
                  label: "Actions",
                  render: (v) =>
                    owner ? (
                      <Button
                        variant="ghost"
                        onClick={() => setVariantEdit(v)}
                        aria-label={`Edit ${variantLabel(s, v.id)}`}
                      >
                        <Pencil size={14} />
                      </Button>
                    ) : (
                      "—"
                    ),
                },
              ]}
            />
          </Section>
        </div>
      ) : (
        <>
          <SectionNavigation sections={sections}>
            <Tabs
              items={sections.visibleItems}
              idPrefix={sections.idPrefix}
              value={tab}
              onChange={(v) => {
                setTab(v);
                setSearch("");
              }}
            />
          </SectionNavigation>
          <div {...sections.panelProps}>
            <Toolbar
              search={search}
              onSearch={setSearch}
              placeholder="Search catalog..."
            >
              <Select
                label="All brands"
                value={brand}
                onChange={setBrand}
                options={s.brands.map((b) => ({ value: b.id, label: b.name }))}
              />
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 11,
                  color: "#8b96a8",
                }}
              >
                <input
                  type="checkbox"
                  checked={showInactive}
                  onChange={(e) => setShowInactive(e.target.checked)}
                />
                Show inactive
              </label>
            </Toolbar>
            {tab === "Product models" && (
              <div className="product-grid" style={{ marginTop: 20 }}>
                {list.map((m) => (
                  <Card className="product-card" key={m.id}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "start",
                        justifyContent: "space-between",
                      }}
                    >
                      <div className="device-mark">
                        {m.image ? (
                          <Image
                            src={m.image}
                            alt={m.name}
                            width={52}
                            height={63}
                            unoptimized
                            style={{ objectFit: "contain" }}
                          />
                        ) : (
                          <Smartphone size={32} strokeWidth={1.3} />
                        )}
                      </div>
                      <Badge>{m.active ? "Active" : "Inactive"}</Badge>
                    </div>
                    <h3>
                      <Link href={`/products/${m.id}`} className="link">
                        {m.name}
                      </Link>
                    </h3>
                    <p>
                      {s.brands.find((b) => b.id === m.brandId)?.name} ·{" "}
                      {s.variants.filter((v) => v.modelId === m.id).length}{" "}
                      variants
                    </p>
                    <div className="product-footer">
                      <div>
                        <strong>{available(m.id).length}</strong>
                        <span
                          style={{
                            color: "#9aa6b7",
                            fontSize: 10,
                            marginLeft: 6,
                          }}
                        >
                          available
                        </span>
                      </div>
                      <Link
                        href={`/products/${m.id}`}
                        className="btn btn-secondary"
                      >
                        View product
                      </Link>
                    </div>
                  </Card>
                ))}
                {!list.length && (
                  <Card className="catalog-empty">
                    <EmptyState
                      title={
                        s.models.length
                          ? "No matching products"
                          : "No products yet"
                      }
                      description={
                        s.models.length
                          ? "Try another search or change your filters."
                          : owner
                            ? "Create your catalog or enter product details with your first purchase."
                            : "Products will appear here after the catalog is created or stock is received."
                      }
                      action={
                        s.models.length ? (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              setSearch("");
                              setBrand("");
                              setShowInactive(true);
                            }}
                          >
                            Clear filters
                          </Button>
                        ) : owner ? (
                          <>
                            <Button
                              variant="secondary"
                              onClick={() =>
                                s.brands.some((b) => b.active)
                                  ? setModelEdit("new")
                                  : setBrandEdit("new")
                              }
                            >
                              {s.brands.some((b) => b.active)
                                ? "New model"
                                : "New brand"}
                            </Button>
                            <Link
                              className="btn btn-primary"
                              href="/inventory/purchases/new"
                            >
                              New purchase
                            </Link>
                          </>
                        ) : undefined
                      }
                    />
                  </Card>
                )}
              </div>
            )}
            {tab === "Brands" && (
              <Card>
                <Table
                  rows={s.brands.filter(
                    (b) =>
                      (showInactive || b.active) &&
                      b.name.toLowerCase().includes(search.toLowerCase()),
                  )}
                  rowKey={(b) => b.id}
                  columns={[
                    {
                      label: "Brand name",
                      sort: (b) => b.name,
                      render: (b) => <strong>{b.name}</strong>,
                    },
                    {
                      label: "Product models",
                      render: (b) => (
                        <button
                          className="link"
                          onClick={() => {
                            setBrand(b.id);
                            setTab("Product models");
                          }}
                        >
                          {s.models.filter((m) => m.brandId === b.id).length}{" "}
                          models
                        </button>
                      ),
                    },
                    {
                      label: "Status",
                      render: (b) => (
                        <Badge>{b.active ? "Active" : "Inactive"}</Badge>
                      ),
                    },
                    {
                      label: "Actions",
                      render: (b) =>
                        owner ? (
                          <Button
                            variant="ghost"
                            onClick={() => setBrandEdit(b)}
                          >
                            <Pencil size={14} />
                            Edit
                          </Button>
                        ) : (
                          "—"
                        ),
                    },
                  ]}
                />
              </Card>
            )}
            {tab === "Variants" && (
              <Card>
                <Table
                  rows={s.variants.filter(
                    (v) =>
                      (showInactive || v.active) &&
                      (!brand ||
                        s.models.find((m) => m.id === v.modelId)?.brandId ===
                          brand) &&
                      `${s.models.find((m) => m.id === v.modelId)?.name} ${variantLabel(s, v.id)}`
                        .toLowerCase()
                        .includes(search.toLowerCase()),
                  )}
                  rowKey={(v) => v.id}
                  columns={[
                    {
                      label: "Model / variant",
                      render: (v) => (
                        <>
                          <Link
                            href={`/products/${v.modelId}`}
                            className="link"
                          >
                            {s.models.find((m) => m.id === v.modelId)?.name}
                          </Link>
                          <small>{variantLabel(s, v.id)}</small>
                        </>
                      ),
                    },
                    {
                      label: "Suggested selling price",
                      render: (v) => money(v.suggestedPrice),
                    },
                    {
                      label: "Status",
                      render: (v) => (
                        <Badge>{v.active ? "Active" : "Inactive"}</Badge>
                      ),
                    },
                    {
                      label: "Actions",
                      render: (v) =>
                        owner ? (
                          <Button
                            variant="ghost"
                            onClick={() => setVariantEdit(v)}
                          >
                            <Pencil size={14} />
                            Edit
                          </Button>
                        ) : (
                          "—"
                        ),
                    },
                  ]}
                />
              </Card>
            )}
          </div>
        </>
      )}
      {modelEdit && (
        <ModelDialog
          record={modelEdit === "new" ? undefined : modelEdit}
          onClose={() => setModelEdit(null)}
        />
      )}
      {brandEdit && (
        <BrandDialog
          record={brandEdit === "new" ? undefined : brandEdit}
          onClose={() => setBrandEdit(null)}
        />
      )}
      {variantEdit && (
        <VariantDialog
          record={variantEdit === "new" ? undefined : variantEdit}
          modelId={model?.id}
          onClose={() => setVariantEdit(null)}
        />
      )}
    </>
  );
}
