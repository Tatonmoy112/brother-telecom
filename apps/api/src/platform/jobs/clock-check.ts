import { sql } from "drizzle-orm";

import { JobFailure } from "./job-runner.js";
import type { JobContext, JobDetail } from "./job-runner.js";

/** Authenticator codes are valid for 30 seconds; beyond this difference sign-in starts to fail. */
const MAX_DRIFT_MS = 10_000;

type ClockRow = { now_ms: number } & Record<string, unknown>;

/**
 * Compares the application server's clock with the database's (docs/08-lld.md §9). When they are
 * more than 10 seconds apart the run fails, which raises the alert: an Owner's authenticator codes
 * are checked against the application's clock, and they stop working when it is wrong.
 */
export const clockCheck = async ({ database, clock }: JobContext): Promise<JobDetail> => {
  const result = await database.transaction((tx) =>
    // Asked for as a number of milliseconds: a timestamp read through the query builder's
    // `execute` arrives as text, not as a date.
    tx.execute<ClockRow>(
      sql`SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS now_ms`,
    ),
  );
  const databaseNowMs = result.rows[0]?.now_ms;
  if (typeof databaseNowMs !== "number") {
    throw new TypeError("The database did not report its time as a number.");
  }
  // Positive: the application's clock is ahead of the database's.
  const driftMs = Math.round(clock.now().getTime() - databaseNowMs);
  if (Math.abs(driftMs) > MAX_DRIFT_MS) {
    throw new JobFailure({ driftMs });
  }
  return { driftMs };
};
