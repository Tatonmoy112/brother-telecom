import { compareDates } from "@bt/domain";
import { z } from "zod";

import { listQuerySchema } from "../lists/list-query.schema.js";
import { listResponseSchema, noSummarySchema } from "../lists/list-response.schema.js";
import { businessDateSchema } from "../primitives/formats.schema.js";
import { idSchema } from "../primitives/id.schema.js";

// The audit history (document 07, API-AUD-01 to 03; SRS FR-AUD-004): the list, one entry with
// its values before and after, and the filters the list and its export share.

const ACTION_PART = /^[a-z][a-z0-9_]*$/;

/** `sale.confirm`, `customer_return.void`: at least two lower-case words joined by dots. */
const isAction = (action: string): boolean => {
  const parts = action.split(".");
  return parts.length >= 2 && parts.every((part) => ACTION_PART.test(part));
};

/** An action as the audit writer accepts it. */
const actionSchema = z.string().max(100).refine(isAction, "VALIDATION_FAILED");

const filters = {
  /** The first day of the shop to show, included. */
  from: businessDateSchema.optional(),
  /** The last day of the shop to show, included. */
  to: businessDateSchema.optional(),
  /** One action, exactly. */
  action: actionSchema.optional(),
  /** The user who acted. */
  actorId: idSchema.optional(),
};

const listQuery = listQuerySchema({ sortKeys: ["occurredAt"], filters });

type DateRange = { readonly from?: string | undefined; readonly to?: string | undefined };

const isInOrder = ({ from, to }: DateRange): boolean =>
  from === undefined || to === undefined || compareDates(from, to) <= 0;

const outOfOrder = { path: ["to"], message: "VALIDATION_FAILED" };

/** The query of `GET /audit`. The search looks at the reference, the action and the reason. */
export const auditListQuerySchema = listQuery.refine(isInOrder, outOfOrder);

export type AuditListQuery = z.infer<typeof auditListQuerySchema>;

/** The query of `GET /audit/export`: the list's filters without pages, for it has every row. */
export const auditExportQuerySchema = listQuery
  .omit({ page: true, pageSize: true })
  .refine(isInOrder, outOfOrder);

export type AuditExportQuery = z.infer<typeof auditExportQuerySchema>;

const actorSchema = z.strictObject({ id: idSchema, name: z.string(), login: z.string() });

const entryShape = {
  id: idSchema,
  /** When it happened, by the database's clock. */
  occurredAt: z.iso.datetime(),
  action: z.string(),
  entityType: z.string(),
  entityId: idSchema.nullable(),
  /** The code a person knows the record by, such as the invoice number; empty when none. */
  reference: z.string(),
  reason: z.string(),
  /** Who did it; null for the worker and the recovery tool. */
  actor: actorSchema.nullable(),
};

/** An entry as the list shows it: without its values and without the address. */
export const auditEntrySchema = z.strictObject(entryShape);

export type AuditEntryItem = z.infer<typeof auditEntrySchema>;

export const auditListResponseSchema = listResponseSchema(auditEntrySchema, noSummarySchema);

export type AuditListResponse = z.infer<typeof auditListResponseSchema>;

/** One entry in full (API-AUD-02). */
export const auditEntryDetailSchema = z.strictObject({
  ...entryShape,
  /** For an edit: the fields as they were. */
  before: z.unknown().nullable(),
  /** The fields as they are now. */
  after: z.unknown().nullable(),
  /** The ID of the request that wrote it, the same as in the log. */
  requestId: z.string(),
  /** The address the request came from. */
  ip: z.string().nullable(),
});

export type AuditEntryDetail = z.infer<typeof auditEntryDetailSchema>;
