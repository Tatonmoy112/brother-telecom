import { normalizeMobile } from "./customers";
import type {
  Command,
  DemoState,
  EntryValue,
  PurchaseEntryInput,
  PurchaseInput,
} from "./types";

export const entryName = (value: string) => value.trim().replace(/\s+/g, " ");
const normalized = (value: string) => entryName(value).toLowerCase();
const check = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(message);
};

/** Resolve against the staged, latest workspace. The caller commits only the final purchase. */
export function resolvePurchaseEntry(
  state: () => DemoState,
  input: PurchaseEntryInput,
  post: (command: Command) => string,
  createId: (prefix?: string) => string,
): PurchaseInput {
  const pick = <T extends { id: string; name: string; active: boolean }>(
    value: EntryValue,
    records: T[],
    label: string,
    create: (name: string) => string,
  ) => {
    if (value.kind === "existing") {
      check(
        records.some((record) => record.id === value.id && record.active),
        `Select an active ${label}.`,
      );
      return value.id;
    }
    const name = entryName(value.name);
    check(name, `${label[0].toUpperCase() + label.slice(1)} name is required.`);
    const matches = records.filter(
      (record) => normalized(record.name) === normalized(name),
    );
    const active = matches.filter((record) => record.active);
    check(
      active.length <= 1,
      `Several ${label} records match this name. Select the correct existing record.`,
    );
    if (active.length) return active[0].id;
    check(
      !matches.length,
      `This ${label} is inactive. Use the existing management dialog to review it.`,
    );
    return create(name);
  };
  const supplierId = pick(
    input.supplier,
    state().suppliers,
    "supplier",
    (name) => {
      const draft = input.supplier;
      if (draft.kind !== "new")
        throw new Error("Supplier details are required.");
      const phone = normalizeMobile(draft.phone);
      check(
        !phone ||
          !state().suppliers.some(
            (supplier) => normalizeMobile(supplier.phone) === phone,
          ),
        "This mobile number belongs to another supplier. Select that supplier or use Create supplier to review the duplicate.",
      );
      return post({
        type: "supplier",
        record: {
          id: createId("SUP"),
          name,
          phone,
          contact: draft.contact.trim(),
          address: draft.address.trim(),
          notes: draft.notes.trim(),
          active: true,
          opening: 0,
          openingDate: input.date,
        },
      });
    },
  );
  const lines = input.lines.map(({ product, ...line }) => {
    if (product.kind === "existing") return { ...line, variantId: product.id };
    const details = product.details;
    const brandId = pick(details.brand, state().brands, "brand", (name) =>
      post({
        type: "brand",
        record: { id: createId("BR"), name, active: true },
      }),
    );
    const modelId = pick(
      details.model,
      state().models.filter((model) => model.brandId === brandId),
      "model",
      (name) =>
        post({
          type: "model",
          record: {
            id: createId("MOD"),
            brandId,
            name,
            active: true,
            image: "",
            notes: "",
          },
        }),
    );
    const record = {
      id: createId("VAR"),
      modelId,
      active: true,
      storage: entryName(details.storage),
      color: entryName(details.color),
      region: entryName(details.region),
      ram: entryName(details.ram),
      code: entryName(details.code),
      attributes: details.attributes.trim(),
      suggestedPrice: details.suggestedPrice,
    };
    check(
      record.storage && record.color && record.ram,
      "ROM, RAM and color are required for each new product.",
    );
    check(
      Number.isSafeInteger(record.suggestedPrice) && record.suggestedPrice >= 0,
      "Suggested price must be a valid non-negative amount.",
    );
    const signature = (variant: typeof record) =>
      [
        variant.modelId,
        variant.storage,
        variant.color,
        variant.region,
        variant.ram,
        variant.code,
        variant.attributes,
      ]
        .map(normalized)
        .join("|");
    const existing = state().variants.find(
      (variant) => signature(variant) === signature(record),
    );
    check(
      !existing || existing.active,
      "This variant is inactive. Use the existing management dialog to review it.",
    );
    return {
      ...line,
      variantId: existing?.id ?? post({ type: "variant", record }),
    };
  });
  const { supplier: _supplier, lines: _lines, ...purchase } = input;
  // Explicitly return only the established purchase shape.
  void _supplier;
  void _lines;
  return { ...purchase, supplierId, lines };
}
