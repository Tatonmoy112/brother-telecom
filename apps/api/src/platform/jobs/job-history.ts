import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";

import type { Tx } from "../db/database.js";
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
