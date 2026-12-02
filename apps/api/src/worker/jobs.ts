import type { Config } from "../platform/config/config.js";
import { purgeIdempotencyKeys } from "../platform/idempotency/purge.js";
import { clockCheck } from "../platform/jobs/clock-check.js";
import type { Job } from "../platform/jobs/job-runner.js";
import { JOB_SCHEDULES } from "../platform/jobs/job-schedules.js";

import { reconciliationJob } from "./reconciliation/job.js";

/**
 * The jobs the worker runs: each schedule of `JOB_SCHEDULES` with its work. A job's work belongs
 * to the module that owns the data it touches; this list only puts them together.
 */
export const buildJobs = (config: Config): readonly Job[] => [
  { name: "clock_check", schedule: JOB_SCHEDULES.clock_check, work: clockCheck },
  {
    name: "purge_idempotency",
    schedule: JOB_SCHEDULES.purge_idempotency,
    work: async ({ database, clock }) => ({
      deleted: await purgeIdempotencyKeys(database, clock, config.idempotencyRetentionDays),
    }),
  },
  reconciliationJob,
];
