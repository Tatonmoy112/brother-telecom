import type { ErrorCode } from "@bt/contracts";

import { AppError } from "../errors/app-error.js";

// Lets a fixed number of pieces of work run at once and makes the rest wait their turn.
//
// Two things use it: the snapshot reads, so that reports can never hold the connections commands
// need (docs/06-database-design.md §7.1, rule 2), and password hashing, so that a burst of
// sign-ins cannot exhaust the server's memory (docs/09-security.md §2.2).
//
// The count is kept in this process. That is the documented design: each limit is a share of this
// process's own resources, not a limit across servers.

export type Limiter = {
  /** Runs the work when a place is free. Refuses when it cannot wait, or has waited too long. */
  readonly run: <T>(work: () => Promise<T>) => Promise<T>;
};

type LimiterSettings = {
  /** How many may run at once. */
  readonly limit: number;
  /** How long one may wait for a place before it is refused. */
  readonly waitMs: number;
  /** How many may wait at once; a further one is refused immediately. No limit when absent. */
  readonly maxWaiting?: number;
  /** The error a refused caller gets. `SERVICE_UNAVAILABLE` when absent. */
  readonly refusal?: ErrorCode;
};

type Waiter = { readonly admit: () => void };

const isWholeNumber = (value: number, min: number): boolean =>
  Number.isInteger(value) && value >= min;

export const createLimiter = (settings: LimiterSettings): Limiter => {
  const { limit, waitMs, maxWaiting = Number.POSITIVE_INFINITY } = settings;
  if (!isWholeNumber(limit, 1)) {
    throw new RangeError("A limiter needs a whole number of places, at least one.");
  }
  if (maxWaiting !== Number.POSITIVE_INFINITY && !isWholeNumber(maxWaiting, 0)) {
    throw new RangeError("The number of waiting places is a whole number, zero or more.");
  }
  const refuse = (): AppError => new AppError(settings.refusal ?? "SERVICE_UNAVAILABLE");

  let running = 0;
  const queue: Waiter[] = [];

  /** Resolves when a place is taken for the caller; rejects when it may not or can no longer wait. */
  const takePlace = async (): Promise<void> => {
    if (running < limit) {
      running += 1;
      return;
    }
    if (queue.length >= maxWaiting) {
      throw refuse();
    }
    let timer: NodeJS.Timeout | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        const waiter: Waiter = { admit: resolve };
        queue.push(waiter);
        timer = setTimeout(() => {
          // Leave the queue, so a place is never handed to a caller that has already been refused.
          queue.splice(queue.indexOf(waiter), 1);
          reject(refuse());
        }, waitMs);
      });
    } finally {
      clearTimeout(timer);
    }
  };

  /** Hands the place straight to the one that has waited longest, or frees it. */
  const givePlaceBack = (): void => {
    const next = queue.shift();
    if (next === undefined) {
      running -= 1;
    } else {
      next.admit();
    }
  };

  return {
    run: async (work) => {
      await takePlace();
      try {
        return await work();
      } finally {
        givePlaceBack();
      }
    },
  };
};
