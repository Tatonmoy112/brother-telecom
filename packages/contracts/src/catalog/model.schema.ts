import { z } from "zod";

import { flagFilterSchema, listQuerySchema } from "../lists/list-query.schema.js";
import { listResponseSchema, noSummarySchema } from "../lists/list-response.schema.js";
import { idSchema } from "../primitives/id.schema.js";
import { trimmedText } from "../primitives/text.schema.js";

import { variantRowSchema } from "./variant.schema.js";

// Product models (document 07 §2.5, API-CAT-04 to 07; SRS FR-CAT-002, 004).

/** A model's name: 1 to 80 characters, one model within its brand. */
const modelNameSchema = trimmedText(1, 80);

/** Free text about a model: up to 500 characters, and empty when there is none. */
const modelNotesSchema = trimmedText(0, 500);

/** The ID of an uploaded product image (API-SET-06), or `null` for no image. */
const imageFileIdSchema = idSchema.nullable();

/** The body of `POST /models` (API-CAT-05). A new model is active. */
export const modelCreateRequestSchema = z.strictObject({
  brandId: idSchema,
  name: modelNameSchema,
  notes: modelNotesSchema.default(""),
  imageFileId: imageFileIdSchema.default(null),
});

export type ModelCreateRequest = z.infer<typeof modelCreateRequestSchema>;

/** The body of `PATCH /models/{id}` (API-CAT-07): only the fields to change, and at least one. */
export const modelUpdateRequestSchema = z
  .strictObject({
    brandId: idSchema.optional(),
    name: modelNameSchema.optional(),
    notes: modelNotesSchema.optional(),
    imageFileId: imageFileIdSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Nothing to change.",
  });

export type ModelUpdateRequest = z.infer<typeof modelUpdateRequestSchema>;

/** A model as the list, the detail, and the answer to a create or an edit carry it. */
export const modelSchema = z.strictObject({
  id: idSchema,
  brand: z.strictObject({ id: idSchema, name: z.string() }),
  name: z.string(),
  notes: z.string(),
  imageFileId: idSchema.nullable(),
  isActive: z.boolean(),
  /** The version an edit must name in `If-Match` (document 07 §1.3). */
  version: z.int().min(1),
  /** How many variants the model has, active or not. */
  variantCount: z.int().min(0),
});

export type Model = z.infer<typeof modelSchema>;

/** The answer of `GET /models/{id}` (API-CAT-06): the model with its variant table. */
export const modelDetailSchema = modelSchema.extend({
  /** Every variant of the model, active or not, in the order of its attributes. */
  variants: z.array(variantRowSchema),
});

export type ModelDetail = z.infer<typeof modelDetailSchema>;

/**
 * The query of `GET /models` (API-CAT-04). `q` searches the model's name and its brand's name;
 * `sort=brand` orders by the brand's name and, within a brand, by the model's.
 */
export const modelListQuerySchema = listQuerySchema({
  sortKeys: ["name", "brand"],
  filters: { brandId: idSchema.optional(), includeInactive: flagFilterSchema },
});

export type ModelListQuery = z.infer<typeof modelListQuerySchema>;

export const modelListResponseSchema = listResponseSchema(modelSchema, noSummarySchema);

export type ModelListResponse = z.infer<typeof modelListResponseSchema>;
