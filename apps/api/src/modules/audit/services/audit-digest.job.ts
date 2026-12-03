import { lastSuccessDetail } from "../../../platform/jobs/job-history.js";
import type { Job, JobContext, JobDetail } from "../../../platform/jobs/job-runner.js";
import { JOB_SCHEDULES } from "../../../platform/jobs/job-schedules.js";

import { auditDigestOf, digestDaysDue, digestObjectOf } from "./audit-digest.js";

// The job that writes each day's audit digest to the backup bucket (docs/08-lld.md §9).

/**
 * Where the digests go: the backup bucket, which the server can add to and nothing more. The
 * job only ever writes; the comparison is made away from the server (document 11 §5.4).
 */
export type DigestStore = {
  readonly put: (key: string, bytes: Buffer, mime: string) => Promise<void>;
};

const NAME = "audit_digest";

/**
 * Digests every day that is due and stores each as one object. How far it came is the `through`
 * of its detail, which the next run starts after: the worker cannot read the bucket to find out.
 *
 * A failure of the storage or the database is passed on, so the run fails and alerts, and the
 * next run covers the same days again. A day stored twice has the same content both times.
 */
const digestDueDays = async (
  { database, clock, logger }: JobContext,
  store: DigestStore | undefined,
): Promise<JobDetail> => {
  const last = await database.transaction((tx) => lastSuccessDetail(tx, NAME));
  const lastThrough = last?.["through"];
  const days = digestDaysDue(clock.now(), lastThrough);
  let entries = 0;
  for (const day of days) {
    // Each day in a transaction of its own; the write to the storage is outside it.
    const digest = await database.transaction((tx) => auditDigestOf(tx, day), { timeouts: "job" });
    const object = digestObjectOf(digest);
    await store?.put(object.key, object.body, object.mime);
    entries += digest.count;
  }
  if (store === undefined) {
    logger.warn({ days: days.length }, "audit digest computed but not stored: no backup bucket");
  }
  return {
    from: days[0] ?? null,
    through: days.at(-1) ?? (typeof lastThrough === "string" ? lastThrough : null),
    days: days.length,
    entries,
    stored: store !== undefined,
  };
};

/** The daily audit digest. Without a store, as on a developer's machine, nothing is written. */
export const auditDigestJob = (store: DigestStore | undefined): Job => ({
  name: NAME,
  schedule: JOB_SCHEDULES.audit_digest,
  work: (context) => digestDueDays(context, store),
});
