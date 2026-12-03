import { and, asc, desc, eq, gte, ilike, lt, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import { auditLog } from "../../../platform/db/schema/index.js";

// Reading the audit history (docs/08-lld.md §7). Every function takes the transaction it runs
// in; none starts one. Nothing here writes: `AuditService.record` is the only writer.

/** Which entries: every part is optional, and all that are given must hold. */
export type AuditFilter = {
  /** Text to find in the reference, the action or the reason. */
  readonly q?: string | undefined;
  /** Entries written at this moment or later. */
  readonly from?: Date | undefined;
  /** Entries written before this moment. */
  readonly before?: Date | undefined;
  readonly action?: string | undefined;
  readonly actorId?: string | undefined;
};

/** Which part of the matching entries, in which order. */
export type AuditSlice = {
  readonly isDescending: boolean;
  readonly limit: number;
  readonly offset: number;
};

/** In a search, `%`, `_` and `\` are what the user typed, not wildcards (SRS FR-GEN-018). */
const containing = (text: string): string => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

const matching = (filter: AuditFilter): SQL | undefined => {
  const pattern = filter.q === undefined || filter.q === "" ? undefined : containing(filter.q);
  return and(
    filter.from === undefined ? undefined : gte(auditLog.occurredAt, filter.from),
    filter.before === undefined ? undefined : lt(auditLog.occurredAt, filter.before),
    filter.action === undefined ? undefined : eq(auditLog.action, filter.action),
    filter.actorId === undefined ? undefined : eq(auditLog.actorId, filter.actorId),
    pattern === undefined
      ? undefined
      : or(
          ilike(auditLog.reference, pattern),
          ilike(auditLog.action, pattern),
          ilike(auditLog.reason, pattern),
        ),
  );
};

const LINE = {
  id: auditLog.id,
  occurredAt: auditLog.occurredAt,
  actorId: auditLog.actorId,
  action: auditLog.action,
  entityType: auditLog.entityType,
  entityId: auditLog.entityId,
  reference: auditLog.reference,
  reason: auditLog.reason,
};

/** An entry as a list shows it: without its values, its request and its address. */
export type AuditLine = {
  readonly id: string;
  readonly occurredAt: Date;
  readonly actorId: string | null;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string | null;
  readonly reference: string;
  readonly reason: string;
};

/**
 * A part of the matching entries, by time. Entries of the same instant are ordered by their ID,
 * so the order is the same on every page.
 */
export const findLines = async (
  tx: Tx,
  filter: AuditFilter,
  slice: AuditSlice,
): Promise<AuditLine[]> => {
  const direction = slice.isDescending ? desc : asc;
  return tx
    .select(LINE)
    .from(auditLog)
    .where(matching(filter))
    .orderBy(direction(auditLog.occurredAt), direction(auditLog.id))
    .limit(slice.limit)
    .offset(slice.offset);
};

/** How many entries match. */
export const countLines = (tx: Tx, filter: AuditFilter): Promise<number> =>
  tx.$count(auditLog, matching(filter));

/** An entry in full. */
export type AuditDetail = AuditLine & {
  readonly before: unknown;
  readonly after: unknown;
  readonly requestId: string;
  /** The address as text, without a network mask. */
  readonly ip: string | null;
};

export const findDetail = async (tx: Tx, id: string): Promise<AuditDetail | undefined> => {
  const [row] = await tx
    .select({
      ...LINE,
      before: auditLog.before,
      after: auditLog.after,
      requestId: auditLog.requestId,
      ip: sql<string | null>`host(${auditLog.ip})`,
    })
    .from(auditLog)
    .where(eq(auditLog.id, id));
  return row;
};
