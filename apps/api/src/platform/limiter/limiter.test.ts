import { describe, expect, it } from "vitest";

import { AppError } from "../errors/app-error.js";

import { createLimiter } from "./limiter.js";

/** A piece of work the test finishes by hand. */
type Job = {
  readonly run: () => Promise<string>;
  readonly finish: (value?: string) => void;
  readonly fail: (error: unknown) => void;
  started: boolean;
};

const job = (): Job => {
  let finish: (value: string) => void = () => undefined;
  let fail: (error: unknown) => void = () => undefined;
  const promise = new Promise<string>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  const self: Job = {
    started: false,
    run: () => {
      self.started = true;
      return promise;
    },
    finish: (value = "done") => {
      finish(value);
    },
    fail: (error) => {
      fail(error);
    },
  };
  return self;
};

/** Lets every promise that is ready run. */
const settle = async (): Promise<void> => {
  await new Promise((resolve) => setImmediate(resolve));
};

describe("createLimiter", () => {
  it("returns what the work returns", async () => {
    const limiter = createLimiter({ limit: 3, waitMs: 1000 });

    await expect(limiter.run(() => Promise.resolve(7))).resolves.toBe(7);
  });

  it("runs up to the limit at once and makes the next one wait", async () => {
    const limiter = createLimiter({ limit: 3, waitMs: 5000 });
    const jobs = [job(), job(), job(), job()] as const;
    const results = jobs.map((each) => limiter.run(each.run));
    await settle();

    expect(jobs.map((each) => each.started)).toEqual([true, true, true, false]);

    jobs[1].finish("second");
    await settle();

    expect(jobs[3].started).toBe(true);

    jobs[0].finish();
    jobs[2].finish();
    jobs[3].finish("fourth");
    await expect(Promise.all(results)).resolves.toEqual(["done", "second", "done", "fourth"]);
  });

  it("serves those who wait in the order they came", async () => {
    const limiter = createLimiter({ limit: 1, waitMs: 5000 });
    const first = job();
    const order: string[] = [];
    const running = limiter.run(first.run);
    const waiting = ["a", "b", "c"].map((name) =>
      limiter.run(() => {
        order.push(name);
        return Promise.resolve(name);
      }),
    );
    await settle();

    expect(order).toEqual([]);

    first.finish();
    await Promise.all([running, ...waiting]);

    expect(order).toEqual(["a", "b", "c"]);
  });

  it("refuses with 503 the one that has waited as long as allowed", async () => {
    const limiter = createLimiter({ limit: 1, waitMs: 30 });
    const first = job();
    const late = job();
    const running = limiter.run(first.run);

    const refusal = await limiter.run(late.run).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(AppError);
    expect((refusal as AppError).code).toBe("SERVICE_UNAVAILABLE");
    expect(late.started).toBe(false);

    first.finish();
    await running;
  });

  it("does not hand a slot to one that has already given up", async () => {
    const limiter = createLimiter({ limit: 1, waitMs: 30 });
    const first = job();
    const gaveUp = job();
    const running = limiter.run(first.run);
    await limiter.run(gaveUp.run).catch(() => undefined);

    first.finish();
    await running;
    await settle();

    expect(gaveUp.started).toBe(false);
    // The slot is free again for the next caller.
    await expect(limiter.run(() => Promise.resolve("next"))).resolves.toBe("next");
  });

  it("frees the slot when the work fails, and passes the failure on unchanged", async () => {
    const limiter = createLimiter({ limit: 1, waitMs: 1000 });
    const failure = new Error("the report query failed");

    await expect(limiter.run(() => Promise.reject(failure))).rejects.toBe(failure);
    await expect(
      limiter.run(() => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    await expect(limiter.run(() => Promise.resolve("after"))).resolves.toBe("after");
  });

  it("does not let a waiter that was served keep the process alive or be refused later", async () => {
    const limiter = createLimiter({ limit: 1, waitMs: 40 });
    const first = job();
    const second = job();
    const running = limiter.run(first.run);
    const queued = limiter.run(second.run);

    first.finish();
    await running;
    await settle();
    // Longer than the wait limit: the second is running, so its wait is over and cannot expire.
    await new Promise((resolve) => setTimeout(resolve, 80));
    second.finish("served");

    await expect(queued).resolves.toBe("served");
  });

  it("survives many more callers than slots", async () => {
    const limiter = createLimiter({ limit: 3, waitMs: 5000 });
    let active = 0;
    let most = 0;

    const results = await Promise.all(
      Array.from({ length: 200 }, (_unused, index) =>
        limiter.run(async () => {
          active += 1;
          most = Math.max(most, active);
          await settle();
          active -= 1;
          return index;
        }),
      ),
    );

    expect(most).toBe(3);
    expect(results).toHaveLength(200);
    expect(results[199]).toBe(199);
  });

  it.each([0, -1, 1.5])("refuses to be built with a limit of %s", (limit) => {
    expect(() => createLimiter({ limit, waitMs: 100 })).toThrow(RangeError);
  });

  describe("with a limit on how many may wait", () => {
    it("lets that many wait and refuses the next at once, with the error it was told to use", async () => {
      const limiter = createLimiter({
        limit: 1,
        waitMs: 5000,
        maxWaiting: 2,
        refusal: "RATE_LIMITED",
      });
      const [first, second, third] = [job(), job(), job()];
      const running = limiter.run(first.run);
      const waiting = [limiter.run(second.run), limiter.run(third.run)];
      await settle();

      const started = performance.now();
      const refused = await limiter.run(job().run).catch((error: unknown) => error);

      expect(performance.now() - started).toBeLessThan(50);
      expect(refused).toBeInstanceOf(AppError);
      expect((refused as AppError).code).toBe("RATE_LIMITED");

      first.finish();
      second.finish();
      third.finish();
      await Promise.all([running, ...waiting]);
    });

    it("has room again as soon as one that waited is served", async () => {
      const limiter = createLimiter({
        limit: 1,
        waitMs: 5000,
        maxWaiting: 1,
        refusal: "RATE_LIMITED",
      });
      const [first, second, third] = [job(), job(), job()];
      const running = limiter.run(first.run);
      const waiting = limiter.run(second.run);
      await settle();
      first.finish();
      await running;
      await settle();

      const next = limiter.run(third.run);
      second.finish();
      third.finish("third");

      await expect(waiting).resolves.toBe("done");
      await expect(next).resolves.toBe("third");
    });

    it("with no waiting allowed, refuses whenever every place is taken", async () => {
      const limiter = createLimiter({
        limit: 2,
        waitMs: 5000,
        maxWaiting: 0,
        refusal: "RATE_LIMITED",
      });
      const [first, second] = [job(), job()];
      const running = [limiter.run(first.run), limiter.run(second.run)];
      await settle();

      await expect(limiter.run(job().run)).rejects.toBeInstanceOf(AppError);

      first.finish();
      second.finish();
      await Promise.all(running);
    });

    it("uses the same error when the wait itself runs out", async () => {
      const limiter = createLimiter({
        limit: 1,
        waitMs: 30,
        maxWaiting: 5,
        refusal: "RATE_LIMITED",
      });
      const first = job();
      const running = limiter.run(first.run);

      const refused = await limiter.run(job().run).catch((error: unknown) => error);

      expect((refused as AppError).code).toBe("RATE_LIMITED");
      first.finish();
      await running;
    });

    it.each([-1, 1.5])("refuses to be built with %s waiting places", (maxWaiting) => {
      expect(() => createLimiter({ limit: 1, waitMs: 100, maxWaiting })).toThrow(RangeError);
    });
  });
});
