import type { Schedule } from "./schedule.js";

/**
 * The scheduled jobs this build contains, with their times (docs/08-lld.md §9,
 * docs/11-deployment-operations.md §8). The worker runs them; the API's `/api/health/jobs`
 * expects each of them to have succeeded lately.
 *
 * The other jobs of document 08 §9 join this list with the module that owns their data.
 */
export const JOB_SCHEDULES = {
  reconciliation: { kind: "daily", at: "02:00" },
  purge_idempotency: { kind: "daily", at: "04:00" },
  clock_check: { kind: "hourly" },
  purge_sessions: { kind: "hourly" },
  purge_security_events: { kind: "daily", at: "04:10" },
  /** 01:00 UTC: one hour after the UTC day it digests has ended. */
  audit_digest: { kind: "daily", at: "07:00" },
} as const satisfies Record<string, Schedule>;

export type JobName = keyof typeof JOB_SCHEDULES;
