import { and, count, desc, eq, gte, inArray, isNull, lt, max, or, sql } from "drizzle-orm";

import { SHOP_TIME_ZONE } from "../../../platform/clock/clock.js";
import type { Tx } from "../../../platform/db/database.js";
import { securityEvents, users } from "../../../platform/db/schema/index.js";

// What the security notice reads and writes in the tables of this module (docs/08-lld.md §6.2d).
// The audit history and the job runs are read through their owners, not here.

/** Security events of one kind, about one account, on one shop day. */
export type EventGroup = {
  readonly kind: string;
  readonly userId: string | null;
  readonly count: number;
  readonly latest: Date;
};

type Window = {
  /** From this moment on. */
  readonly from: Date;
  /** Before this moment; no bound when left out. */
  readonly before?: Date;
};

/**
 * The security events of the given kinds in a window of time, as one group for each kind, account
 * and shop day, the newest first. A day is a day in the shop's time zone.
 */
export const findEventGroups = async (
  tx: Tx,
  query: Window & { readonly kinds: readonly string[]; readonly limit: number },
): Promise<EventGroup[]> => {
  const shopDay = sql`(${securityEvents.occurredAt} AT TIME ZONE ${SHOP_TIME_ZONE})::date`;
  const latest = max(securityEvents.occurredAt);
  const rows = await tx
    .select({
      kind: securityEvents.kind,
      userId: securityEvents.userId,
      count: count(),
      latest,
    })
    .from(securityEvents)
    .where(
      and(
        inArray(securityEvents.kind, [...query.kinds]),
        gte(securityEvents.occurredAt, query.from),
        query.before === undefined ? undefined : lt(securityEvents.occurredAt, query.before),
      ),
    )
    .groupBy(securityEvents.kind, securityEvents.userId, shopDay)
    .orderBy(desc(latest))
    .limit(query.limit);
  // A group has at least one event, so it has a latest one.
  return rows.flatMap((row) => (row.latest === null ? [] : [{ ...row, latest: row.latest }]));
};

/** A user as a notice names them. */
export type NamedUser = { readonly id: string; readonly name: string; readonly login: string };

/** The names of the users with these IDs, by ID. An ID nobody has is simply not in the answer. */
export const findNames = async (
  tx: Tx,
  ids: readonly string[],
): Promise<Map<string, NamedUser>> => {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({ id: users.id, name: users.name, login: users.login })
    .from(users)
    .where(inArray(users.id, [...ids]));
  return new Map(rows.map((row) => [row.id, row]));
};

/** When the Owner last acknowledged their notice, and when their account was created. */
export const findNoticeMark = async (
  tx: Tx,
  userId: string,
): Promise<{ acknowledgedAt: Date | null; createdAt: Date } | undefined> => {
  const [row] = await tx
    .select({ acknowledgedAt: users.noticesAcknowledgedAt, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.id, userId));
  return row;
};

/** Moves the Owner's mark forward to `to`. `false` when it already stands there or further on. */
export const advanceNoticeMark = async (tx: Tx, userId: string, to: Date): Promise<boolean> => {
  const moved = await tx
    .update(users)
    .set({ noticesAcknowledgedAt: to })
    .where(
      and(
        eq(users.id, userId),
        or(isNull(users.noticesAcknowledgedAt), lt(users.noticesAcknowledgedAt, to)),
      ),
    )
    .returning({ id: users.id });
  return moved.length === 1;
};
