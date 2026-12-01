import { z } from "zod";

/** The summary of a list that has no list-level figures. */
export const noSummarySchema = z.strictObject({});

type ListResponseShape<Item extends z.ZodType, Summary extends z.ZodType> = {
  items: z.ZodArray<Item>;
  page: z.ZodInt;
  pageSize: z.ZodInt;
  total: z.ZodInt;
  summary: Summary;
};

/**
 * One page of a list (document 07 §1.1). `total` and `summary` cover every matching row, not only
 * this page, and are computed from the caller's own permission view. A list without figures
 * passes `noSummarySchema`.
 */
export const listResponseSchema = <Item extends z.ZodType, Summary extends z.ZodType>(
  item: Item,
  summary: Summary,
): z.ZodObject<ListResponseShape<Item, Summary>, z.core.$strict> =>
  z.strictObject({
    items: z.array(item),
    page: z.int().min(1),
    pageSize: z.int().min(1),
    total: z.int().min(0),
    summary,
  });
