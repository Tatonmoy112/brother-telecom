import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";

import { sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { systemClock } from "../../src/platform/clock/clock.js";
import type { Clock } from "../../src/platform/clock/clock.js";
import { fixedClock } from "../../src/platform/clock/fixed-clock.js";
import { parseConfig } from "../../src/platform/config/config.js";
import { createDatabase } from "../../src/platform/db/database.js";
import { createIdGenerator } from "../../src/platform/db/id-generator.js";
import { applyMigrations } from "../../src/platform/db/migrate.js";
import { purgeIdempotencyKeys } from "../../src/platform/idempotency/purge.js";
import type { Alert } from "../../src/platform/jobs/alert.js";
import { clockCheck } from "../../src/platform/jobs/clock-check.js";
import { createJobRunner, JobFailure } from "../../src/platform/jobs/job-runner.js";
import type { Job, JobRunner } from "../../src/platform/jobs/job-runner.js";
import { createLogger } from "../../src/platform/logging/logger.js";
import { buildJobs } from "../../src/worker/jobs.js";
import { reconciliationJob } from "../../src/worker/reconciliation/job.js";
import { startApp, testEnv } from "../support/app.js";
import { gate, openPool, pause } from "../support/platform.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";

// Document 08 §9. `job_runs` and the advisory locks are shared by everything in one database, so
// these tests have a database of their own.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);

const pool = openPool({ max: 6, connectionString: own.appUrl });
const db = createDatabase(pool);

type Harness = { runner: JobRunner; alerts: Alert[]; logText: () => string };

const harness = (clock: Clock = systemClock): Harness => {
  const alerts: Alert[] = [];
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk.toString("utf8"));
      done();
    },
  });
  const runner = createJobRunner({
    pool,
    database: db,
    clock,
    newId: createIdGenerator(clock),
    logger: createLogger({ level: "debug", release: "test" }, destination),
    alert: (alert) => {
      alerts.push(alert);
      return Promise.resolve();
    },
  });
  return { runner, alerts, logText: () => chunks.join("") };
};

type Run = {
  id: string;
  job: string;
  status: string;
  detail: unknown;
  started_at: Date;
  finished_at: Date | null;
};

const runsOf = async (job: string): Promise<Run[]> => {
  const result = await pool.query<Run>("select * from job_runs where job = $1 order by id", [job]);
  return result.rows;
};

const clearRuns = async (): Promise<void> => {
  await pool.query("delete from job_runs");
};

const job = (name: Job["name"], work: Job["work"]): Job => ({
  name,
  schedule: { kind: "hourly" },
  work,
});

describe("the job runner", () => {
  it("records a run as running while it works and as succeeded afterwards", async () => {
    await clearRuns();
    const { runner, alerts } = harness();
    const working = gate();
    const finish = gate();

    const outcome = runner.run(
      job("clock_check", async () => {
        working.open();
        await finish.opened;
        return { checked: 3 };
      }),
    );
    await working.opened;
    const during = await runsOf("clock_check");
    finish.open();

    expect(await outcome).toBe("succeeded");
    expect(during).toMatchObject([{ status: "running", finished_at: null }]);
    const after = await runsOf("clock_check");
    expect(after).toMatchObject([{ status: "succeeded", detail: { checked: 3 } }]);
    expect(after[0]?.finished_at).toBeInstanceOf(Date);
    expect(alerts).toEqual([]);
  });

  it("stamps a run with the application's clock", async () => {
    await clearRuns();
    const { runner } = harness(fixedClock("2026-12-02T22:00:05.000Z"));

    await runner.run(job("clock_check", () => Promise.resolve(undefined)));

    const [run] = await runsOf("clock_check");
    expect(run?.started_at.toISOString()).toBe("2026-12-02T22:00:05.000Z");
    expect(await runner.lastStartedAt("clock_check")).toEqual(run?.started_at);
    expect(await runner.lastStartedAt("purge_idempotency")).toBeUndefined();
  });

  it("gives the work its run ID and the database", async () => {
    await clearRuns();
    const { runner } = harness();
    let seen = "";

    await runner.run(
      job("clock_check", async (context) => {
        seen = context.runId;
        await context.database.transaction((tx) => tx.execute(sql`select 1`));
        return undefined;
      }),
    );

    expect((await runsOf("clock_check"))[0]?.id).toBe(seen);
  });

  it("records a failure, alerts, and carries on", async () => {
    await clearRuns();
    const { runner, alerts, logText } = harness();

    const outcome = await runner.run(
      job("clock_check", () =>
        Promise.reject(new Error("could not reach Rahim Uddin 01711111111")),
      ),
    );

    expect(outcome).toBe("failed");
    const [run] = await runsOf("clock_check");
    expect(run).toMatchObject({ status: "failed", detail: { error: { type: "Error" } } });
    expect(run?.finished_at).toBeInstanceOf(Date);
    expect(alerts).toEqual([
      { job: "clock_check", status: "failed", runId: run?.id, detail: run?.detail },
    ]);
    // What failed is in the log for the developer; a job's detail and alert never hold row contents.
    expect(logText()).toContain("job failed");
    expect(JSON.stringify([run, alerts])).not.toContain("Rahim");
  });

  it("keeps the detail a job gives with its failure", async () => {
    await clearRuns();
    const { runner, alerts } = harness();

    await runner.run(job("clock_check", () => Promise.reject(new JobFailure({ driftMs: 11_000 }))));

    expect((await runsOf("clock_check"))[0]).toMatchObject({
      status: "failed",
      detail: { driftMs: 11_000 },
    });
    expect(alerts[0]?.detail).toEqual({ driftMs: 11_000 });
  });

  it("records the kind of a database failure, not its words", async () => {
    await clearRuns();
    const { runner } = harness();

    await runner.run(
      job("clock_check", async (context) => {
        await context.database.transaction((tx) => tx.execute(sql`select ${"hunter2secret"}::int`));
        return undefined;
      }),
    );

    const [run] = await runsOf("clock_check");
    expect(run?.status).toBe("failed");
    expect(JSON.stringify(run)).not.toContain("hunter2secret");
  });

  it("fails a job whose detail is not plain JSON, instead of storing something else", async () => {
    await clearRuns();
    const { runner, alerts } = harness();

    const outcome = await runner.run(job("clock_check", () => Promise.resolve({ count: 5n })));

    expect(outcome).toBe("failed");
    expect((await runsOf("clock_check"))[0]?.status).toBe("failed");
    expect(alerts).toHaveLength(1);
  });

  it("runs a job once when two workers start it at the same moment", async () => {
    await clearRuns();
    const [one, two] = [harness(), harness()];
    const working = gate();
    const finish = gate();
    let runs = 0;
    const slow = job("purge_idempotency", async () => {
      runs += 1;
      working.open();
      await finish.opened;
      return undefined;
    });

    const first = one.runner.run(slow);
    await working.opened;
    const second = await two.runner.run(slow);
    finish.open();

    expect(second).toBe("skipped");
    expect(await first).toBe("succeeded");
    expect(runs).toBe(1);
    expect(await runsOf("purge_idempotency")).toHaveLength(1);
  });

  it("runs different jobs side by side", async () => {
    await clearRuns();
    const { runner } = harness();
    const finish = gate();
    const started = [gate(), gate()] as const;

    const both = Promise.all([
      runner.run(
        job("clock_check", async () => {
          started[0].open();
          await finish.opened;
          return undefined;
        }),
      ),
      runner.run(
        job("purge_idempotency", async () => {
          started[1].open();
          await finish.opened;
          return undefined;
        }),
      ),
    ]);
    await Promise.all(started.map((each) => each.opened));
    finish.open();

    expect(await both).toEqual(["succeeded", "succeeded"]);
  });

  it("frees the lock after a success and after a failure", async () => {
    await clearRuns();
    const { runner } = harness();

    const outcomes = [
      await runner.run(job("clock_check", () => Promise.resolve(undefined))),
      await runner.run(job("clock_check", () => Promise.reject(new Error("x")))),
      await runner.run(job("clock_check", () => Promise.resolve(undefined))),
    ];

    expect(outcomes).toEqual(["succeeded", "failed", "succeeded"]);
    expect(await runsOf("clock_check")).toHaveLength(3);
  });

  it("frees the lock when the worker's connection is cut in the middle of a job", async () => {
    await clearRuns();
    const { runner } = harness();
    const killer = openPool({ max: 1, connectionString: own.appUrl });

    const first = await runner.run(
      job("clock_check", async () => {
        // End every other session of this database: the one holding the lock among them.
        await killer.query(
          "select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()",
        );
        await pause(300);
        return undefined;
      }),
    );
    await pause(200);
    const second = await runner.run(job("clock_check", () => Promise.resolve(undefined)));

    expect(["succeeded", "failed"]).toContain(first);
    expect(second).toBe("succeeded");
  });

  it("lets a job's transaction run past the ordinary limit of a command", async () => {
    await clearRuns();
    const { runner } = harness();
    let limits: unknown;

    await runner.run(
      job("clock_check", async (context) => {
        limits = await context.database.transaction(
          async (tx) => {
            const result = await tx.execute<{ statement: string; transaction: string }>(
              sql`select current_setting('statement_timeout') as statement, current_setting('transaction_timeout') as transaction`,
            );
            return result.rows[0];
          },
          { timeouts: "job" },
        );
        return undefined;
      }),
    );

    expect(limits).toEqual({ statement: "5min", transaction: "10min" });
  });
});

describe("the idempotency purge (document 08 §9)", () => {
  const user = randomUUID();
  const owner = openPool({ max: 1, connectionString: own.migratorUrl });

  const insertKeys = async (count: number, createdAt: string): Promise<void> => {
    await owner.query(
      "insert into users (id, name, login, password_hash, role) values ($1, 'Purge', $2, 'x', 'staff') on conflict do nothing",
      [user, `purge-${user}`],
    );
    await pool.query(
      `insert into idempotency_keys (user_id, key, route, request_hash, status_code, response, created_at)
       select $1, gen_random_uuid(), 'POST /x', '\\x00', 201, '{}', $2::timestamptz
         from generate_series(1, $3)`,
      [user, createdAt, count],
    );
  };

  const keysLeft = async (): Promise<number> => {
    const result = await pool.query<{ count: number }>(
      "select count(*)::int as count from idempotency_keys where user_id = $1",
      [user],
    );
    return result.rows[0]?.count ?? -1;
  };

  const clock = fixedClock("2026-12-31T22:00:00.000Z");

  it("deletes keys older than the retention and keeps the rest", async () => {
    await pool.query("delete from idempotency_keys");
    await insertKeys(3, "2026-11-30T22:00:00.000Z");
    await insertKeys(2, "2026-12-15T00:00:00.000Z");

    const deleted = await purgeIdempotencyKeys(db, clock, 30);

    expect(deleted).toBe(3);
    expect(await keysLeft()).toBe(2);
  });

  it("keeps a key that is exactly as old as the retention, and deletes one a moment older", async () => {
    await pool.query("delete from idempotency_keys");
    await insertKeys(1, "2026-12-01T22:00:00.000Z");
    await insertKeys(1, "2026-12-01T21:59:59.999Z");

    expect(await purgeIdempotencyKeys(db, clock, 30)).toBe(1);
    expect(await keysLeft()).toBe(1);
  });

  it.each([
    [1, 2],
    [365, 0],
  ])("honours a retention of %i days", async (days, expected) => {
    await pool.query("delete from idempotency_keys");
    await insertKeys(1, "2026-12-30T21:00:00.000Z");
    await insertKeys(1, "2026-06-01T00:00:00.000Z");
    await insertKeys(1, "2026-12-31T21:00:00.000Z");

    expect(await purgeIdempotencyKeys(db, clock, days)).toBe(expected);
  });

  it("reports zero when there is nothing to delete", async () => {
    await pool.query("delete from idempotency_keys");

    expect(await purgeIdempotencyKeys(db, clock, 30)).toBe(0);
  });

  it("deletes five thousand old keys in one run", async () => {
    await pool.query("delete from idempotency_keys");
    await insertKeys(5000, "2026-01-01T00:00:00.000Z");
    await insertKeys(10, "2026-12-31T00:00:00.000Z");

    expect(await purgeIdempotencyKeys(db, clock, 30)).toBe(5000);
    expect(await keysLeft()).toBe(10);
  });

  it.each([0, -1, 1.5, Number.NaN])("refuses a retention of %s days", async (days) => {
    await expect(purgeIdempotencyKeys(db, clock, days)).rejects.toThrow(RangeError);
  });
});

describe("the clock check (document 08 §9)", () => {
  /** A clock that is always `offsetMs` away from the real one. */
  const skewed = (offsetMs: number): Clock => ({
    now: () => fixedClock(new Date(Date.now() + offsetMs).toISOString()).now(),
    today: () => systemClock.today(),
  });

  const check = async (
    offsetMs: number,
  ): Promise<{ outcome: string; run: Run | undefined; alerts: Alert[] }> => {
    await clearRuns();
    const clock = skewed(offsetMs);
    const { runner, alerts } = harness(clock);
    const outcome = await runner.run({
      name: "clock_check",
      schedule: { kind: "hourly" },
      work: (context) => clockCheck(context),
    });
    return { outcome, run: (await runsOf("clock_check"))[0], alerts };
  };

  it("passes when the application's clock and the database's agree", async () => {
    const { outcome, run, alerts } = await check(0);

    expect(outcome).toBe("succeeded");
    expect(Math.abs((run?.detail as { driftMs: number }).driftMs)).toBeLessThan(2000);
    expect(alerts).toEqual([]);
  });

  it.each([5000, -5000])("passes with the clocks %i ms apart", async (offset) => {
    expect((await check(offset)).outcome).toBe("succeeded");
  });

  it.each([13_000, -13_000, 120_000])(
    "fails and alerts with the clocks %i ms apart: authenticator codes would fail",
    async (offset) => {
      const { outcome, run, alerts } = await check(offset);

      expect(outcome).toBe("failed");
      const drift = (run?.detail as { driftMs: number }).driftMs;
      expect(Math.abs(drift - offset)).toBeLessThan(2000);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toMatchObject({ job: "clock_check", status: "failed" });
    },
  );
});

const server = await startApp({ env: { DATABASE_URL: own.appUrl } });

describe("GET /api/health/jobs (TC-DB-16)", () => {
  const record = async (job: string, status: string, finishedAgo: string): Promise<void> => {
    await pool.query(
      `insert into job_runs (id, job, started_at, finished_at, status)
       values (gen_random_uuid(), $1, now() - $2::interval, now() - $2::interval, $3)`,
      [job, finishedAgo, status],
    );
  };

  /**
   * No runs but a recent reconciliation, recent purges of the access tables and a recent audit
   * digest: these tests are about the clock check and the idempotency purge.
   */
  const clearRuns = async (): Promise<void> => {
    await pool.query("delete from job_runs");
    await record("reconciliation", "succeeded", "1 hour");
    await record("purge_sessions", "succeeded", "30 minutes");
    await record("purge_security_events", "succeeded", "20 hours");
    await record("audit_digest", "succeeded", "20 hours");
  };

  const answer = async (): Promise<[number, string]> => {
    const response = await server.http().get("/api/health/jobs");
    expect(response.headers["content-type"]).toMatch(/^text\/plain/);
    return [response.status, response.text];
  };

  it("answers unavailable when no job has ever run", async () => {
    await pool.query("delete from job_runs");

    expect(await answer()).toEqual([503, "unavailable"]);
  });

  it("answers ok when every job has succeeded recently", async () => {
    await clearRuns();
    await record("clock_check", "succeeded", "30 minutes");
    await record("purge_idempotency", "succeeded", "20 hours");

    expect(await answer()).toEqual([200, "ok"]);
  });

  it.each(["purge_sessions", "purge_security_events", "audit_digest"])(
    "answers unavailable until %s has succeeded",
    async (missing) => {
      await clearRuns();
      await record("clock_check", "succeeded", "30 minutes");
      await record("purge_idempotency", "succeeded", "20 hours");
      await pool.query("delete from job_runs where job = $1", [missing]);
      expect(await answer()).toEqual([503, "unavailable"]);

      await record(missing, "failed", "5 minutes");
      expect(await answer()).toEqual([503, "unavailable"]);

      await record(missing, "succeeded", "1 minute");
      expect(await answer()).toEqual([200, "ok"]);
    },
  );

  it("allows the hourly purge twice its interval, and no more", async () => {
    await clearRuns();
    await record("clock_check", "succeeded", "30 minutes");
    await record("purge_idempotency", "succeeded", "20 hours");
    await pool.query("delete from job_runs where job = 'purge_sessions'");
    await record("purge_sessions", "succeeded", "2 hours 5 minutes");

    expect(await answer()).toEqual([503, "unavailable"]);
  });

  it("answers unavailable when one job has never succeeded", async () => {
    await clearRuns();
    await record("clock_check", "succeeded", "30 minutes");
    await record("purge_idempotency", "failed", "1 hour");

    expect(await answer()).toEqual([503, "unavailable"]);
  });

  it("allows a job twice its interval, and no more", async () => {
    await clearRuns();
    await record("purge_idempotency", "succeeded", "20 hours");
    await record("clock_check", "succeeded", "1 hour 55 minutes");
    expect(await answer()).toEqual([200, "ok"]);

    await clearRuns();
    await record("purge_idempotency", "succeeded", "20 hours");
    await record("clock_check", "succeeded", "2 hours 5 minutes");
    expect(await answer()).toEqual([503, "unavailable"]);

    await clearRuns();
    await record("clock_check", "succeeded", "5 minutes");
    await record("purge_idempotency", "succeeded", "49 hours");
    expect(await answer()).toEqual([503, "unavailable"]);
  });

  it("stays ok after a failed run while an earlier success is still recent enough", async () => {
    await clearRuns();
    await record("purge_idempotency", "succeeded", "20 hours");
    await record("clock_check", "succeeded", "50 minutes");
    await record("clock_check", "failed", "5 minutes");

    expect(await answer()).toEqual([200, "ok"]);
  });

  it("does not count a run that is still marked running, however recent", async () => {
    await clearRuns();
    await record("purge_idempotency", "succeeded", "20 hours");
    await record("clock_check", "running", "1 minute");

    expect(await answer()).toEqual([503, "unavailable"]);
  });

  it("leaves readiness ok while the jobs are unavailable, and reveals nothing", async () => {
    await clearRuns();

    const jobs = await server.http().get("/api/health/jobs?verbose=1");
    const ready = await server.http().get("/api/health/ready");

    expect(jobs.text).toBe("unavailable");
    expect(ready.text).toBe("ok");
    expect(JSON.stringify(jobs.headers)).not.toContain("clock_check");
  });

  it("is outside /api/v1 and answers only to GET", async () => {
    expect((await server.http().get("/api/v1/health/jobs")).status).toBe(404);
    expect((await server.http().post("/api/health/jobs")).status).toBe(404);
  });

  it("answers unavailable when the database cannot be reached", async () => {
    const cut = await startApp({
      env: { DATABASE_URL: "postgres://bt_app:invented@127.0.0.1:1/brother_telecom" },
    });

    const response = await cut.http().get("/api/health/jobs");

    expect([response.status, response.text]).toEqual([503, "unavailable"]);
  });

  it("is healthy after the real jobs have really run", async () => {
    await pool.query("delete from job_runs");
    const { runner } = harness();
    const jobs = buildJobs(
      parseConfig(testEnv({ DATABASE_URL: own.appUrl })),
      createIdGenerator(systemClock),
    );
    // Every job of the worker's own list but the reconciliation, which is run last.
    for (const each of jobs.filter((one) => one.name !== "reconciliation")) {
      expect(await runner.run(each), each.name).toBe("succeeded");
    }
    expect(await answer()).toEqual([503, "unavailable"]);
    await runner.run(reconciliationJob);

    expect(await answer()).toEqual([200, "ok"]);
  });
});
