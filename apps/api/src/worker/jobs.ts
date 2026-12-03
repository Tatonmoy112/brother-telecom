import { auditDigestJob } from "../modules/audit/services/audit-digest.job.js";
import type { DigestStore } from "../modules/audit/services/audit-digest.job.js";
import { createS3Storage } from "../modules/files/services/s3-storage.js";
import {
  purgeSecurityEvents,
  purgeSessionsAndAttempts,
  recordClockDrift,
} from "../modules/iam/services/access-purge.js";
import type { Config } from "../platform/config/config.js";
import type { IdGenerator } from "../platform/db/id-generator.js";
import { purgeIdempotencyKeys } from "../platform/idempotency/purge.js";
import { clockCheck } from "../platform/jobs/clock-check.js";
import { purgeJobRuns } from "../platform/jobs/job-history.js";
import { JobFailure } from "../platform/jobs/job-runner.js";
import type { Job, JobContext, JobDetail } from "../platform/jobs/job-runner.js";
import { JOB_SCHEDULES } from "../platform/jobs/job-schedules.js";
import { describeError } from "../platform/logging/describe-error.js";

import { reconciliationJob } from "./reconciliation/job.js";

/**
 * The clock check, and the security event of a clock that is wrong (docs/08-lld.md §9). The check
 * belongs to the platform and the event to the access module, which the platform may not use, so
 * the two meet here. The check's failure is passed on as it is: the run fails and the alert goes
 * out whether or not the event could be written.
 */
const clockCheckWithEvent = async (context: JobContext, newId: IdGenerator): Promise<JobDetail> => {
  try {
    return await clockCheck(context);
  } catch (error) {
    const driftMs = error instanceof JobFailure ? error.detail["driftMs"] : undefined;
    if (typeof driftMs === "number") {
      await recordClockDrift(context.database, { id: newId(), driftMs }).catch((cause: unknown) => {
        context.logger.error(
          { err: describeError(cause) },
          "clock drift event could not be written",
        );
      });
    }
    throw error;
  }
};

/**
 * The backup bucket as the audit digest sees it: somewhere to put an object. The bucket is part
 * of the installation and is never created from here; its settings name no region, so the
 * files bucket's is used. `undefined` on a developer's machine, where there is no such bucket.
 */
const digestStoreOf = (config: Config): DigestStore | undefined => {
  if (config.backup === undefined) {
    return undefined;
  }
  const { endpoint, bucket, accessKeyId, secretAccessKey } = config.backup;
  const storage = createS3Storage(
    { endpoint, bucket, accessKeyId, secretAccessKey, region: config.storage.region },
    { canCreateBucket: false },
  );
  return { put: storage.put };
};

/**
 * The jobs the worker runs: each schedule of `JOB_SCHEDULES` with its work. A job's work belongs
 * to the module that owns the data it touches; this list only puts them together.
 */
export const buildJobs = (config: Config, newId: IdGenerator): readonly Job[] => [
  {
    name: "clock_check",
    schedule: JOB_SCHEDULES.clock_check,
    work: (context) => clockCheckWithEvent(context, newId),
  },
  {
    name: "purge_sessions",
    schedule: JOB_SCHEDULES.purge_sessions,
    work: async ({ database, clock }) => ({ ...(await purgeSessionsAndAttempts(database, clock)) }),
  },
  {
    name: "purge_idempotency",
    schedule: JOB_SCHEDULES.purge_idempotency,
    work: async ({ database, clock }) => ({
      deleted: await purgeIdempotencyKeys(database, clock, config.idempotencyRetentionDays),
    }),
  },
  {
    // Two tables, two owners: the security events of the access module, the runs of the job runner.
    name: "purge_security_events",
    schedule: JOB_SCHEDULES.purge_security_events,
    work: async ({ database, clock }) => ({
      securityEvents: await purgeSecurityEvents(database, clock),
      jobRuns: await purgeJobRuns(database, clock),
    }),
  },
  reconciliationJob,
  auditDigestJob(digestStoreOf(config)),
];
