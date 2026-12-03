import { z } from "zod";

import { searchTextSchema } from "../primitives/text.schema.js";

export const MAX_PAGE = 1_000;
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 25;

export type ListSort<Key extends string> = { readonly key: Key; readonly descending: boolean };

type ListQueryOptions<Key extends string, Filters extends z.ZodRawShape> = {
  /** The fields this view may be sorted by. A key outside the list is refused. */
  readonly sortKeys: readonly Key[];
  /** The filters this view accepts; `{}` for none. Any other query parameter is refused. */
  readonly filters: Filters;
};

/** The parameters every list has. A view adds its own filters to these. */
type ListQueryShape<Key extends string> = {
  page: z.ZodType<number>;
  pageSize: z.ZodType<number>;
  q: z.ZodOptional<z.ZodString>;
  sort: z.ZodOptional<z.ZodType<ListSort<Key>, string>>;
};

// Query values arrive as text ("3"), so they are converted before they are checked.
const pageSchema: z.ZodType<number> = z.coerce.number().int().min(1).max(MAX_PAGE).default(1);
const pageSizeSchema: z.ZodType<number> = z.coerce
  .number()
  .int()
  .min(1)
  .max(MAX_PAGE_SIZE)
  .default(DEFAULT_PAGE_SIZE);

// `sort=-soldOn` means descending by soldOn. One message for every refusal, so a key that exists
// only in a wider view cannot be told apart from one that does not exist at all (FR-GEN-019).
const sortSchema = <Key extends string>(
  sortKeys: readonly Key[],
): z.ZodType<ListSort<Key>, string> =>
  z.string().transform((text, context): ListSort<Key> => {
    const isDescending = text.startsWith("-");
    const key = sortKeys.find((candidate) => candidate === (isDescending ? text.slice(1) : text));
    if (key === undefined) {
      context.addIssue({ code: "custom", message: "Unknown sort field." });
      return z.NEVER;
    }
    return { key, descending: isDescending };
  });

/**
 * A filter that switches something on: `true` or `false` as text, as query values arrive, and
 * off when it is left out. Anything else is refused, not read as "off".
 */
export const flagFilterSchema = z
  .enum(["true", "false"])
  .default("false")
  .transform((text) => text === "true");

/**
 * The query of a list endpoint (document 07 §1.1): `page`, `pageSize`, `q`, `sort`, and the
 * filters of one permission view. Each view of each list has its own schema, built here.
 *
 * The object is strict, so a parameter the view does not list is an error and a hidden filter
 * stays hidden.
 */
export const listQuerySchema = <Key extends string, Filters extends z.ZodRawShape>({
  sortKeys,
  filters,
}: ListQueryOptions<Key, Filters>): z.ZodObject<ListQueryShape<Key> & Filters, z.core.$strict> => {
  const shape: ListQueryShape<Key> = {
    page: pageSchema,
    pageSize: pageSizeSchema,
    q: searchTextSchema.optional(),
    sort: sortSchema(sortKeys).optional(),
  };
  return z.strictObject({ ...shape, ...filters });
};
