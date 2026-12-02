import { JobFailure } from "../../platform/jobs/job-runner.js";
import type { Job } from "../../platform/jobs/job-runner.js";
import { JOB_SCHEDULES } from "../../platform/jobs/job-schedules.js";

import { reconcile } from "./reconcile.js";

/**
 * The nightly reconciliation (docs/08-lld.md §9). Every check runs in one transaction with the
 * longer limits of a job. When any check finds something wrong the run fails, which alerts; its
 * detail names the checks and the counts, never the rows.
 */
export const reconciliationJob: Job = {
  name: "reconciliation",
  schedule: JOB_SCHEDULES.reconciliation,
  work: async ({ database }) => {
    const result = await database.transaction(reconcile, { timeouts: "job" });
    if (Object.keys(result.failed).length > 0) {
      throw new JobFailure(result);
    }
    return result;
  },
};
