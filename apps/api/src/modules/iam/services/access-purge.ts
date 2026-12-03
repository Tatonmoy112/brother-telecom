import { and, eq, lt, lte, or, sql } from "drizzle-orm";

import type { Clock } from "../../../platform/clock/clock.js";
import { subtractDays, subtractMs } from "../../../platform/clock/shop-time.js";
import type { Database } from "../../../platform/db/database.js";
import {
  loginAttempts,
  loginChallenges,
  securityEvents,
} from "../../../platform/db/schema/index.js";
import {
  FAILED_ATTEMPT_RETENTION_MS,
  SECURITY_EVENT_RETENTION_DAYS,
  SIGN_IN_MEMORY_DAYS,
} from "../iam.constants.js";

import { SESSION_LIFETIMES } from "./session-token.js";

// The housekeeping of the access tables (docs/08-lld.md §9; docs/09-security.md §2.4, §2.5, §7).
// The worker runs these on a schedule. They delete only rows that can no longer be used for
// anything; no business record and no audit entry is ever touched.

/** How many rows of each kind a purge deleted. */
type AccessPurge = {
  readonly sessions: number;
  readonly challenges: number;
  readonly attempts: number;
};

/**
 * Deletes what the hourly purge is for:
 *
 * - sessions that can no longer be used: past their end, or idle too long for the role their user
 *   has now. This is the rule of the session guard (`isSessionLive`), so the purge never removes
 *   a session a request would still be served on;
 * - sign-in challenges past their five minutes, used or not;
 * - failed sign-in attempts older than 24 hours, and successful ones older than 90 days. The
 *   successful ones are how an address is known to have been seen before.
 */
export const purgeSessionsAndAttempts = (
  database: Database,
  clock: Clock,
): Promise<AccessPurge> => {
  const now = clock.now();
  const ownerIdleSince = subtractMs(now, SESSION_LIFETIMES.owner.idleMs).toISOString();
  const staffIdleSince = subtractMs(now, SESSION_LIFETIMES.staff.idleMs).toISOString();
  const failedBefore = subtractMs(now, FAILED_ATTEMPT_RETENTION_MS);
  const succeededBefore = subtractDays(now, SIGN_IN_MEMORY_DAYS);

  return database.transaction(
    async (tx) => {
      const sessions = await tx.execute(sql`
        DELETE FROM sessions s
         USING users u
         WHERE u.id = s.user_id
           AND (s.expires_at <= ${now.toISOString()}::timestamptz
                OR s.last_seen_at <= CASE u.role
                                       WHEN 'owner' THEN ${ownerIdleSince}::timestamptz
                                       ELSE ${staffIdleSince}::timestamptz
                                     END)`);
      const challenges = await tx
        .delete(loginChallenges)
        .where(lte(loginChallenges.expiresAt, now));
      const attempts = await tx
        .delete(loginAttempts)
        .where(
          or(
            and(eq(loginAttempts.succeeded, false), lt(loginAttempts.attemptedAt, failedBefore)),
            and(eq(loginAttempts.succeeded, true), lt(loginAttempts.attemptedAt, succeededBefore)),
          ),
        );
      return {
        sessions: sessions.rowCount ?? 0,
        challenges: challenges.rowCount ?? 0,
        attempts: attempts.rowCount ?? 0,
      };
    },
    { timeouts: "job" },
  );
};

/** Deletes security events older than 90 days (docs/09-security.md §7) and returns how many. */
export const purgeSecurityEvents = async (database: Database, clock: Clock): Promise<number> => {
  const before = subtractDays(clock.now(), SECURITY_EVENT_RETENTION_DAYS);
  const result = await database.transaction(
    (tx) => tx.delete(securityEvents).where(lt(securityEvents.occurredAt, before)),
    { timeouts: "job" },
  );
  return result.rowCount ?? 0;
};

/**
 * Records that the application server's clock and the database's are too far apart: authenticator
 * codes fail when the server's clock is wrong, and the Owners are told in their notice.
 *
 * The event is timed by the database (the column's default), because the application's clock is
 * the one in doubt.
 */
export const recordClockDrift = async (
  database: Database,
  drift: { readonly id: string; readonly driftMs: number },
): Promise<void> => {
  await database.transaction((tx) =>
    tx
      .insert(securityEvents)
      .values({ id: drift.id, kind: "clock_drift", detail: { driftMs: drift.driftMs } }),
  );
};
