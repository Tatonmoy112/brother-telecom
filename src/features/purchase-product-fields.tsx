"use client";
import { useDemo } from "@/store/provider";
import { Badge, Combo, Field, MoneyInput } from "@/components/ui";
import type { EntryValue, InlineProduct } from "@/domain/types";
import { entryName } from "@/domain/purchase-entry";
import { attributeValues } from "@/domain/engine";

export const typedEntry = (
  name: string,
  records: { id: string; name: string; active: boolean }[],
): EntryValue => {
  const matches = records.filter(
    (record) =>
      record.active &&
      entryName(record.name).toLowerCase() === entryName(name).toLowerCase(),
  );
  return matches.length === 1
    ? { kind: "existing", id: matches[0].id }
    : { kind: "new", name };
};
export function PurchaseProductFields({
  value,
  onChange,
  item,
  autoFocusBrand = true,
}: {
  value: InlineProduct;
  onChange: (value: InlineProduct, modelEdited?: boolean) => void;
  item: number;
  autoFocusBrand?: boolean;
}) {
  const { s } = useDemo();
  const update = <K extends keyof InlineProduct>(
    key: K,
    next: InlineProduct[K],
  ) => onChange({ ...value, [key]: next }, key === "model");
  const brandId = value.brand.kind === "existing" ? value.brand.id : "";
  const models = s.models.filter((model) => model.brandId === brandId);
  const text = (entry: EntryValue, records: { id: string; name: string }[]) =>
    entry.kind === "new"
      ? entry.name
      : (records.find((record) => record.id === entry.id)?.name ?? "");
  const label = (field: string) => `${field} for item ${item}`;
  const attribute = (
    field: "storage" | "color" | "region" | "ram",
    title: string,
    settingsKey: "Storage" | "Color" | "Region" | "RAM",
    required = true,
  ) => (
    <Field label={`${title}${required ? " *" : ""}`}>
      <Combo
        label={label(title)}
        placeholder={`Select or type ${title.toLowerCase()}`}
        value={value[field]}
        freeText={value[field]}
        required={required}
        onTextChange={(next) => update(field, next)}
        onChange={(next) => update(field, next)}
        options={attributeValues(s, settingsKey).map((name) => ({
          value: name,
          label: name,
        }))}
      />
    </Field>
  );
  return (
    <div className="inline-entry">
      <p className="inline-entry-status" role="status">
        <Badge>New product</Badge> Saved with this purchase
      </p>
      <div className="inline-entry-grid">
        <Field label="Brand *">
          <Combo
            label={label("Brand")}
            placeholder="Select or type a brand"
            autoFocus={autoFocusBrand}
            required
            value={value.brand.kind === "existing" ? value.brand.id : ""}
            freeText={text(value.brand, s.brands)}
            onTextChange={(name) => {
              const brand = typedEntry(name, s.brands);
              const same =
                JSON.stringify(brand) === JSON.stringify(value.brand);
              onChange({
                ...value,
                brand,
                model:
                  same || value.model.kind === "new"
                    ? value.model
                    : { kind: "new", name: "" },
              });
            }}
            onChange={(id) =>
              onChange({
                ...value,
                brand: { kind: "existing", id },
                model:
                  value.model.kind === "new" ||
                  (value.brand.kind === "existing" && value.brand.id === id)
                    ? value.model
                    : { kind: "new", name: "" },
              })
            }
            options={s.brands
              .filter((brand) => brand.active)
              .map((brand) => ({ value: brand.id, label: brand.name }))}
          />
        </Field>
        <Field label="Model *">
          <Combo
            label={label("Model")}
            placeholder="Select or type a model"
            required
            value={value.model.kind === "existing" ? value.model.id : ""}
            freeText={text(value.model, s.models)}
            onTextChange={(name) => update("model", typedEntry(name, models))}
            onChange={(id) => update("model", { kind: "existing", id })}
            options={models
              .filter((model) => model.active)
              .map((model) => ({ value: model.id, label: model.name }))}
          />
        </Field>
        {attribute("storage", "Storage", "Storage")}
        {attribute("color", "Color", "Color")}
        {attribute("region", "Region", "Region")}
        {attribute("ram", "RAM", "RAM", false)}
      </div>
      <details>
        <summary>Additional product details</summary>
        <div className="inline-entry-grid">
          <Field label="Model code">
            <input
              aria-label={label("Model code")}
              value={value.code}
              onChange={(e) => update("code", e.target.value)}
            />
          </Field>
          <Field label="Suggested selling price">
            <MoneyInput
              aria-label={label("Suggested selling price")}
              value={value.suggestedPrice}
              onChange={(next) => update("suggestedPrice", next)}
            />
          </Field>
          <Field label="Additional attributes">
            <textarea
              aria-label={label("Additional attributes")}
              value={value.attributes}
              onChange={(e) => update("attributes", e.target.value)}
            />
          </Field>
        </div>
      </details>
    </div>
  );
}
