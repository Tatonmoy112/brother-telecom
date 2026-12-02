import type pg from "pg";

import type { Clock } from "../clock/clock.js";
import { subtractMs } from "../clock/shop-time.js";

import { JOB_SCHEDULES } from "./job-schedules.js";
import { intervalMs } from "./schedule.js";

/**
 * True when every scheduled job of this build has a successful run that finished within twice its
 * interval (docs/11-deployment-operations.md §7). A worker that has stopped cannot report its own
 * failure; the API reads `job_runs` so that an outside monitor notices.
 */
export const jobsAreHealthy = async (pool: pg.Pool, clock: Clock): Promise<boolean> => {
  const result = await pool.query<{ job: string; last: Date }>(
    "SELECT job, max(finished_at) AS last FROM job_runs WHERE status = 'succeeded' GROUP BY job",
  );
  const lastSuccess = new Map(result.rows.map((row) => [row.job, row.last]));
  const now = clock.now();

  return Object.entries(JOB_SCHEDULES).every(([job, schedule]) => {
    const last = lastSuccess.get(job);
    const oldestAllowed = subtractMs(now, 2 * intervalMs(schedule));
    return last !== undefined && last.getTime() >= oldestAllowed.getTime();
  });
};
