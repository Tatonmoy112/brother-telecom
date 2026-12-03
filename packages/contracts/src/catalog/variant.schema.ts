import { z } from "zod";

import { flagFilterSchema, listQuerySchema } from "../lists/list-query.schema.js";
import { listResponseSchema, noSummarySchema } from "../lists/list-response.schema.js";
import { idSchema } from "../primitives/id.schema.js";
import { moneyMinorSchema } from "../primitives/money.schema.js";
import { trimmedText } from "../primitives/text.schema.js";

// Product variants (document 07 §2.5, API-CAT-08 to 10; SRS §3 field table, FR-CAT-003, 008).
// A variant is one combination of a model, ROM, RAM, colour and region (C-02: ROM, RAM and colour
// are required, region is optional).

/** ROM, for example `256 GB`. */
const storageSchema = trimmedText(1, 20);
/** RAM, for example `8 GB`. */
const ramSchema = trimmedText(1, 20);
const colorSchema = trimmedText(1, 30);
/** Empty means "not specified", and is a value like any other. */
const regionSchema = trimmedText(0, 30);
/** The maker's model code: up to 40 characters. An empty one is no code. */
const codeSchema = z
  .string()
  .trim()
  .max(40)
  .nullable()
  .transform((code) => (code === "" ? null : code));

/** The body of `POST /variants` (API-CAT-09). A new variant is active. */
export const variantCreateRequestSchema = z.strictObject({
  modelId: idSchema,
  storage: storageSchema,
  ram: ramSchema,
  color: colorSchema,
  region: regionSchema.default(""),
  code: codeSchema.default(null),
  /** Shown as a suggestion when a price is set; decides nothing. */
  suggestedPriceMinor: moneyMinorSchema.default(0n),
});

export type VariantCreateRequest = z.infer<typeof variantCreateRequestSchema>;

/**
 * The body of `PATCH /variants/{id}` (API-CAT-10): only the fields to change, and at least one.
 * A change of the model, ROM, RAM, colour or region needs the password entered again.
 */
export const variantUpdateRequestSchema = z
  .strictObject({
    modelId: idSchema.optional(),
    storage: storageSchema.optional(),
    ram: ramSchema.optional(),
    color: colorSchema.optional(),
    region: regionSchema.optional(),
    code: codeSchema.optional(),
    suggestedPriceMinor: moneyMinorSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Nothing to change.",
  });

export type VariantUpdateRequest = z.infer<typeof variantUpdateRequestSchema>;

const named = z.strictObject({ id: idSchema, name: z.string() });

/** A variant as a row of its model's variant table. */
export const variantRowSchema = z.strictObject({
  id: idSchema,
  storage: z.string(),
  ram: z.string(),
  color: z.string(),
  /** Empty when the variant has no region. */
  region: z.string(),
  code: z.string().nullable(),
  /** Whole poisha. */
  suggestedPriceMinor: z.int().min(0),
  isActive: z.boolean(),
  /** The version an edit must name in `If-Match` (document 07 §1.3). */
  version: z.int().min(1),
});

export type VariantRow = z.infer<typeof variantRowSchema>;

/** A variant as the list and the answer to a create or an edit carry it. */
export const variantSchema = variantRowSchema.extend({ model: named, brand: named });

export type Variant = z.infer<typeof variantSchema>;

/**
 * The query of `GET /variants` (API-CAT-08). `q` searches the brand, the model, the four
 * attributes and the code. `sort=model` orders by brand, model and then the attributes.
 */
export const variantListQuerySchema = listQuerySchema({
  sortKeys: ["model", "code"],
  filters: { modelId: idSchema.optional(), includeInactive: flagFilterSchema },
});

export type VariantListQuery = z.infer<typeof variantListQuerySchema>;

export const variantListResponseSchema = listResponseSchema(variantSchema, noSummarySchema);

export type VariantListResponse = z.infer<typeof variantListResponseSchema>;
