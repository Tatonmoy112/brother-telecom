import { Writable } from "node:stream";

import { afterAll, describe, expect, it } from "vitest";

import { systemClock } from "../../src/platform/clock/clock.js";
import { createDatabase } from "../../src/platform/db/database.js";
import { createIdGenerator } from "../../src/platform/db/id-generator.js";
import { applyMigrations } from "../../src/platform/db/migrate.js";
import type { Alert } from "../../src/platform/jobs/alert.js";
import { createJobRunner } from "../../src/platform/jobs/job-runner.js";
import { JOB_SCHEDULES } from "../../src/platform/jobs/job-schedules.js";
import { createLogger } from "../../src/platform/logging/logger.js";
import { reconciliationJob } from "../../src/worker/reconciliation/job.js";
import { openPool } from "../support/platform.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";

import { buildHealthyShop } from "./healthy-shop.js";

// The reconciliation as the worker runs it (docs/08-lld.md §9): through the job runner, as the
// application role, on committed data.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);

const owner = openPool({ max: 2, connectionString: own.migratorUrl });
const pool = openPool({ max: 3, connectionString: own.appUrl });

const alerts: Alert[] = [];
const logChunks: string[] = [];
const runner = createJobRunner({
  pool,
  database: createDatabase(pool),
  clock: systemClock,
  newId: createIdGenerator(systemClock),
  logger: createLogger(
    { level: "debug", release: "test" },
    new Writable({
      write(chunk: Buffer, _encoding, done) {
        logChunks.push(chunk.toString("utf8"));
        done();
      },
    }),
  ),
  alert: (alert) => {
    alerts.push(alert);
    return Promise.resolve();
  },
});

type Run = { status: string; detail: { checked: number; failed: Record<string, number> } };
const lastRun = async (): Promise<Run | undefined> => {
  const result = await pool.query<Run>(
    "select status, detail from job_runs where job = 'reconciliation' order by id desc limit 1",
  );
  return result.rows[0];
};

describe("the reconciliation job", () => {
  it("is scheduled for 02:00 every night in the shop", () => {
    expect(JOB_SCHEDULES.reconciliation).toEqual({ kind: "daily", at: "02:00" });
    expect(reconciliationJob.schedule).toBe(JOB_SCHEDULES.reconciliation);
  });

  it("passes on a database that has just been migrated and holds no business yet", async () => {
    expect(await runner.run(reconciliationJob)).toBe("succeeded");
    expect((await lastRun())?.detail.failed).toEqual({});
  });

  it("passes on a healthy shop, as the application role, and records what it checked", async () => {
    await buildHealthyShop(owner);
    alerts.length = 0;

    expect(await runner.run(reconciliationJob)).toBe("succeeded");

    const run = await lastRun();
    expect(run).toMatchObject({ status: "succeeded", detail: { failed: {}, clauses: {} } });
    expect(run?.detail.checked).toBeGreaterThanOrEqual(16);
    expect(alerts).toEqual([]);
  });

  it("fails and alerts when a check finds something wrong, naming checks and counts only", async () => {
    alerts.length = 0;
    const wrong = await owner.query<{ id: string; invoice_no: string }>(
      `update sales set status = 'returned'
        where id = (select id from sales where status = 'completed' order by invoice_seq limit 1)
        returning id, invoice_no`,
    );
    try {
      const outcome = await runner.run(reconciliationJob);

      expect(outcome).toBe("failed");
      const run = await lastRun();
      expect(run).toMatchObject({ status: "failed", detail: { failed: { "R-06": 1 } } });
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toMatchObject({ job: "reconciliation", status: "failed" });
      expect(alerts[0]?.detail).toEqual(run?.detail);
      const recorded = `${JSON.stringify([run, alerts])} ${logChunks.join("")}`;
      expect(recorded).not.toContain(wrong.rows[0]?.id);
      expect(recorded).not.toContain(wrong.rows[0]?.invoice_no);
    } finally {
      await owner.query("update sales set status = 'completed' where id = $1", [wrong.rows[0]?.id]);
    }
  });

  it("passes again once the row is put right", async () => {
    expect(await runner.run(reconciliationJob)).toBe("succeeded");
  });

  it("changes nothing in the shop: it only reads", async () => {
    const fingerprint = async (): Promise<unknown> => {
      const result = await owner.query(
        `select (select count(*) from sales) as sales, (select sum(version) from devices) as versions,
                (select count(*) from payments) as payments, (select count(*) from audit_log) as audit,
                (select next_value from document_counters) as counter`,
      );
      return result.rows[0];
    };
    const before = await fingerprint();

    await runner.run(reconciliationJob);

    expect(await fingerprint()).toEqual(before);
  });
});
