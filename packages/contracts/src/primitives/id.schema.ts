import { z } from "zod";

/** The ID of a record: a UUID, compared in lower case. */
export const idSchema = z.uuid().toLowerCase();

/** The `Idempotency-Key` header (document 07 §1.2). Lower-cased so one key is one key. */
export const idempotencyKeySchema = z.uuid().toLowerCase();

const QUOTED_VERSION = /^"([1-9][0-9]*)"$/;

/**
 * The `If-Match` header of a master-data edit (document 07 §1.3): the version the user loaded,
 * quoted as an entity tag, for example `"7"`. Parsed to the number 7. Weak validators and `*` are
 * refused: an edit must name the exact version it was made against.
 */
export const ifMatchSchema = z
  .string()
  .regex(QUOTED_VERSION)
  .transform((header) => Number(header.slice(1, -1)));
