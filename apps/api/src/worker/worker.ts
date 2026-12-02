import { setTimeout as sleep } from "node:timers/promises";

import type { Clock } from "../platform/clock/clock.js";
import type { Job, JobRunner } from "../platform/jobs/job-runner.js";
import { isDue } from "../platform/jobs/schedule.js";
import { describeError } from "../platform/logging/describe-error.js";
import type { Logger } from "../platform/logging/logger.js";

// The loop of the worker process (docs/08-lld.md §9): every half minute, run the jobs that are
// due, one after another. Which jobs are due is read from `job_runs`, so the loop itself remembers
// nothing and can be stopped and started at any time.

export type Worker = {
  /** Starts no further job, waits for the one that is running, and returns. */
  readonly stop: () => Promise<void>;
};

type WorkerParts = {
  readonly jobs: readonly Job[];
  readonly runner: JobRunner;
  readonly clock: Clock;
  readonly logger: Logger;
  /** How long to wait between two looks at the schedule. */
  readonly tickMs?: number;
};

const TICK_MS = 30_000;

export const startWorker = ({ jobs, runner, clock, logger, tickMs }: WorkerParts): Worker => {
  const stopping = new AbortController();

  const runDueJobs = async (): Promise<void> => {
    for (const job of jobs) {
      if (stopping.signal.aborted) {
        return;
      }
      if (isDue(job.schedule, clock.now(), await runner.lastStartedAt(job.name))) {
        await runner.run(job);
      }
    }
  };

  const loop = async (): Promise<void> => {
    while (!stopping.signal.aborted) {
      // A look at the schedule that fails (the database is away) is tried again at the next tick.
      await runDueJobs().catch((error: unknown) => {
        logger.error({ err: describeError(error) }, "worker tick failed");
      });
      await sleep(tickMs ?? TICK_MS, undefined, { signal: stopping.signal }).catch(() => undefined);
    }
  };

  const running = loop();
  logger.info({ jobs: jobs.map((job) => job.name) }, "worker started");

  return {
    stop: async () => {
      stopping.abort();
      await running;
    },
  };
};
