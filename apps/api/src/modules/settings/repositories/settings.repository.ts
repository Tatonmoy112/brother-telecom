import { SUGGESTION_LISTS } from "@bt/contracts";
import type { SuggestionList } from "@bt/contracts";
import { and, asc, eq, sql } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import { attributeValues, businessSettings } from "../../../platform/db/schema/index.js";

// What the settings module reads and writes in its own tables (docs/06-database-design.md §4.2).
// There is exactly one settings row. The invoice counter is not here: it belongs to numbering.

type Suggestions = Readonly<Record<SuggestionList, readonly string[]>>;

/** The settings row and the four suggestion lists. */
export type StoredSettings = {
  readonly version: number;
  readonly name: string;
  readonly phone: string;
  readonly address: string;
  readonly logoFileId: string | null;
  readonly warrantyText: string;
  readonly termsText: string;
  readonly staffPriceLimitPercent: number;
  readonly lowStockThreshold: number;
  readonly agingDays: readonly [number, number, number];
  readonly suggestions: Suggestions;
};

const isSuggestionList = (list: string): list is SuggestionList =>
  SUGGESTION_LISTS.some((known) => known === list);

const findSuggestions = async (tx: Tx): Promise<Suggestions> => {
  const rows = await tx
    .select({ list: attributeValues.list, value: attributeValues.value })
    .from(attributeValues)
    .orderBy(asc(attributeValues.list), asc(attributeValues.sortOrder));
  const lists: Record<SuggestionList, string[]> = { storage: [], ram: [], color: [], region: [] };
  for (const row of rows) {
    if (isSuggestionList(row.list)) {
      lists[row.list].push(row.value);
    }
  }
  return lists;
};

export const findSettings = async (tx: Tx): Promise<StoredSettings> => {
  const [row] = await tx.select().from(businessSettings);
  if (row === undefined) {
    throw new Error("The settings row is missing: the database was not seeded.");
  }
  return {
    version: row.version,
    name: row.name,
    phone: row.phone,
    address: row.address,
    logoFileId: row.logoFileId,
    warrantyText: row.warrantyText,
    termsText: row.termsText,
    staffPriceLimitPercent: row.staffPriceLimitPercent,
    lowStockThreshold: row.lowStockThreshold,
    agingDays: [row.agingDays1, row.agingDays2, row.agingDays3],
    suggestions: await findSuggestions(tx),
  };
};

/** The columns an edit may set. */
export type SettingsColumns = Partial<{
  name: string;
  phone: string;
  address: string;
  logoFileId: string | null;
  warrantyText: string;
  termsText: string;
  staffPriceLimitPercent: number;
  lowStockThreshold: number;
  agingDays1: number;
  agingDays2: number;
  agingDays3: number;
}>;

type Save = {
  /** The version the edit was made against. */
  readonly version: number;
  readonly columns: SettingsColumns;
  readonly actorId: string;
  readonly now: Date;
};

/**
 * Writes an edit and raises the version, if the settings still have the version the edit was made
 * against. `false` when they were changed by another request meanwhile.
 */
export const saveSettings = async (tx: Tx, save: Save): Promise<boolean> => {
  const saved = await tx
    .update(businessSettings)
    .set({
      ...save.columns,
      version: sql`${businessSettings.version} + 1`,
      updatedAt: save.now,
      updatedBy: save.actorId,
    })
    .where(and(eq(businessSettings.id, true), eq(businessSettings.version, save.version)))
    .returning({ version: businessSettings.version });
  return saved.length === 1;
};

type Replacement = {
  readonly list: SuggestionList;
  readonly values: readonly string[];
  readonly newId: () => string;
};

/** Replaces one suggestion list as a whole, keeping the order given. */
export const replaceSuggestions = async (tx: Tx, replacement: Replacement): Promise<void> => {
  const { list, values, newId } = replacement;
  await tx.delete(attributeValues).where(eq(attributeValues.list, list));
  if (values.length > 0) {
    await tx
      .insert(attributeValues)
      .values(values.map((value, index) => ({ id: newId(), list, value, sortOrder: index + 1 })));
  }
};
