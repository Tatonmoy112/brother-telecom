import { z } from "zod";

import { businessDateSchema } from "../primitives/formats.schema.js";
import { idSchema } from "../primitives/id.schema.js";
import { trimmedText } from "../primitives/text.schema.js";

// Settings and lookups (document 07, API-SET-01 to 05; SRS §12, FR-SET-001 to 004).

/** The four suggestion lists, by the name of the variant field they belong to. */
export const SUGGESTION_LISTS = ["storage", "ram", "color", "region"] as const;

export type SuggestionList = (typeof SUGGESTION_LISTS)[number];

const BUSINESS_NAME_MAX = 120;
const PHONE_MAX = 30;
const ADDRESS_MAX = 250;
/** The warranty text and the terms are printed on an invoice. */
const INVOICE_TEXT_MAX = 2000;
const SUGGESTION_MAX = 40;
const SUGGESTIONS_PER_LIST = 50;
/** What an `int` column of the database holds. */
const INT_MAX = 2_147_483_647;

/** Typed in either case; stored in upper case, which is all the counter's table allows. */
const invoicePrefixSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9-]{1,10}$/)
  .transform((prefix) => prefix.toUpperCase());

/** A whole list, in the order it is shown. A value may be in it once, whatever its letter case. */
const suggestionListSchema = z
  .array(trimmedText(1, SUGGESTION_MAX))
  .max(SUGGESTIONS_PER_LIST)
  .refine((values) => new Set(values.map((value) => value.toLowerCase())).size === values.length, {
    message: "A value may be in a list only once.",
  });

const suggestionsSchema = z.strictObject({
  storage: z.array(z.string()),
  ram: z.array(z.string()),
  color: z.array(z.string()),
  region: z.array(z.string()),
});

/** Three boundaries of the stock-age report, each above the one before. */
const agingDaysSchema = z
  .tuple([z.int().min(1).max(INT_MAX), z.int().min(1).max(INT_MAX), z.int().min(1).max(INT_MAX)])
  .refine(([first, second, third]) => first < second && second < third, {
    message: "The three boundaries must increase.",
  });

/** The answer of `GET /settings` and of every settings edit: all three sections. */
export const settingsResponseSchema = z.strictObject({
  /** One version for all sections: an edit names it in `If-Match` (document 07 §1.3). */
  version: z.int().min(1),
  business: z.strictObject({
    name: z.string(),
    phone: z.string(),
    address: z.string(),
    logoFileId: idSchema.nullable(),
    /** Fixed (SRS §12); shown, never changed. */
    currency: z.literal("BDT"),
    timezone: z.literal("Asia/Dhaka"),
  }),
  invoicing: z.strictObject({
    invoicePrefix: z.string(),
    nextInvoiceNumber: z.int().min(1),
    warrantyText: z.string(),
    termsText: z.string(),
    staffPriceLimitPercent: z.int().min(0).max(100),
  }),
  inventory: z.strictObject({
    lowStockThreshold: z.int().min(0),
    agingDays: z.tuple([z.int(), z.int(), z.int()]),
    suggestions: suggestionsSchema,
  }),
});

export type SettingsResponse = z.infer<typeof settingsResponseSchema>;

/** True when a body names at least one thing to change. */
const hasAnyField = (body: object): boolean =>
  Object.values(body).some((value) => value !== undefined);

const NOTHING_TO_CHANGE = { message: "Nothing to change." };

/** The body of `PATCH /settings/business` (API-SET-02): only the fields to change. */
export const businessSettingsUpdateSchema = z
  .strictObject({
    name: trimmedText(1, BUSINESS_NAME_MAX).optional(),
    phone: trimmedText(0, PHONE_MAX).optional(),
    address: trimmedText(0, ADDRESS_MAX).optional(),
    /** The ID of an uploaded logo (API-SET-06), or null to remove the logo. */
    logoFileId: idSchema.nullable().optional(),
  })
  .refine(hasAnyField, NOTHING_TO_CHANGE);

export type BusinessSettingsUpdate = z.infer<typeof businessSettingsUpdateSchema>;

/** The body of `PATCH /settings/invoicing` (API-SET-03): only the fields to change. */
export const invoicingSettingsUpdateSchema = z
  .strictObject({
    invoicePrefix: invoicePrefixSchema.optional(),
    nextInvoiceNumber: z.int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
    warrantyText: trimmedText(0, INVOICE_TEXT_MAX).optional(),
    termsText: trimmedText(0, INVOICE_TEXT_MAX).optional(),
    staffPriceLimitPercent: z.int().min(0).max(100).optional(),
  })
  .refine(hasAnyField, NOTHING_TO_CHANGE);

export type InvoicingSettingsUpdate = z.infer<typeof invoicingSettingsUpdateSchema>;

/**
 * The body of `PATCH /settings/inventory` (API-SET-04): only the fields to change. A suggestion
 * list that is named is replaced as a whole; one that is not named is left as it is.
 */
export const inventorySettingsUpdateSchema = z
  .strictObject({
    lowStockThreshold: z.int().min(0).max(INT_MAX).optional(),
    agingDays: agingDaysSchema.optional(),
    suggestions: z
      .strictObject({
        storage: suggestionListSchema.optional(),
        ram: suggestionListSchema.optional(),
        color: suggestionListSchema.optional(),
        region: suggestionListSchema.optional(),
      })
      .refine(hasAnyField, NOTHING_TO_CHANGE)
      .optional(),
  })
  .refine(hasAnyField, NOTHING_TO_CHANGE);

export type InventorySettingsUpdate = z.infer<typeof inventorySettingsUpdateSchema>;

/** The answer of `GET /lookups` (API-SET-05): what every signed-in user's forms need. */
export const lookupsResponseSchema = z.strictObject({
  businessName: z.string(),
  suggestions: suggestionsSchema,
  /** Today in the shop's time zone. */
  today: businessDateSchema,
});

export type LookupsResponse = z.infer<typeof lookupsResponseSchema>;
