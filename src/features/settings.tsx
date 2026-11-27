"use client";
import {
  SectionNavigation,
  SettingsSections,
  useSectionVisibility,
} from "@/components/section-visibility";
import { sectionGroups } from "@/lib/ui-preferences";
import { useEffect, useState } from "react";
import Image from "next/image";
import { RotateCcw, Save } from "lucide-react";
import toast from "react-hot-toast";
import { useDemo } from "@/store/provider";
import { dateLabel, uid } from "@/domain/engine";
import type {
  Method,
  Settings as BusinessSettings,
  User,
} from "@/domain/types";
import {
  AddButton,
  Badge,
  Button,
  Confirm,
  Field,
  FormDialog,
  PageHead,
  HorizontalScroll,
  Section,
  Table,
  Toolbar,
} from "@/components/ui";
import { csv } from "@/lib/export";

const auditActionLabels: Record<string, string> = {
  purchase: "Purchase posted",
  pay: "Supplier payment",
  sale: "Sale completed",
  customer: "Customer saved",
  collectCustomer: "Customer collection",
  customerReturn: "Customer return",
  supplierReturn: "Supplier return",
  adjust: "Stock adjustment",
  cancelSale: "Sale cancelled",
  amendPurchase: "Purchase corrected",
  supplier: "Supplier saved",
  brand: "Brand saved",
  model: "Model saved",
  variant: "Variant saved",
  settings: "Settings updated",
  user: "User updated",
};
const auditAction = (action: string) => auditActionLabels[action] ?? action;

export default function Settings() {
  const { s, run, reset } = useDemo();
  const [tab, setTab] = useState("Business details");
  const [form, setForm] = useState<BusinessSettings>(s.settings);
  const [resetOpen, setResetOpen] = useState(false);
  const [editUser, setEditUser] = useState<User | "new" | null>(null);
  const [search, setSearch] = useState("");
  const [newAttribute, setNewAttribute] = useState("");
  useEffect(() => setForm(s.settings), [s.settings]);
  const update = <K extends keyof BusinessSettings>(
    k: K,
    v: BusinessSettings[K],
  ) => setForm({ ...form, [k]: v });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    run({ type: "settings", record: form });
  };
  function logo(file?: File) {
    if (!file) return;
    if (
      !["image/png", "image/jpeg"].includes(file.type) ||
      file.size > 350000
    ) {
      toast.error("Choose a PNG or JPEG logo smaller than 350 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => update("logo", String(reader.result));
    reader.readAsDataURL(file);
  }
  const sections = useSectionVisibility(
    "settings",
    sectionGroups.settings,
    tab,
  );
  const audits = [...s.audit]
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((a) =>
      `${auditAction(a.action)} ${a.action} ${a.reference} ${a.reason} ${s.users.find((u) => u.id === a.actor)?.name}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    );
  return (
    <>
      <PageHead
        title="Settings"
        description="Make the workspace fit your shop, your invoices and your team."
      />
      <div className="settings-layout">
        <SectionNavigation sections={sections} vertical>
          <HorizontalScroll
            className="settings-nav no-print"
            label="Settings sections"
          >
            <SettingsSections
              sections={sections}
              value={tab}
              onChange={setTab}
            />
          </HorizontalScroll>
        </SectionNavigation>
        <div {...sections.panelProps}>
          {[
            "Business details",
            "Invoice & payments",
            "Inventory & attributes",
          ].includes(tab) && (
            <form onSubmit={save}>
              <Section
                title={tab}
                subtitle="Changes apply throughout your workspace."
              >
                <div className="card-body">
                  {tab === "Business details" && (
                    <div className="form-grid">
                      <Field label="Business name *">
                        <input
                          required
                          value={form.name}
                          onChange={(e) => update("name", e.target.value)}
                        />
                      </Field>
                      <Field label="Contact number">
                        <input
                          type="tel"
                          value={form.phone}
                          onChange={(e) => update("phone", e.target.value)}
                        />
                      </Field>
                      <Field label="Shop address" className="span-2">
                        <textarea
                          value={form.address}
                          onChange={(e) => update("address", e.target.value)}
                        />
                      </Field>
                      <Field label="Currency">
                        <input value="BDT (Bangladeshi taka)" disabled />
                      </Field>
                      <Field label="Timezone">
                        <input value="Asia/Dhaka" disabled />
                      </Field>
                      <Field
                        label="Shop logo"
                        className="span-2"
                        hint="PNG or JPEG, up to 350 KB. Included on new invoices."
                      >
                        <input
                          aria-label="Upload shop logo"
                          type="file"
                          accept="image/png,image/jpeg"
                          onChange={(e) => logo(e.target.files?.[0])}
                        />
                        {form.logo && (
                          <div>
                            <Image
                              width={160}
                              height={80}
                              unoptimized
                              src={form.logo}
                              alt="Shop logo preview"
                              style={{
                                maxWidth: 160,
                                maxHeight: 80,
                                marginTop: 10,
                              }}
                            />
                            <Button
                              variant="ghost"
                              type="button"
                              onClick={() => update("logo", "")}
                            >
                              Remove logo
                            </Button>
                          </div>
                        )}
                      </Field>
                    </div>
                  )}
                  {tab === "Invoice & payments" && (
                    <div className="form-grid">
                      <Field label="Invoice prefix *">
                        <input
                          required
                          value={form.invoicePrefix}
                          onChange={(e) =>
                            update("invoicePrefix", e.target.value)
                          }
                        />
                      </Field>
                      <Field label="Next invoice sequence *">
                        <input
                          type="number"
                          min={1}
                          step={1}
                          required
                          value={form.invoiceSequence}
                          onChange={(e) =>
                            update("invoiceSequence", Number(e.target.value))
                          }
                        />
                      </Field>
                      <Field
                        label="Accepted payment methods"
                        className="span-2"
                      >
                        {(
                          ["Cash", "Bank transfer", "Mobile wallet"] as Method[]
                        ).map((m) => (
                          <span
                            key={m}
                            style={{
                              display: "flex",
                              gap: 10,
                              alignItems: "center",
                              marginTop: 6,
                              fontSize: 12,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={form.paymentMethods.includes(m)}
                              onChange={(e) =>
                                update(
                                  "paymentMethods",
                                  e.target.checked
                                    ? [...form.paymentMethods, m]
                                    : form.paymentMethods.filter(
                                        (x) => x !== m,
                                      ),
                                )
                              }
                            />
                            {m}
                          </span>
                        ))}
                      </Field>
                      <Field
                        label="Supplier advances"
                        className="span-2"
                        hint="Off by default. When enabled, overpayments create a separately identified supplier advance balance."
                      >
                        <span
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 9,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={form.allowAdvances}
                            onChange={(e) =>
                              update("allowAdvances", e.target.checked)
                            }
                          />
                          Allow owner-authorized supplier advances
                        </span>
                      </Field>
                      <Field label="Warranty text" className="span-2">
                        <textarea
                          value={form.warranty}
                          onChange={(e) => update("warranty", e.target.value)}
                        />
                      </Field>
                      <Field label="Invoice / return terms" className="span-2">
                        <textarea
                          value={form.terms}
                          onChange={(e) => update("terms", e.target.value)}
                        />
                      </Field>
                      <div className="notice span-2">
                        Existing invoices preserve their original shop details
                        and terms. Changes affect newly posted invoices.
                      </div>
                    </div>
                  )}
                  {tab === "Inventory & attributes" && (
                    <div className="stack">
                      <div className="form-grid">
                        <Field label="Low-stock threshold (devices)">
                          <input
                            required
                            type="number"
                            min={0}
                            value={form.lowStock}
                            onChange={(e) =>
                              update("lowStock", Number(e.target.value))
                            }
                          />
                        </Field>
                        <Field
                          label="Aging band boundaries (days)"
                          hint="Three increasing boundaries, separated by commas."
                        >
                          <input
                            required
                            defaultValue={form.aging.join(", ")}
                            onBlur={(e) =>
                              update(
                                "aging",
                                e.target.value
                                  .split(",")
                                  .map((v) => Number(v.trim())),
                              )
                            }
                          />
                        </Field>
                      </div>
                      <h3>Configurable variant attributes</h3>
                      <div className="form-grid">
                        {Object.entries(form.attributes).map(
                          ([name, values]) => (
                            <Field
                              label={name}
                              key={name}
                              hint="Separate choices with commas. Historical values are retained on existing variants."
                            >
                              <textarea
                                defaultValue={values.join(", ")}
                                onBlur={(e) =>
                                  update("attributes", {
                                    ...form.attributes,
                                    [name]: [
                                      ...new Set(
                                        e.target.value
                                          .split(",")
                                          .map((x) => x.trim())
                                          .filter(Boolean),
                                      ),
                                    ],
                                  })
                                }
                              />
                            </Field>
                          ),
                        )}
                      </div>
                      <div style={{ display: "flex", gap: 10 }}>
                        <input
                          aria-label="New attribute name"
                          placeholder="Additional attribute name, e.g. Connectivity"
                          value={newAttribute}
                          onChange={(e) => setNewAttribute(e.target.value)}
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            const name = newAttribute.trim();
                            if (name && !(name in form.attributes)) {
                              update("attributes", {
                                ...form.attributes,
                                [name]: [],
                              });
                              setNewAttribute("");
                            }
                          }}
                        >
                          Add attribute
                        </Button>
                      </div>
                    </div>
                  )}
                  <div className="form-footer">
                    <Button type="submit">
                      <Save size={15} />
                      Save settings
                    </Button>
                  </div>
                </div>
              </Section>
            </form>
          )}
          {tab === "Users & permissions" && (
            <Section
              title="Users & permissions"
              subtitle="Owner authorizes sensitive operations. Staff see only their permitted sales."
              action={
                <AddButton onClick={() => setEditUser("new")}>
                  New user
                </AddButton>
              }
            >
              <Table
                rows={s.users}
                rowKey={(u) => u.id}
                columns={[
                  { label: "Name", render: (u) => <strong>{u.name}</strong> },
                  { label: "Role", render: (u) => <Badge>{u.role}</Badge> },
                  {
                    label: "Status",
                    render: (u) => (
                      <Badge>{u.active ? "Active" : "Inactive"}</Badge>
                    ),
                  },
                  {
                    label: "Additional access",
                    render: (u) =>
                      u.role === "Owner"
                        ? "Full access"
                        : u.permissions.includes("purchase")
                          ? "Purchases"
                          : "Sales & saleable stock",
                  },
                  {
                    label: "Action",
                    render: (u) => (
                      <Button variant="ghost" onClick={() => setEditUser(u)}>
                        Edit
                      </Button>
                    ),
                  },
                ]}
              />
            </Section>
          )}
          {tab === "Audit history" && (
            <Section
              title="Audit history"
              subtitle="Posted transactions and sensitive actions retain their references."
            >
              <Toolbar
                search={search}
                onSearch={setSearch}
                placeholder="Search action, reference, user or reason..."
                onExport={() =>
                  csv(
                    "audit-history",
                    ["Date", "Action", "Reference", "Actor", "Reason"],
                    audits.map((a) => [
                      a.date,
                      auditAction(a.action),
                      a.reference,
                      s.users.find((u) => u.id === a.actor)?.name ?? a.actor,
                      a.reason,
                    ]),
                  )
                }
              />
              <Table
                rows={audits}
                rowKey={(a) => a.id}
                columns={[
                  { label: "Date", render: (a) => dateLabel(a.date) },
                  { label: "Action", render: (a) => auditAction(a.action) },
                  {
                    label: "Reference",
                    render: (a) => <span className="mono">{a.reference}</span>,
                  },
                  {
                    label: "Actor",
                    render: (a) => s.users.find((u) => u.id === a.actor)?.name,
                  },
                  { label: "Reason", render: (a) => a.reason || "—" },
                ]}
              />
            </Section>
          )}
          {tab === "Workspace data" && (
            <Section
              title="Workspace data"
              subtitle="Manage the records saved in this browser."
            >
              <div className="card-body stack">
                <div>
                  <h3>Clear business records</h3>
                  <p style={{ fontSize: 12, margin: "8px 0 16px" }}>
                    Clear suppliers, customers, products, stock, purchases,
                    sales, payments and their histories from this browser.
                    Business settings, accounts, permissions and the next
                    invoice number are retained. Export any reports you need
                    before resetting.
                  </p>
                  <Button variant="danger" onClick={() => setResetOpen(true)}>
                    <RotateCcw size={15} /> Reset workspace
                  </Button>
                </div>
              </div>
            </Section>
          )}
        </div>
      </div>
      {resetOpen && (
        <Confirm
          title="Reset this workspace?"
          danger
          label="Reset all workspace data"
          onClose={() => setResetOpen(false)}
          onConfirm={() => {
            if (!reset()) return false;
            setTab("Business details");
          }}
        >
          This clears all suppliers, customers, products, stock, purchases,
          sales, payments and their histories saved in this workspace. Business
          settings, accounts, permissions and the next invoice number are
          retained. The previous workspace is untouched. Export any reports you
          need before continuing. This action cannot be undone.
        </Confirm>
      )}
      {editUser && (
        <FormDialog
          title={editUser === "new" ? "New user" : "Edit user"}
          fields={[
            { name: "name", label: "Full name", required: true },
            {
              name: "role",
              label: "Role",
              type: "select",
              options: [
                { value: "Owner", label: "Owner / Admin" },
                { value: "Sales Staff", label: "Sales Staff" },
              ],
            },
            { name: "active", label: "Active account", type: "checkbox" },
            {
              name: "purchase",
              label: "Allow purchase entry",
              type: "checkbox",
              hint: "Optional staff permission. Existing supplier selection; sensitive corrections remain owner-only.",
            },
          ]}
          initial={
            editUser === "new"
              ? { active: true, role: "Sales Staff" }
              : {
                  name: editUser.name,
                  role: editUser.role,
                  active: editUser.active,
                  purchase: editUser.permissions.includes("purchase"),
                }
          }
          onClose={() => setEditUser(null)}
          onSubmit={(v) =>
            !!run({
              type: "user",
              record: {
                id: editUser === "new" ? uid("USER") : editUser.id,
                name: v.name,
                role: v.role as User["role"],
                active: v.active === "true",
                permissions:
                  v.role === "Owner"
                    ? ["*"]
                    : ["sales", ...(v.purchase === "true" ? ["purchase"] : [])],
              },
            }) || false
          }
        />
      )}
    </>
  );
}
