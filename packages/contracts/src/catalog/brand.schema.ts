import { z } from "zod";

import { listQuerySchema } from "../lists/list-query.schema.js";
import { listResponseSchema, noSummarySchema } from "../lists/list-response.schema.js";
import { idSchema } from "../primitives/id.schema.js";
import { trimmedText } from "../primitives/text.schema.js";

// Brands (document 07 §2.5, API-CAT-01 to 03; SRS FR-CAT-001, 004).

/** A brand's name: 1 to 60 characters. */
const brandNameSchema = trimmedText(1, 60);

/** The body of `POST /brands` (API-CAT-02). A new brand is active. */
export const brandCreateRequestSchema = z.strictObject({ name: brandNameSchema });

export type BrandCreateRequest = z.infer<typeof brandCreateRequestSchema>;

/** The body of `PATCH /brands/{id}` (API-CAT-03): only the fields to change, and at least one. */
export const brandUpdateRequestSchema = z
  .strictObject({
    name: brandNameSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => body.name !== undefined || body.isActive !== undefined, {
    message: "Nothing to change.",
  });

export type BrandUpdateRequest = z.infer<typeof brandUpdateRequestSchema>;

/** A brand as the Products screen shows it: the catalog view of the list. */
export const brandSchema = z.strictObject({
  id: idSchema,
  name: z.string(),
  isActive: z.boolean(),
  /** The version an edit must name in `If-Match` (document 07 §1.3). */
  version: z.int().min(1),
  /** How many models the brand has, active or not. */
  modelCount: z.int().min(0),
});

export type Brand = z.infer<typeof brandSchema>;

/** A brand as the sale form needs it: the names view of the list. */
export const brandNameItemSchema = z.strictObject({ id: idSchema, name: z.string() });

export type BrandNameItem = z.infer<typeof brandNameItemSchema>;

const SORT_KEYS = ["name"] as const;

/**
 * The query of `GET /brands` for a caller without `purchase.create`: active brands only, and no
 * way to ask for the others.
 */
export const brandNamesQuerySchema = listQuerySchema({ sortKeys: SORT_KEYS, filters: {} });

export type BrandNamesQuery = z.infer<typeof brandNamesQuerySchema>;

/** The query of `GET /brands` for a caller with `purchase.create`. */
export const brandCatalogQuerySchema = listQuerySchema({
  sortKeys: SORT_KEYS,
  filters: {
    /** Query values arrive as text: `true` or `false`. */
    includeInactive: z
      .enum(["true", "false"])
      .default("false")
      .transform((text) => text === "true"),
  },
});

export type BrandCatalogQuery = z.infer<typeof brandCatalogQuerySchema>;

export const brandNamesResponseSchema = listResponseSchema(brandNameItemSchema, noSummarySchema);

export type BrandNamesResponse = z.infer<typeof brandNamesResponseSchema>;

export const brandCatalogResponseSchema = listResponseSchema(brandSchema, noSummarySchema);

export type BrandCatalogResponse = z.infer<typeof brandCatalogResponseSchema>;
