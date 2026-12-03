import { and, eq, isNull } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import { files } from "../../../platform/db/schema/index.js";

// The `files` table (docs/06-database-design.md §4.9). A file is immutable: a row is written
// once and never changed.

type StoredFile = {
  readonly id: string;
  readonly purpose: string;
  readonly mime: string;
  readonly storageKey: string;
};

const COLUMNS = {
  id: files.id,
  purpose: files.purpose,
  mime: files.mime,
  storageKey: files.storageKey,
};

/** A file whose stored object still exists. */
export const findFile = async (tx: Tx, id: string): Promise<StoredFile | undefined> => {
  const [row] = await tx
    .select(COLUMNS)
    .from(files)
    .where(and(eq(files.id, id), isNull(files.deletedAt)));
  return row;
};

/** A stored image with this purpose. */
export const findImage = async (
  tx: Tx,
  id: string,
  purpose: string,
): Promise<StoredFile | undefined> => {
  const [row] = await tx
    .select(COLUMNS)
    .from(files)
    .where(and(eq(files.id, id), eq(files.purpose, purpose), isNull(files.deletedAt)));
  return row;
};

type NewImage = {
  readonly id: string;
  readonly purpose: string;
  readonly sha256: Buffer;
  readonly mime: string;
  readonly bytes: number;
  readonly storageKey: string;
  readonly createdBy: string;
};

/**
 * Writes the row of an image, unless the same image is already stored for this purpose: the
 * unique index on purpose and hash decides, so two uploads at the same moment leave one row.
 * Returns the ID of the row there is, and whether this call wrote it.
 */
export const insertImage = async (
  tx: Tx,
  image: NewImage,
): Promise<{ id: string; isNew: boolean }> => {
  const inserted = await tx
    .insert(files)
    .values(image)
    .onConflictDoNothing()
    .returning({ id: files.id });
  if (inserted[0] !== undefined) {
    return { id: inserted[0].id, isNew: true };
  }
  const [existing] = await tx
    .select({ id: files.id })
    .from(files)
    .where(and(eq(files.purpose, image.purpose), eq(files.sha256, image.sha256)));
  if (existing === undefined) {
    throw new Error("An image was neither inserted nor found: the unique index is missing.");
  }
  return { id: existing.id, isNew: false };
};
