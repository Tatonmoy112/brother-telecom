import { z } from "zod";

import { listQuerySchema } from "../lists/list-query.schema.js";
import { listResponseSchema, noSummarySchema } from "../lists/list-response.schema.js";
import { mobileSchema } from "../primitives/formats.schema.js";
import { idSchema } from "../primitives/id.schema.js";
import { trimmedText } from "../primitives/text.schema.js";

// Suppliers (document 07 §2.3, API-SUP-01 to 04, 08, 09; SRS §5 field table, FR-SUP-001, 002).
// Name, mobile and address are required (C-01). The mobile is brought to its stored form before
// it is checked (FR-GEN-007), so the parsed value is what the database holds.

/** The supplier's or the business's name: 1 to 120 characters, one supplier (C-33). */
const nameSchema = trimmedText(1, 120);
/** Who to ask for at the supplier: up to 80 characters, and empty when there is none. */
const contactPersonSchema = trimmedText(0, 80);
const addressSchema = trimmedText(1, 250);
/** Internal notes: up to 500 characters. Shown only to those who see costs. */
const notesSchema = trimmedText(0, 500);

/** The body of `POST /suppliers` (API-SUP-02). A new supplier is active and is given its code. */
export const supplierCreateRequestSchema = z.strictObject({
  name: nameSchema,
  contactPerson: contactPersonSchema.default(""),
  phone: mobileSchema,
  address: addressSchema,
  notes: notesSchema.default(""),
});

export type SupplierCreateRequest = z.infer<typeof supplierCreateRequestSchema>;

/** The body of `PATCH /suppliers/{id}` (API-SUP-04): only the fields to change, at least one. */
export const supplierUpdateRequestSchema = z
  .strictObject({
    name: nameSchema.optional(),
    contactPerson: contactPersonSchema.optional(),
    phone: mobileSchema.optional(),
    address: addressSchema.optional(),
    notes: notesSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Nothing to change.",
  });

export type SupplierUpdateRequest = z.infer<typeof supplierUpdateRequestSchema>;

/** A supplier as one who holds `cost.view` gets it: the list, the profile, create and edit. */
export const supplierSchema = z.strictObject({
  id: idSchema,
  /** The code people know the supplier by, for example `SUP-000012` (FR-GEN-016). */
  code: z.string(),
  name: z.string(),
  contactPerson: z.string(),
  /** The mobile in its stored form, `01XXXXXXXXX`. */
  phone: z.string(),
  address: z.string(),
  notes: z.string(),
  isActive: z.boolean(),
  /** The version an edit must name in `If-Match` (document 07 §1.3). */
  version: z.int().min(1),
});

export type Supplier = z.infer<typeof supplierSchema>;

/**
 * A supplier in the lookup of the purchase form (API-SUP-08): what staff with purchase entry may
 * know of a supplier, and nothing more (document 09 §3, BR-AUTH-04).
 */
export const supplierNameSchema = z.strictObject({
  id: idSchema,
  name: z.string(),
  phone: z.string(),
  address: z.string(),
});

export type SupplierName = z.infer<typeof supplierNameSchema>;

/**
 * The answer of a create or an edit to one who may manage suppliers but does not hold
 * `cost.view`: the lookup's fields, the switch and the version. No contact person, notes or code.
 */
export const supplierOutlineSchema = supplierNameSchema.extend({
  isActive: z.boolean(),
  version: z.int().min(1),
});

export type SupplierOutline = z.infer<typeof supplierOutlineSchema>;

const SUPPLIER_STATUSES = ["active", "inactive"] as const;

/**
 * The query of `GET /suppliers` (API-SUP-01). `q` searches the name, the mobile and the address.
 * `status` left out shows suppliers of both statuses.
 */
export const supplierListQuerySchema = listQuerySchema({
  sortKeys: ["name", "code"],
  filters: { status: z.enum(SUPPLIER_STATUSES).optional() },
});

export type SupplierListQuery = z.infer<typeof supplierListQuerySchema>;

/**
 * The query of `GET /suppliers/export` (API-SUP-09): the list's search, status and sort, without
 * pages, for the file has every matching supplier.
 */
export const supplierExportQuerySchema = supplierListQuerySchema.omit({
  page: true,
  pageSize: true,
});

export type SupplierExportQuery = z.infer<typeof supplierExportQuerySchema>;

export const supplierListResponseSchema = listResponseSchema(supplierSchema, noSummarySchema);

export type SupplierListResponse = z.infer<typeof supplierListResponseSchema>;

/** The query of `GET /suppliers/lookup` (API-SUP-08): active suppliers only, so no status. */
export const supplierLookupQuerySchema = listQuerySchema({ sortKeys: ["name"], filters: {} });

export type SupplierLookupQuery = z.infer<typeof supplierLookupQuerySchema>;

export const supplierLookupResponseSchema = listResponseSchema(supplierNameSchema, noSummarySchema);

export type SupplierLookupResponse = z.infer<typeof supplierLookupResponseSchema>;
