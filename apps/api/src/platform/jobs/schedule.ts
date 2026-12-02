import { latestShopTime, startOfHour } from "../clock/shop-time.js";

// When a job should run (docs/11-deployment-operations.md §8).
//
// Nothing here remembers anything. Whether a job is due is worked out from the time now and the
// start of its last run, which is a row in `job_runs`. So a worker that was down at 04:00 runs the
// job when it comes back, and a worker that restarts does not run it a second time.

export type Schedule =
  /** At the start of every hour. */
  | { readonly kind: "hourly" }
  /** Once a day, at this time in the shop (Asia/Dhaka), written `HH:MM`. */
  | { readonly kind: "daily"; readonly at: string };

const HOUR_MS = 3_600_000;

/** How long lies between two runs. The health check allows a job twice this. */
export const intervalMs = (schedule: Schedule): number =>
  schedule.kind === "hourly" ? HOUR_MS : 24 * HOUR_MS;

/** The most recent instant, at or before `now`, at which the job should have started. */
export const latestDueAt = (schedule: Schedule, now: Date): Date =>
  schedule.kind === "hourly" ? startOfHour(now) : latestShopTime(schedule.at, now);

/**
 * True when the job has not been started since it last fell due. A run that failed still counts:
 * it has raised its alert, and the job is tried again in its next period, not in a loop.
 */
export const isDue = (schedule: Schedule, now: Date, lastStartedAt: Date | undefined): boolean =>
  lastStartedAt === undefined || lastStartedAt.getTime() < latestDueAt(schedule, now).getTime();
