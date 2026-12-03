import { addDays, compareDates, isBusinessDate } from "@bt/domain";
import { sql } from "drizzle-orm";

import { subtractMs } from "../../../platform/clock/shop-time.js";
import type { Tx } from "../../../platform/db/database.js";

// The daily digest of the audit history (docs/06-database-design.md §4.9; docs/09-security.md §7).
// The application cannot change an audit entry, but whoever holds the schema owner's credential
// can. The count and hash of each day's entries, kept where the server cannot change them, are
// what makes such a change show when the two are compared away from the server.

/** One UTC day of the audit history: how many entries, and the SHA-256 of them in hex. */
export type AuditDigest = {
  /** The UTC day, `YYYY-MM-DD`. */
  readonly day: string;
  readonly count: number;
  readonly sha256: string;
};

type DigestRow = { count: string; sha256: string } & Record<string, unknown>;

/**
 * The digest of one UTC day: the query of document 06 §4.9, unchanged. Every value is rendered by
 * a fixed expression, so the result does not depend on the session's time zone or date style. A
 * day without entries has count 0 and the hash of the empty text.
 */
export const auditDigestOf = async (tx: Tx, day: string): Promise<AuditDigest> => {
  const result = await tx.execute<DigestRow>(sql`
    SELECT count(*)::text AS count,
           encode(sha256(convert_to(coalesce(string_agg(
             concat_ws('|', id, floor(extract(epoch from occurred_at) * 1000000)::bigint,
                       coalesce(actor_id::text, ''), action, entity_type, coalesce(entity_id::text, ''),
                       reference, reason, coalesce(before::text, ''), coalesce(after::text, ''),
                       request_id, coalesce(host(ip), '')),
             E'\n' ORDER BY id), ''), 'UTF8')), 'hex') AS sha256
    FROM audit_log
    WHERE occurred_at >= ${day}::date::timestamp AT TIME ZONE 'UTC'
      AND occurred_at <  (${day}::date + 1)::timestamp AT TIME ZONE 'UTC'
  `);
  const row = result.rows[0];
  if (row === undefined) {
    throw new Error("The digest query returned no row.");
  }
  return { day, count: Number(row.count), sha256: row.sha256 };
};

/** A day is digested no sooner than this after it ended, so no transaction begun in it is open. */
const SETTLE_MS = 60 * 60 * 1000;

/**
 * The most days one run covers. A worker that was down for longer leaves the older days without a
 * digest; the monthly comparison (docs/11-deployment-operations.md §5.4) looks at one month.
 */
export const DIGEST_MAX_DAYS = 35;

/** The UTC day an instant falls in. */
const utcDayOf = (instant: Date): string => instant.toISOString().slice(0, 10);

/**
 * The UTC days a run at `now` must digest, the oldest first: every day after the last one a
 * successful run covered, up to the latest day that ended at least an hour ago.
 *
 * `lastThrough` comes from the stored detail of an earlier run, so it is checked: anything that is
 * not a day already due is treated as no earlier run, and then only the latest day is covered.
 */
export const digestDaysDue = (now: Date, lastThrough: unknown): string[] => {
  const latest = addDays(utcDayOf(subtractMs(now, SETTLE_MS)), -1);
  const isUsable =
    typeof lastThrough === "string" &&
    isBusinessDate(lastThrough) &&
    compareDates(lastThrough, latest) <= 0;
  if (!isUsable) {
    return [latest];
  }
  const earliest = addDays(latest, 1 - DIGEST_MAX_DAYS);
  const afterLast = addDays(lastThrough, 1);
  const days: string[] = [];
  let day = compareDates(afterLast, earliest) < 0 ? earliest : afterLast;
  while (compareDates(day, latest) <= 0) {
    days.push(day);
    day = addDays(day, 1);
  }
  return days;
};

/** A digest as it is stored. */
export type DigestObject = {
  readonly key: string;
  readonly body: Buffer;
  readonly mime: string;
};

/**
 * The object that holds a day's digest. Its bytes depend on the digest alone, so writing a day a
 * second time stores the same content.
 */
export const digestObjectOf = (digest: AuditDigest): DigestObject => ({
  key: `audit-digests/${digest.day}.json`,
  body: Buffer.from(
    `${JSON.stringify({ day: digest.day, count: digest.count, sha256: digest.sha256 })}\n`,
    "utf8",
  ),
  mime: "application/json",
});
