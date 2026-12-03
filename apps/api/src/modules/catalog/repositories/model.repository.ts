import type { Model, ModelListQuery } from "@bt/contracts";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import { brands, models } from "../../../platform/db/schema/index.js";
import { searchPattern } from "../../../platform/db/search-pattern.js";

// What the catalog reads and writes of models (docs/08-lld.md §5). Every function takes the
// transaction it runs in.

const RECORD = {
  id: models.id,
  brandId: brands.id,
  brandName: brands.name,
  name: models.name,
  notes: models.notes,
  imageFileId: models.imageFileId,
  isActive: models.isActive,
  version: models.version,
  variantCount: sql<number>`(SELECT count(*)::int FROM variants v WHERE v.model_id = models.id)`,
};

type Record = {
  readonly id: string;
  readonly brandId: string;
  readonly brandName: string;
  readonly name: string;
  readonly notes: string;
  readonly imageFileId: string | null;
  readonly isActive: boolean;
  readonly version: number;
  readonly variantCount: number;
};

const toModel = ({ brandId, brandName, ...rest }: Record): Model => ({
  ...rest,
  brand: { id: brandId, name: brandName },
});

/** Names in the order a person expects, whatever their letter case. */
const MODEL_ORDER = sql`lower(btrim(${models.name}))`;
const BRAND_ORDER = sql`lower(btrim(${brands.name}))`;

export type ModelPage = { readonly rows: Model[]; readonly total: number };

/**
 * One page of models, and how many match in all. The search looks at the model's name and its
 * brand's name.
 */
export const listModels = async (tx: Tx, query: ModelListQuery): Promise<ModelPage> => {
  const pattern = searchPattern(query.q);
  const matching = and(
    query.includeInactive ? undefined : eq(models.isActive, true),
    query.brandId === undefined ? undefined : eq(models.brandId, query.brandId),
    pattern === undefined
      ? undefined
      : or(ilike(models.name, pattern), ilike(brands.name, pattern)),
  );
  const direction = query.sort?.descending === true ? desc : asc;
  // By brand: the brands in the direction asked, and within a brand the models by name.
  const order =
    query.sort?.key === "brand"
      ? [direction(BRAND_ORDER), asc(MODEL_ORDER), asc(models.id)]
      : [direction(MODEL_ORDER), asc(models.id)];

  const rows = await tx
    .select(RECORD)
    .from(models)
    .innerJoin(brands, eq(brands.id, models.brandId))
    .where(matching)
    .orderBy(...order)
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [count] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(models)
    .innerJoin(brands, eq(brands.id, models.brandId))
    .where(matching);
  return { rows: rows.map(toModel), total: count?.total ?? 0 };
};

export const findModel = async (tx: Tx, id: string): Promise<Model | undefined> => {
  const [row] = await tx
    .select(RECORD)
    .from(models)
    .innerJoin(brands, eq(brands.id, models.brandId))
    .where(eq(models.id, id));
  return row === undefined ? undefined : toModel(row);
};

type VariantModel = { readonly id: string; readonly name: string; readonly isActive: boolean };

/** A model as a variant refers to it; `undefined` when there is none with this ID. */
export const findVariantModel = async (tx: Tx, id: string): Promise<VariantModel | undefined> => {
  const [row] = await tx
    .select({ id: models.id, name: models.name, isActive: models.isActive })
    .from(models)
    .where(eq(models.id, id));
  return row;
};

/** The fields of a model that a create sets and an edit can change. */
type ModelValues = {
  readonly brandId: string;
  readonly name: string;
  readonly notes: string;
  readonly imageFileId: string | null;
};

type NewModel = ModelValues & { readonly id: string; readonly actorId: string };

/** A new, active model. A name its brand already has is refused by `models_brand_name_uq`. */
export const insertModel = async (tx: Tx, model: NewModel): Promise<void> => {
  await tx.insert(models).values({
    id: model.id,
    brandId: model.brandId,
    name: model.name,
    notes: model.notes,
    imageFileId: model.imageFileId,
    createdBy: model.actorId,
    updatedBy: model.actorId,
  });
};

type ModelEdit = ModelValues & {
  readonly id: string;
  /** The version the edit was made against. */
  readonly version: number;
  readonly isActive: boolean;
  readonly actorId: string;
  readonly now: Date;
};

/** Writes an edit, if the model still has the version it was made against. */
export const updateModel = async (tx: Tx, edit: ModelEdit): Promise<boolean> => {
  const updated = await tx
    .update(models)
    .set({
      brandId: edit.brandId,
      name: edit.name,
      notes: edit.notes,
      imageFileId: edit.imageFileId,
      isActive: edit.isActive,
      version: sql`${models.version} + 1`,
      updatedAt: edit.now,
      updatedBy: edit.actorId,
    })
    .where(and(eq(models.id, edit.id), eq(models.version, edit.version)))
    .returning({ id: models.id });
  return updated.length === 1;
};
