import type { InlineProduct } from "@/domain/types";
import { entryName } from "@/domain/purchase-entry";

export interface PurchaseProductEntry {
  variantId: string;
  productQuery: string;
  productMode: "search" | "automatic" | "manual";
  inline?: InlineProduct;
  modelEdited: boolean;
}
interface ProductOption {
  value: string;
  label: string;
}
const normalized = (text: string) => entryName(text).toLowerCase();

export const blankProduct = (name = ""): InlineProduct => ({
  brand: { kind: "new", name: "" },
  model: { kind: "new", name },
  storage: "",
  color: "",
  region: "",
  ram: "",
  code: "",
  suggestedPrice: 0,
  attributes: "",
});
export const emptyProductEntry = (): PurchaseProductEntry => ({
  variantId: "",
  productQuery: "",
  productMode: "search",
  modelEdited: false,
});
export function selectProductEntry(
  entry: PurchaseProductEntry,
  option: ProductOption,
): PurchaseProductEntry {
  return {
    ...entry,
    variantId: option.value,
    productQuery: option.label,
    productMode: "search",
  };
}
export function typeProductEntry(
  entry: PurchaseProductEntry,
  query: string,
  options: ProductOption[],
): PurchaseProductEntry {
  const search = normalized(query);
  const exact = search
    ? options.filter((option) => normalized(option.label) === search)
    : [];
  if (exact.length === 1) return selectProductEntry(entry, exact[0]);
  const unmatched =
    !!search &&
    !options.some((option) => normalized(option.label).includes(search));
  const mode =
    entry.productMode === "manual"
      ? "manual"
      : unmatched
        ? "automatic"
        : "search";
  const inline =
    mode === "search"
      ? entry.inline
      : {
          ...(entry.inline ?? blankProduct(query)),
          ...(!entry.modelEdited
            ? { model: { kind: "new" as const, name: query } }
            : {}),
        };
  return {
    ...entry,
    variantId: "",
    productQuery: query,
    productMode: mode,
    inline,
  };
}
export function openProductEntry(
  entry: PurchaseProductEntry,
  query?: string,
): PurchaseProductEntry {
  const name = query ?? (entry.variantId ? "" : entry.productQuery);
  const inline = entry.inline ?? blankProduct(name);
  return {
    ...entry,
    variantId: "",
    productQuery: name,
    productMode: "manual",
    inline:
      query !== undefined && !entry.modelEdited
        ? { ...inline, model: { kind: "new", name: query } }
        : inline,
  };
}
export function closeProductEntry(
  entry: PurchaseProductEntry,
): PurchaseProductEntry {
  return { ...entry, variantId: "", productQuery: "", productMode: "search" };
}
