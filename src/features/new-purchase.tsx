"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Save } from "lucide-react";
import { useDemo } from "@/store/provider";
import { attributeValues, today, uid } from "@/domain/engine";
import { entryName } from "@/domain/purchase-entry";
import type { PurchaseEntryInput } from "@/domain/types";
import {
  Button,
  Card,
  Combo,
  Field,
  MoneyInput,
  PageHead,
  Section,
  SummaryLine,
  TransactionLayout,
} from "@/components/ui";
import { DatePicker } from "@/components/date-picker";

const blankPhone = () => ({
  key: uid("ROW"),
  brand: "",
  model: "",
  storage: "",
  ram: "",
  color: "",
  imei: "",
  rate: 0,
  targetPrice: 0,
});
type Phone = ReturnType<typeof blankPhone>;
export function NewPurchase() {
  const { s, run } = useDemo();
  const router = useRouter();
  const request = useRef(uid("REQ"));
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [supplier, setSupplier] = useState({
    name: "",
    phone: "",
    address: "",
  });
  const [date, setDate] = useState(today());
  const [bill, setBill] = useState("");
  const [phones, setPhones] = useState<Phone[]>(() => [blankPhone()]);
  const total = phones.reduce((sum, phone) => sum + phone.rate, 0);
  const patch = (key: string, next: Partial<Phone>) =>
    setPhones((rows) =>
      rows.map((row) => (row.key === key ? { ...row, ...next } : row)),
    );
  function selectSupplier(id: string) {
    const found = s.suppliers.find((record) => record.id === id);
    if (found) {
      setSupplierId(id);
      setSupplier({
        name: found.name,
        phone: found.phone,
        address: found.address,
      });
    }
  }
  function save(event: React.FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    const input: PurchaseEntryInput = {
      supplier: supplierId
        ? { kind: "existing", id: supplierId }
        : { kind: "new", ...supplier, contact: "", notes: "" },
      date,
      bill,
      notes: "",
      discount: 0,
      incidental: 0,
      paid: total,
      method: "Cash",
      reference: "",
      lines: phones.map((phone) => {
        const brand = s.brands.find(
          (b) =>
            b.active &&
            entryName(b.name).toLowerCase() ===
              entryName(phone.brand).toLowerCase(),
        );
        const model = s.models.find(
          (m) =>
            m.active &&
            m.brandId === brand?.id &&
            entryName(m.name).toLowerCase() ===
              entryName(phone.model).toLowerCase(),
        );
        const normalized = (value: string) => entryName(value).toLowerCase();
        const variant = s.variants.find(
          (v) =>
            v.active &&
            v.modelId === model?.id &&
            normalized(v.storage) === normalized(phone.storage) &&
            normalized(v.ram) === normalized(phone.ram) &&
            normalized(v.color) === normalized(phone.color),
        );
        return {
          quantity: 1,
          rate: phone.rate,
          devices: [
            {
              imei1: phone.imei.trim(),
              imei2: "",
              serial: "",
              condition: "New",
              warranty: "",
              targetPrice: phone.targetPrice,
            },
          ],
          product: variant
            ? { kind: "existing", id: variant.id }
            : {
                kind: "new",
                details: {
                  brand: brand
                    ? { kind: "existing", id: brand.id }
                    : { kind: "new", name: phone.brand },
                  model: model
                    ? { kind: "existing", id: model.id }
                    : { kind: "new", name: phone.model },
                  storage: phone.storage,
                  ram: phone.ram,
                  color: phone.color,
                  region: "",
                  code: "",
                  attributes: "",
                  suggestedPrice: 0,
                },
              },
        };
      }),
    };
    const id = run({ type: "purchaseEntry", input }, request.current);
    if (id) router.push(`/inventory/purchases/${id}`);
    else {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <PageHead
        title="New purchase"
        description="Receive phones and pay the full purchase total in Cash."
        action={
          <Link href="/inventory/purchases" className="btn btn-secondary">
            Purchase history
          </Link>
        }
      />
      <form className="transaction-entry" onSubmit={save}>
        <TransactionLayout>
          <div className="stack entry-details">
            <Section title="Supplier details">
              <div className="card-body entry-field-container">
                <div className="entry-fields">
                  <Field label="Supplier name">
                    <Combo
                      showSearchIcon={false}
                      label="Supplier name"
                      required
                      value={supplierId}
                      freeText={supplier.name}
                      placeholder="Select or enter supplier name"
                      options={s.suppliers
                        .filter((x) => x.active)
                        .map((x) => ({ value: x.id, label: x.name }))}
                      onChange={selectSupplier}
                      onTextChange={(name) => {
                        setSupplierId("");
                        setSupplier({ name, phone: "", address: "" });
                      }}
                    />
                  </Field>
                  <Field label="Mobile number">
                    <input
                      aria-label="Mobile number"
                      type="tel"
                      required
                      value={supplier.phone}
                      readOnly={!!supplierId}
                      onChange={(e) =>
                        setSupplier({ ...supplier, phone: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Address">
                    <input
                      aria-label="Supplier address"
                      required
                      value={supplier.address}
                      readOnly={!!supplierId}
                      onChange={(e) =>
                        setSupplier({ ...supplier, address: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Purchase date">
                    <DatePicker
                      aria-label="Purchase date"
                      required
                      max={today()}
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </Field>
                  <Field label="Bill number">
                    <input
                      aria-label="Bill number"
                      required
                      value={bill}
                      onChange={(e) => setBill(e.target.value)}
                    />
                  </Field>
                </div>
              </div>
            </Section>
            <Section
              title="Mobile details"
              action={
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setPhones((rows) => [...rows, blankPhone()])}
                >
                  <Plus size={14} />
                  Add phone
                </Button>
              }
            >
              <div className="card-body stack">
                {phones.map((phone, index) => {
                  const brand = s.brands.find(
                    (b) => b.name.toLowerCase() === phone.brand.toLowerCase(),
                  );
                  const models = s.models.filter(
                    (m) => m.active && m.brandId === brand?.id,
                  );
                  const options = (names: string[]) =>
                    [...new Set(names)].map((name) => ({
                      value: name,
                      label: name,
                    }));
                  return (
                    <div className="phone-entry" key={phone.key}>
                      <div className="phone-entry-heading">
                        <h3>Phone {index + 1}</h3>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={phones.length === 1}
                          aria-label={`Remove phone ${index + 1}`}
                          onClick={() =>
                            setPhones((rows) =>
                              rows.filter((row) => row.key !== phone.key),
                            )
                          }
                        >
                          <Trash2 size={14} />
                          Remove
                        </Button>
                      </div>
                      <div className="entry-fields">
                        <Field label="Brand">
                          <Combo
                            showSearchIcon={false}
                            label={`Brand for phone ${index + 1}`}
                            required
                            value={phone.brand}
                            freeText={phone.brand}
                            options={options(
                              s.brands
                                .filter((b) => b.active)
                                .map((b) => b.name),
                            )}
                            onChange={(brand) =>
                              patch(phone.key, { brand, model: "" })
                            }
                            onTextChange={(brand) =>
                              patch(phone.key, { brand, model: "" })
                            }
                          />
                        </Field>
                        <Field label="Model">
                          <Combo
                            showSearchIcon={false}
                            label={`Model for phone ${index + 1}`}
                            required
                            value={phone.model}
                            freeText={phone.model}
                            options={options(models.map((m) => m.name))}
                            onChange={(model) => patch(phone.key, { model })}
                            onTextChange={(model) =>
                              patch(phone.key, { model })
                            }
                          />
                        </Field>
                        {(
                          [
                            ["storage", "ROM", "Storage"],
                            ["ram", "RAM", "RAM"],
                            ["color", "Color", "Color"],
                          ] as const
                        ).map(([field, label, setting]) => (
                          <Field key={field} label={label}>
                            <Combo
                              showSearchIcon={false}
                              label={`${label} for phone ${index + 1}`}
                              required
                              value={phone[field]}
                              freeText={phone[field]}
                              options={options(attributeValues(s, setting))}
                              onChange={(value) =>
                                patch(phone.key, { [field]: value })
                              }
                              onTextChange={(value) =>
                                patch(phone.key, { [field]: value })
                              }
                            />
                          </Field>
                        ))}
                        <Field label="IMEI">
                          <input
                            aria-label={`IMEI for phone ${index + 1}`}
                            required
                            inputMode="numeric"
                            maxLength={15}
                            value={phone.imei}
                            onChange={(e) =>
                              patch(phone.key, { imei: e.target.value })
                            }
                          />
                        </Field>
                        <Field label="Purchase rate">
                          <MoneyInput
                            aria-label={`Purchase rate for phone ${index + 1}`}
                            required
                            min="0.01"
                            value={phone.rate}
                            onChange={(rate) => patch(phone.key, { rate })}
                          />
                        </Field>
                        <Field label="Target price">
                          <MoneyInput
                            aria-label={`Target price for phone ${index + 1}`}
                            required
                            min="0.01"
                            value={phone.targetPrice}
                            onChange={(targetPrice) =>
                              patch(phone.key, { targetPrice })
                            }
                          />
                        </Field>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Section>
          </div>
          <Card className="summary-card entry-checkout">
            <div className="card-body">
              <small>
                {phones.length} {phones.length === 1 ? "phone" : "phones"} ·
                Paid in Cash
              </small>
              <SummaryLine label="Purchase total" value={total} total />
              <Button disabled={busy} aria-busy={busy}>
                <Save size={15} />
                {busy ? "Saving purchase..." : "Save purchase"}
              </Button>
            </div>
          </Card>
        </TransactionLayout>
      </form>
    </>
  );
}
