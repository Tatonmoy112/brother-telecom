"use client";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDemo } from "@/store/provider";
import type { PurchaseEntryInput, Supplier } from "@/domain/types";
import { Badge, Button, Combo, Field } from "@/components/ui";
import { entryName } from "@/domain/purchase-entry";
import { typedEntry } from "./purchase-product-fields";
import { SupplierDialog } from "./suppliers";

type SupplierEntry = PurchaseEntryInput["supplier"];
type NewSupplier = Extract<SupplierEntry, { kind: "new" }>;
export const blankSupplier = (): NewSupplier => ({
  kind: "new",
  name: "",
  contact: "",
  phone: "",
  address: "",
  notes: "",
});
export function PurchaseSupplierEntry({
  value,
  onChange,
  warning,
}: {
  value: SupplierEntry;
  onChange: (value: SupplierEntry) => void;
  warning: string;
}) {
  const { s, user } = useDemo();
  const owner = user?.role === "Owner";
  const cached = useRef<NewSupplier>(blankSupplier());
  const [dialog, setDialog] = useState<Supplier | "new" | null>(null);
  const selected =
    value.kind === "existing"
      ? s.suppliers.find((x) => x.id === value.id)
      : undefined;
  const readOnly = !!selected || !owner;
  const details = value.kind === "new" ? value : (selected ?? blankSupplier());
  const changeDraft = (patch: Partial<NewSupplier>) => {
    const draft = {
      ...cached.current,
      ...(value.kind === "new" ? value : {}),
      ...patch,
    };
    cached.current = draft;
    onChange(draft);
  };
  return (
    <div className="purchase-supplier-entry stack">
      <Field label="Find supplier">
        <Combo
          label="Search active suppliers"
          placeholder={
            owner ? "Search or type supplier name" : "Search active suppliers"
          }
          value={value.kind === "existing" ? value.id : ""}
          freeText={details.name}
          normalizeSearch
          onTextChange={
            owner
              ? (name) => {
                  const match = typedEntry(name, s.suppliers);
                  if (match.kind === "existing") onChange(match);
                  else changeDraft({ name });
                }
              : undefined
          }
          onChange={(id) => onChange({ kind: "existing", id })}
          options={s.suppliers
            .filter((x) => x.active)
            .map((x) => ({
              value: x.id,
              label:
                s.suppliers.filter(
                  (y) =>
                    y.active &&
                    entryName(y.name).toLowerCase() ===
                      entryName(x.name).toLowerCase(),
                ).length > 1
                  ? `${x.name} \u00b7 ${x.phone || x.contact || x.id}`
                  : x.name,
            }))}
        />
      </Field>
      <div className="row-actions">
        {owner && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => setDialog("new")}
          >
            Create supplier
          </Button>
        )}
        {owner && selected && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => setDialog(selected)}
          >
            Edit supplier
          </Button>
        )}
        {owner && selected && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => onChange({ ...cached.current })}
          >
            Enter another supplier
          </Button>
        )}
      </div>
      {selected ? (
        <p className="checkout-contact-status">
          Existing supplier details are read-only. Use Edit supplier to update
          the profile.
        </p>
      ) : value.kind === "new" &&
        Object.entries(value).some(([key, v]) => key !== "kind" && v.trim()) ? (
        <p role="status" className="inline-entry-status">
          <Badge>New supplier</Badge> Saved with this purchase
        </p>
      ) : null}
      {warning && (
        <p role="alert" className="inline-entry-warning">
          {warning}
        </p>
      )}
      <div className="form-grid">
        {(
          [
            ["name", "Supplier / business name"],
            ["contact", "Contact person"],
            ["phone", "Mobile number"],
            ["address", "Address"],
            ["notes", "Supplier notes"],
          ] as const
        ).map(([field, label]) => (
          <Field key={field} label={label + (field === "name" ? " *" : "")}>
            {field === "notes" || field === "address" ? (
              <textarea
                aria-label={label}
                value={details[field]}
                readOnly={readOnly}
                onChange={(e) => changeDraft({ [field]: e.target.value })}
              />
            ) : (
              <input
                aria-label={label}
                value={details[field]}
                readOnly={readOnly}
                required={field === "name" && !readOnly}
                type={field === "phone" ? "tel" : "text"}
                onChange={(e) => {
                  if (field === "name") {
                    const match = typedEntry(e.target.value, s.suppliers);
                    if (match.kind === "existing") {
                      onChange(match);
                      return;
                    }
                  }
                  changeDraft({ [field]: e.target.value });
                }}
              />
            )}
          </Field>
        ))}
      </div>
      {dialog &&
        createPortal(
          <SupplierDialog
            record={dialog === "new" ? undefined : dialog}
            onClose={() => setDialog(null)}
            onSaved={(id) => onChange({ kind: "existing", id })}
          />,
          document.body,
        )}
    </div>
  );
}
