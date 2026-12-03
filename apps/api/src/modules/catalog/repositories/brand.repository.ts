import type { Brand, BrandNamesQuery } from "@bt/contracts";
import { and, asc, desc, eq, ilike, sql } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import { brands } from "../../../platform/db/schema/index.js";
import { searchPattern } from "../../../platform/db/search-pattern.js";

// What the catalog reads and writes of brands (docs/08-lld.md §5). Every function takes the
// transaction it runs in.

const RECORD = {
  id: brands.id,
  name: brands.name,
  isActive: brands.isActive,
  version: brands.version,
  modelCount: sql<number>`(SELECT count(*)::int FROM models m WHERE m.brand_id = brands.id)`,
};

/** The name as the unique index holds it, so the list is in the order a person expects. */
const NAME_ORDER = sql`lower(btrim(${brands.name}))`;

export type BrandListQuery = BrandNamesQuery & {
  /** False for a list of the active brands only. */
  readonly includeInactive: boolean;
};

export type BrandPage = { readonly rows: Brand[]; readonly total: number };

/** One page of brands by name, and how many match in all. The search looks at the name. */
export const listBrands = async (tx: Tx, query: BrandListQuery): Promise<BrandPage> => {
  const pattern = searchPattern(query.q);
  const matching = and(
    query.includeInactive ? undefined : eq(brands.isActive, true),
    pattern === undefined ? undefined : ilike(brands.name, pattern),
  );
  const direction = query.sort?.descending === true ? desc : asc;

  const rows = await tx
    .select(RECORD)
    .from(brands)
    .where(matching)
    .orderBy(direction(NAME_ORDER), asc(brands.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return { rows, total: await tx.$count(brands, matching) };
};

export const findBrand = async (tx: Tx, id: string): Promise<Brand | undefined> => {
  const [row] = await tx.select(RECORD).from(brands).where(eq(brands.id, id));
  return row;
};

type NewBrand = { readonly id: string; readonly name: string; readonly actorId: string };

/** A new, active brand. A name that is taken is refused by `brands_name_uq`. */
export const insertBrand = async (tx: Tx, brand: NewBrand): Promise<void> => {
  await tx.insert(brands).values({
    id: brand.id,
    name: brand.name,
    createdBy: brand.actorId,
    updatedBy: brand.actorId,
  });
};

type BrandEdit = {
  readonly id: string;
  /** The version the edit was made against. */
  readonly version: number;
  readonly name: string;
  readonly isActive: boolean;
  readonly actorId: string;
  readonly now: Date;
};

type ModelBrand = { readonly id: string; readonly name: string; readonly isActive: boolean };

/** A brand as a model refers to it; `undefined` when there is none with this ID. */
export const findModelBrand = async (tx: Tx, id: string): Promise<ModelBrand | undefined> => {
  const [row] = await tx
    .select({ id: brands.id, name: brands.name, isActive: brands.isActive })
    .from(brands)
    .where(eq(brands.id, id));
  return row;
};

/** Writes an edit, if the brand still has the version it was made against. */
export const updateBrand = async (tx: Tx, edit: BrandEdit): Promise<boolean> => {
  const updated = await tx
    .update(brands)
    .set({
      name: edit.name,
      isActive: edit.isActive,
      version: sql`${brands.version} + 1`,
      updatedAt: edit.now,
      updatedBy: edit.actorId,
    })
    .where(and(eq(brands.id, edit.id), eq(brands.version, edit.version)))
    .returning({ id: brands.id });
  return updated.length === 1;
};
