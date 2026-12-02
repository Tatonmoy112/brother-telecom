import type pg from "pg";

import type { Clock } from "../clock/clock.js";
import type { Database } from "../db/database.js";
import type { IdGenerator } from "../db/id-generator.js";
import { classifyDatabaseError } from "../errors/database-error.js";
import { describeError } from "../logging/describe-error.js";
import type { Logger } from "../logging/logger.js";

import type { Alerter } from "./alert.js";
import type { JobName } from "./job-schedules.js";
import type { Schedule } from "./schedule.js";

// Runs one scheduled job and records what became of it in `job_runs` (docs/08-lld.md §9).

/** What a job reports about its run: counts and kinds, never the contents of a row. */
export type JobDetail = Readonly<Record<string, unknown>> | undefined;

export type JobContext = {
  /** The ID of this run's `job_runs` row; also the "request ID" of any audit entry the job writes. */
  readonly runId: string;
  readonly database: Database;
  readonly clock: Clock;
  readonly logger: Logger;
};

export type Job = {
  readonly name: JobName;
  readonly schedule: Schedule;
  readonly work: (context: JobContext) => Promise<JobDetail>;
};

/** Thrown by a job that ran but found something wrong, to record what it found. */
export class JobFailure extends Error {
  override readonly name = "JobFailure";

  constructor(readonly detail: NonNullable<JobDetail>) {
    super("The job reported a failure.");
  }
}

/** `skipped`: another worker is running this job at this moment. */
type JobOutcome = "succeeded" | "failed" | "skipped";

export type JobRunner = {
  /** Runs the job now. Never throws: a failure is recorded, logged and alerted. */
  readonly run: (job: Job) => Promise<JobOutcome>;
  /** When the job was last started, whatever became of that run. */
  readonly lastStartedAt: (name: JobName) => Promise<Date | undefined>;
};

type RunnerParts = {
  readonly pool: pg.Pool;
  readonly database: Database;
  readonly clock: Clock;
  readonly newId: IdGenerator;
  readonly logger: Logger;
  readonly alert: Alerter;
};

/** One advisory lock per job name, in the database the job works on. */
const LOCK_NAME = (job: string): string => `bt-job:${job}`;

/** The detail as stored. Throws when it is not plain JSON. */
const toStoredDetail = (detail: JobDetail): string | null =>
  detail === undefined ? null : JSON.stringify(detail);

/** What is recorded about an error: what kind it was, never what it said. */
const failureDetail = (error: unknown): NonNullable<JobDetail> => {
  if (error instanceof JobFailure) {
    return error.detail;
  }
  const kind = classifyDatabaseError(error)?.kind;
  const type = error instanceof Error ? error.name : typeof error;
  return { error: kind === undefined ? { type } : { type, kind } };
};

/**
 * Runs the work while holding the job's advisory lock, or answers `skipped` when another worker
 * holds it. The lock belongs to one connection for as long as the job runs; if the worker dies,
 * the connection ends and the database frees the lock by itself.
 */
const underJobLock = async (
  pool: pg.Pool,
  logger: Logger,
  job: string,
  work: () => Promise<JobOutcome>,
): Promise<JobOutcome> => {
  const client = await pool.connect().catch((error: unknown) => {
    logger.error({ job, err: describeError(error) }, "job could not start");
    return undefined;
  });
  if (client === undefined) {
    return "failed";
  }
  let isBroken = false;
  const markBroken = (): void => {
    isBroken = true;
  };
  client.on("error", markBroken);
  try {
    const lock = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext($1)) AS locked",
      [LOCK_NAME(job)],
    );
    if (lock.rows[0]?.locked !== true) {
      logger.info({ job }, "job skipped: another worker is running it");
      return "skipped";
    }
    const outcome = await work();
    await client.query("SELECT pg_advisory_unlock(hashtext($1))", [LOCK_NAME(job)]);
    return outcome;
  } catch (error) {
    // The lock's connection failed. The job itself has finished or failed on its own.
    isBroken = true;
    logger.error({ job, err: describeError(error) }, "job lock connection lost");
    return "failed";
  } finally {
    client.off("error", markBroken);
    // A broken connection is closed, which also frees a lock it may still hold.
    client.release(isBroken ? true : undefined);
  }
};

export const createJobRunner = (parts: RunnerParts): JobRunner => {
  const { pool, clock, logger } = parts;

  const finish = async (runId: string, status: string, detail: string | null): Promise<void> => {
    await pool.query(
      "UPDATE job_runs SET status = $2, detail = $3::jsonb, finished_at = $4 WHERE id = $1",
      [runId, status, detail, clock.now()],
    );
  };

  /** The run itself, once this worker holds the job's lock. */
  const runLocked = async (job: Job): Promise<JobOutcome> => {
    const runId = parts.newId();
    try {
      await pool.query(
        "INSERT INTO job_runs (id, job, started_at, status) VALUES ($1, $2, $3, 'running')",
        [runId, job.name, clock.now()],
      );
      const detail = await job.work({ runId, database: parts.database, clock, logger });
      await finish(runId, "succeeded", toStoredDetail(detail));
      logger.info({ job: job.name, runId, detail }, "job succeeded");
      return "succeeded";
    } catch (error) {
      const detail = failureDetail(error);
      logger.error({ job: job.name, runId, err: describeError(error) }, "job failed");
      // Recording the failure can fail too (the database may be what is wrong); the alert must
      // go out either way.
      await finish(runId, "failed", JSON.stringify(detail)).catch((recordError: unknown) => {
        logger.error(
          { job: job.name, runId, err: describeError(recordError) },
          "job run not recorded",
        );
      });
      await parts.alert({ job: job.name, status: "failed", runId, detail });
      return "failed";
    }
  };

  return {
    run: (job) => underJobLock(pool, logger, job.name, () => runLocked(job)),

    lastStartedAt: async (name) => {
      const result = await pool.query<{ last: Date | null }>(
        "SELECT max(started_at) AS last FROM job_runs WHERE job = $1",
        [name],
      );
      return result.rows[0]?.last ?? undefined;
    },
  };
};
