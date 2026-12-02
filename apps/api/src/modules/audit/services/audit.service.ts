import { Inject, Injectable } from "@nestjs/common";
import { and, desc, gte, inArray, lt } from "drizzle-orm";

import { findRequest, findRequestActor } from "../../../platform/context/request-context.js";
import type { Tx } from "../../../platform/db/database.js";
import { NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { auditLog } from "../../../platform/db/schema/index.js";

import { toAuditJson } from "./audit-values.js";

/** What happened, to what (docs/09-security.md §7). */
export type AuditEntry = {
  /** What was done, as `thing.verb`: `sale.confirm`, `customer.update`, `auth.login`. */
  readonly action: string;
  readonly entityType: string;
  readonly entityId?: string;
  /** The code a person knows the record by, such as the invoice number. Empty when there is none. */
  readonly reference: string;
  readonly reason?: string;
  /** For an edit: the fields as they were. Never a password, hash, secret, token or code. */
  readonly before?: unknown;
  /** The fields as they are now. For a document, which is never edited, this is all there is. */
  readonly after?: unknown;
};

/** Who is writing, for work that is not a request: a worker job, the recovery tool. */
export type AuditSource = {
  /** What to store as the request ID, such as the ID of the job run. */
  readonly requestId: string;
  readonly actorId?: string;
};

/** An entry as it is read back. */
export type AuditRecord = {
  readonly occurredAt: Date;
  readonly actorId: string | null;
  readonly action: string;
  readonly entityId: string | null;
  readonly reference: string;
  readonly reason: string;
  readonly after: unknown;
};

/** Which entries to read: by action, in a window of time. */
export type AuditQuery = {
  readonly actions: readonly string[];
  /** Entries written at this moment or later. */
  readonly from: Date;
  /** Entries written before this moment; no bound when left out. */
  readonly before?: Date;
  readonly limit: number;
};

const ACTION_PART = /^[a-z][a-z0-9_]*$/;

/** `sale.confirm`, `customer_return.void`: at least two lower-case words joined by dots. */
const isAction = (action: string): boolean => {
  const parts = action.split(".");
  return parts.length >= 2 && parts.every((part) => ACTION_PART.test(part));
};

type Origin = {
  readonly requestId: string;
  readonly actorId: string | null;
  readonly ip: string | null;
};

/** Who is writing and under which ID: the named source, or else the request being served. */
const originOf = (source: AuditSource | undefined): Origin => {
  if (source !== undefined) {
    // An address belongs to a request; a named source has none.
    return { requestId: source.requestId, actorId: source.actorId ?? null, ip: null };
  }
  const request = findRequest();
  if (request === undefined) {
    throw new Error("An audit entry written outside a request must name its source.");
  }
  return {
    requestId: request.requestId,
    actorId: findRequestActor() ?? null,
    ip: request.ip === "" ? null : request.ip,
  };
};

/**
 * Writes the audit log (ADR-0010). This is the only writer of `audit_log`; the table is
 * append-only for the application role, and its time is set by the database.
 *
 * It is also where another module reads the history from: a module does not query a table it
 * does not own (docs/05-architecture.md B.3).
 */
@Injectable()
export class AuditService {
  constructor(@Inject(NEW_ID) private readonly newId: IdGenerator) {}

  /**
   * Records one entry inside the caller's transaction, so the entry exists if and only if the
   * change it describes was committed.
   *
   * Inside a request the actor, the request ID and the address come from the request. Outside one
   * the caller must name its `source`.
   */
  async record(tx: Tx, entry: AuditEntry, source?: AuditSource): Promise<void> {
    if (!isAction(entry.action)) {
      throw new TypeError("An audit action is written thing.verb, in lower case.");
    }
    await tx.insert(auditLog).values({
      id: this.newId(),
      ...originOf(source),
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      reference: entry.reference,
      reason: entry.reason?.trim() ?? "",
      before: toAuditJson(entry.before, "before") ?? null,
      after: toAuditJson(entry.after, "after") ?? null,
    });
  }

  /**
   * The entries of the named actions in a window of time, the newest first. For a module that has
   * to show what happened, such as the Owner's security notice (docs/08-lld.md §6.2d).
   */
  async entriesByAction(tx: Tx, query: AuditQuery): Promise<AuditRecord[]> {
    if (query.actions.length === 0) {
      return [];
    }
    return tx
      .select({
        occurredAt: auditLog.occurredAt,
        actorId: auditLog.actorId,
        action: auditLog.action,
        entityId: auditLog.entityId,
        reference: auditLog.reference,
        reason: auditLog.reason,
        after: auditLog.after,
      })
      .from(auditLog)
      .where(
        and(
          inArray(auditLog.action, [...query.actions]),
          gte(auditLog.occurredAt, query.from),
          query.before === undefined ? undefined : lt(auditLog.occurredAt, query.before),
        ),
      )
      .orderBy(desc(auditLog.occurredAt), desc(auditLog.id))
      .limit(query.limit);
  }
}
