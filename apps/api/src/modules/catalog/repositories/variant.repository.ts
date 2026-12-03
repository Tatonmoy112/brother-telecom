import type { VariantListQuery } from "@bt/contracts";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import { brands, models, variants } from "../../../platform/db/schema/index.js";
import { searchPattern } from "../../../platform/db/search-pattern.js";

// What the catalog reads and writes of variants (docs/08-lld.md §5). Every function takes the
// transaction it runs in. Money is `bigint` poisha here; the service turns it into a JSON number.

const RECORD = {
  id: variants.id,
  modelId: models.id,
  modelName: models.name,
  brandId: brands.id,
  brandName: brands.name,
  storage: variants.storage,
  ram: variants.ram,
  color: variants.color,
  region: variants.region,
  code: variants.code,
  suggestedPriceMinor: variants.suggestedPriceMinor,
  isActive: variants.isActive,
  version: variants.version,
};

/** A variant with the names of its model and brand. */
export type VariantRecord = {
  readonly id: string;
  readonly modelId: string;
  readonly modelName: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly storage: string;
  readonly ram: string;
  readonly color: string;
  readonly region: string;
  readonly code: string | null;
  readonly suggestedPriceMinor: bigint;
  readonly isActive: boolean;
  readonly version: number;
};

/** The attributes in the order of the unique index, whatever their letter case. */
const ATTRIBUTE_ORDER = [
  asc(sql`lower(${variants.storage})`),
  asc(sql`lower(${variants.ram})`),
  asc(sql`lower(${variants.color})`),
  asc(sql`lower(${variants.region})`),
  asc(variants.id),
];

const BRAND_ORDER = sql`lower(btrim(${brands.name}))`;
const MODEL_ORDER = sql`lower(btrim(${models.name}))`;

export type VariantPage = { readonly rows: VariantRecord[]; readonly total: number };

/**
 * One page of variants, and how many match in all. The search looks at the brand, the model, the
 * four attributes and the code.
 */
export const listVariants = async (tx: Tx, query: VariantListQuery): Promise<VariantPage> => {
  const pattern = searchPattern(query.q);
  const matching = and(
    query.includeInactive ? undefined : eq(variants.isActive, true),
    query.modelId === undefined ? undefined : eq(variants.modelId, query.modelId),
    pattern === undefined
      ? undefined
      : or(
          ilike(brands.name, pattern),
          ilike(models.name, pattern),
          ilike(variants.storage, pattern),
          ilike(variants.ram, pattern),
          ilike(variants.color, pattern),
          ilike(variants.region, pattern),
          ilike(variants.code, pattern),
        ),
  );
  const direction = query.sort?.descending === true ? desc : asc;
  // By code: variants without one come last going up and first going down, as PostgreSQL orders
  // nulls. By model: the brands and models in the direction asked, the attributes always upward.
  const order =
    query.sort?.key === "code"
      ? [direction(sql`lower(${variants.code})`), asc(BRAND_ORDER), asc(MODEL_ORDER)]
      : [direction(BRAND_ORDER), direction(MODEL_ORDER)];

  const rows = await tx
    .select(RECORD)
    .from(variants)
    .innerJoin(models, eq(models.id, variants.modelId))
    .innerJoin(brands, eq(brands.id, models.brandId))
    .where(matching)
    .orderBy(...order, ...ATTRIBUTE_ORDER)
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [count] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(variants)
    .innerJoin(models, eq(models.id, variants.modelId))
    .innerJoin(brands, eq(brands.id, models.brandId))
    .where(matching);
  return { rows, total: count?.total ?? 0 };
};

/** Every variant of one model, active or not: the variant table of the model's detail. */
export const listVariantsOfModel = (tx: Tx, modelId: string): Promise<VariantRecord[]> =>
  tx
    .select(RECORD)
    .from(variants)
    .innerJoin(models, eq(models.id, variants.modelId))
    .innerJoin(brands, eq(brands.id, models.brandId))
    .where(eq(variants.modelId, modelId))
    .orderBy(...ATTRIBUTE_ORDER);

export const findVariant = async (tx: Tx, id: string): Promise<VariantRecord | undefined> => {
  const [row] = await tx
    .select(RECORD)
    .from(variants)
    .innerJoin(models, eq(models.id, variants.modelId))
    .innerJoin(brands, eq(brands.id, models.brandId))
    .where(eq(variants.id, id));
  return row;
};

/** The values of each attribute, as variants have them: not yet joined, and with repeats. */
export type UsedAttributeValues = {
  readonly storage: string[];
  readonly ram: string[];
  readonly color: string[];
  readonly region: string[];
};

/**
 * What the active variants have as ROM, RAM, colour and region (SRS FR-CAT-007). One row for
 * each distinct combination; a variant without a region gives an empty one.
 */
export const findUsedAttributeValues = async (tx: Tx): Promise<UsedAttributeValues> => {
  const rows = await tx
    .selectDistinct({
      storage: variants.storage,
      ram: variants.ram,
      color: variants.color,
      region: variants.region,
    })
    .from(variants)
    .where(eq(variants.isActive, true));
  return {
    storage: rows.map((row) => row.storage),
    ram: rows.map((row) => row.ram),
    color: rows.map((row) => row.color),
    region: rows.map((row) => row.region),
  };
};

/** The fields of a variant that a create sets and an edit can change. */
type VariantValues = {
  readonly modelId: string;
  readonly storage: string;
  readonly ram: string;
  readonly color: string;
  readonly region: string;
  readonly code: string | null;
  readonly suggestedPriceMinor: bigint;
};

type NewVariant = VariantValues & { readonly id: string; readonly actorId: string };

/**
 * A new, active variant. A combination its model already has is refused by
 * `variants_combination_uq`, and a code that is taken by `variants_code_uq`.
 */
export const insertVariant = async (tx: Tx, variant: NewVariant): Promise<void> => {
  await tx.insert(variants).values({
    id: variant.id,
    modelId: variant.modelId,
    storage: variant.storage,
    ram: variant.ram,
    color: variant.color,
    region: variant.region,
    code: variant.code,
    suggestedPriceMinor: variant.suggestedPriceMinor,
    createdBy: variant.actorId,
    updatedBy: variant.actorId,
  });
};

type VariantEdit = VariantValues & {
  readonly id: string;
  /** The version the edit was made against. */
  readonly version: number;
  readonly isActive: boolean;
  readonly actorId: string;
  readonly now: Date;
};

/** Writes an edit, if the variant still has the version it was made against. */
export const updateVariant = async (tx: Tx, edit: VariantEdit): Promise<boolean> => {
  const updated = await tx
    .update(variants)
    .set({
      modelId: edit.modelId,
      storage: edit.storage,
      ram: edit.ram,
      color: edit.color,
      region: edit.region,
      code: edit.code,
      suggestedPriceMinor: edit.suggestedPriceMinor,
      isActive: edit.isActive,
      version: sql`${variants.version} + 1`,
      updatedAt: edit.now,
      updatedBy: edit.actorId,
    })
    .where(and(eq(variants.id, edit.id), eq(variants.version, edit.version)))
    .returning({ id: variants.id });
  return updated.length === 1;
};
