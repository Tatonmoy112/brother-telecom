import { AppError } from "../errors/app-error.js";

// Lets a fixed number of pieces of work run at once and makes the rest wait their turn.
// The snapshot reads use it so that reports can never hold the connections commands need
// (docs/06-database-design.md §7.1, rule 2).
//
// The count is kept in this process. That is the documented design: the limit is a share of this
// process's own connection pool, not a limit across servers.

export type Limiter = {
  /** Runs the work when a place is free. Refuses with `SERVICE_UNAVAILABLE` after the wait limit. */
  readonly run: <T>(work: () => Promise<T>) => Promise<T>;
};

type LimiterSettings = {
  /** How many may run at once. */
  readonly limit: number;
  /** How long one may wait for a place before it is refused. */
  readonly waitMs: number;
};

type Waiter = { readonly admit: () => void };

export const createLimiter = ({ limit, waitMs }: LimiterSettings): Limiter => {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("A limiter needs a whole number of places, at least one.");
  }

  let running = 0;
  const queue: Waiter[] = [];

  /** Resolves when a place is taken for the caller; rejects when the wait was too long. */
  const takePlace = async (): Promise<void> => {
    if (running < limit) {
      running += 1;
      return;
    }
    let timer: NodeJS.Timeout | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        const waiter: Waiter = { admit: resolve };
        queue.push(waiter);
        timer = setTimeout(() => {
          // Leave the queue, so a place is never handed to a caller that has already been refused.
          queue.splice(queue.indexOf(waiter), 1);
          reject(new AppError("SERVICE_UNAVAILABLE"));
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
