import { z } from "zod";

import { listQuerySchema } from "../lists/list-query.schema.js";
import { listResponseSchema, noSummarySchema } from "../lists/list-response.schema.js";
import { mobileSchema } from "../primitives/formats.schema.js";
import { idSchema } from "../primitives/id.schema.js";
import { reasonSchema, trimmedText } from "../primitives/text.schema.js";

// Customers (document 07 §2.4, API-CUS-01 to 04, 07, 08; SRS §9 field table, FR-CUS-001 to 007).
// Name, mobile and address are required (C-01). The mobile is brought to its stored form before
// it is checked (FR-GEN-007), so the parsed value is what the database holds. The mobile is what
// identifies a customer: names may repeat.

/** The customer's name: 1 to 120 characters. Two customers may have one name. */
const nameSchema = trimmedText(1, 120);
const addressSchema = trimmedText(1, 250);
/** Notes: up to 500 characters, and empty when there are none. */
const notesSchema = trimmedText(0, 500);

/** The longest address the mail standards allow. */
const EMAIL_MAX_LENGTH = 254;
/** The basic format of SRS §9: something, an `@`, something with a dot in it, and no spaces. */
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/** An email address, kept as it was typed. A customer without one has `null`, never empty text. */
const emailSchema = z.string().trim().max(EMAIL_MAX_LENGTH).regex(EMAIL_FORMAT).nullable();

/** The body of `POST /customers` (API-CUS-02). A new customer is active and is given its code. */
export const customerCreateRequestSchema = z.strictObject({
  name: nameSchema,
  phone: mobileSchema,
  email: emailSchema.default(null),
  address: addressSchema,
  notes: notesSchema.default(""),
});

export type CustomerCreateRequest = z.infer<typeof customerCreateRequestSchema>;

/**
 * The body of `PATCH /customers/{id}` (API-CUS-04): only the fields to change, at least one.
 * `email: null` removes the email. `isActive` is for an Owner to change (document 09 §3.1); the
 * service decides that, for it needs the present value.
 */
export const customerUpdateRequestSchema = z
  .strictObject({
    name: nameSchema.optional(),
    phone: mobileSchema.optional(),
    email: emailSchema.optional(),
    address: addressSchema.optional(),
    notes: notesSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Nothing to change.",
  });

export type CustomerUpdateRequest = z.infer<typeof customerUpdateRequestSchema>;

/**
 * The body of `POST /customers/{id}/redact` (API-CUS-08): why the customer is redacted. What is
 * cleared is not chosen: it is always the address, the email and the notes (SRS FR-CUS-005).
 */
export const customerRedactRequestSchema = z.strictObject({ reason: reasonSchema });

export type CustomerRedactRequest = z.infer<typeof customerRedactRequestSchema>;

/**
 * A customer as everyone who sells gets it: the list, one customer, create and edit. There is
 * one view (document 09 §3): staff see every customer and every field, on screen.
 */
export const customerSchema = z.strictObject({
  id: idSchema,
  /** The code people know the customer by, for example `CUS-000012` (FR-GEN-016). */
  code: z.string(),
  name: z.string(),
  /** The mobile in its stored form, `01XXXXXXXXX`. */
  phone: z.string(),
  email: z.string().nullable(),
  /** Empty only on a redacted customer (FR-CUS-005). */
  address: z.string(),
  notes: z.string(),
  isActive: z.boolean(),
  /**
   * When an Owner redacted the customer, and `null` for every other customer. A redacted customer
   * cannot be chosen for a sale until an Owner restores it (FR-CUS-006). The reason is not here:
   * it is in the audit history.
   */
  redactedAt: z.iso.datetime().nullable(),
  /** The version an edit must name in `If-Match` (document 07 §1.3). */
  version: z.int().min(1),
});

export type Customer = z.infer<typeof customerSchema>;

const CUSTOMER_STATUSES = ["active", "inactive"] as const;

/**
 * The query of `GET /customers` (API-CUS-01). `q` searches the name, the mobile and the address.
 * `status` left out shows customers of both statuses.
 */
export const customerListQuerySchema = listQuerySchema({
  sortKeys: ["name", "code"],
  filters: { status: z.enum(CUSTOMER_STATUSES).optional() },
});

export type CustomerListQuery = z.infer<typeof customerListQuerySchema>;

/**
 * The query of `GET /customers/export` (API-CUS-07): the list's search, status and sort, without
 * pages, for the file has every matching customer.
 */
export const customerExportQuerySchema = customerListQuerySchema.omit({
  page: true,
  pageSize: true,
});

export type CustomerExportQuery = z.infer<typeof customerExportQuerySchema>;

export const customerListResponseSchema = listResponseSchema(customerSchema, noSummarySchema);

export type CustomerListResponse = z.infer<typeof customerListResponseSchema>;
