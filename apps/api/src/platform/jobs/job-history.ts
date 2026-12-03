import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";

import type { Clock } from "../clock/clock.js";
import { subtractDays } from "../clock/shop-time.js";
import type { Database, Tx } from "../db/database.js";
import { jobRuns } from "../db/schema/index.js";

// Reading `job_runs` for those who need to know what failed (docs/08-lld.md §9). The table belongs
// to the job runner; a module that wants its history asks here, and does not query it itself.

/** A run that ended in failure, and when. */
export type FailedRun = { readonly job: string; readonly at: Date };

type Query = {
  /** The jobs to look at, by the name they run under. */
  readonly jobs: readonly string[];
  /** Runs that ended at this moment or later. */
  readonly from: Date;
  /** Runs that ended before this moment; no bound when left out. */
  readonly before?: Date;
  readonly limit: number;
};

/** The failed runs of the named jobs in a window of time, the newest first. */
export const failedRuns = async (tx: Tx, query: Query): Promise<FailedRun[]> => {
  if (query.jobs.length === 0) {
    return [];
  }
  // A run that failed has an end; the start stands in for one written without it.
  const endedAt = sql`coalesce(${jobRuns.finishedAt}, ${jobRuns.startedAt})`;
  return tx
    .select({ job: jobRuns.job, at: endedAt.mapWith(jobRuns.startedAt) })
    .from(jobRuns)
    .where(
      and(
        eq(jobRuns.status, "failed"),
        inArray(jobRuns.job, [...query.jobs]),
        gte(endedAt, query.from),
        query.before === undefined ? undefined : lt(endedAt, query.before),
      ),
    )
    .orderBy(desc(endedAt), desc(jobRuns.id))
    .limit(query.limit);
};

/** A job run is kept for a year (docs/08-lld.md §9). */
const JOB_RUN_RETENTION_DAYS = 365;

/**
 * Deletes the job runs that started more than a year ago, whatever became of them, and returns
 * how many. The run that is doing the deleting started just now, so it is never among them.
 */
export const purgeJobRuns = async (database: Database, clock: Clock): Promise<number> => {
  const before = subtractDays(clock.now(), JOB_RUN_RETENTION_DAYS);
  const result = await database.transaction(
    (tx) => tx.delete(jobRuns).where(lt(jobRuns.startedAt, before)),
    { timeouts: "job" },
  );
  return result.rowCount ?? 0;
};
