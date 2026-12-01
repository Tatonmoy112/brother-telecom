export type VariantParts = {
  readonly model: string;
  /** ROM, for example `256 GB`. */
  readonly storage: string;
  readonly color: string;
  /** Empty when the variant has no region. */
  readonly region: string;
  readonly ram: string;
};

/**
 * The one-line description of a phone printed on invoices and stored on each sale line
 * (FR-SAL-014): `Model · ROM / Colour / Region / RAM`, leaving out any part that is empty.
 */
export const variantDescription = ({
  model,
  storage,
  color,
  region,
  ram,
}: VariantParts): string => {
  const details = [storage, color, region, ram].map((part) => part.trim()).filter(Boolean);
  return details.length === 0 ? model.trim() : `${model.trim()} · ${details.join(" / ")}`;
};
