import { createHash, randomBytes } from "node:crypto";
import { Writable } from "node:stream";

import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { auditDigestJob } from "../../src/modules/audit/services/audit-digest.job.js";
import type { DigestStore } from "../../src/modules/audit/services/audit-digest.job.js";
import { auditDigestOf } from "../../src/modules/audit/services/audit-digest.js";
import { createS3Storage } from "../../src/modules/files/services/s3-storage.js";
import { systemClock } from "../../src/platform/clock/clock.js";
import { fixedClock } from "../../src/platform/clock/fixed-clock.js";
import { parseConfig } from "../../src/platform/config/config.js";
import { createDatabase } from "../../src/platform/db/database.js";
import { createIdGenerator } from "../../src/platform/db/id-generator.js";
import { applyMigrations } from "../../src/platform/db/migrate.js";
import type { Alert } from "../../src/platform/jobs/alert.js";
import { createJobRunner } from "../../src/platform/jobs/job-runner.js";
import type { Job } from "../../src/platform/jobs/job-runner.js";
import { JOB_SCHEDULES } from "../../src/platform/jobs/job-schedules.js";
import { createLogger } from "../../src/platform/logging/logger.js";
import { buildJobs } from "../../src/worker/jobs.js";
import { testEnv } from "../support/app.js";
import { insertRow, newId } from "../support/database.js";
import { openPool } from "../support/platform.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";

// The daily audit digest (document 06 §4.9; document 08 §9; document 09 §7, SEC-09; threat T-10;
// TC-AUD-07). Whoever holds the schema-owner credential can change the audit history; the digest
// of each day, kept where the server cannot change it, is what makes such a change show.
//
// A digest covers every entry of a day, so these tests have a database of their own. In it the
// trigger that stamps an entry with the database's clock is switched off, so entries can be
// placed on chosen days; and the schema owner's connection is used to play the one who tampers.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);

const schemaOwner = openPool({ max: 2, connectionString: own.migratorUrl });
await schemaOwner.query("alter table audit_log disable trigger audit_log_set_time");
const pool = openPool({ max: 4, connectionString: own.appUrl });
const db = createDatabase(pool);

type Seed = Readonly<Record<string, unknown>>;

/** Writes one entry at the given moment and gives its ID. */
const entry = async (at: string, change: Seed = {}): Promise<string> => {
  const id = newId();
  await insertRow(
    "audit_log",
    {
      id,
      occurred_at: at,
      actor_id: null,
      action: "seed.entry",
      entity_type: "test",
      entity_id: null,
      reference: "",
      reason: "",
      before: null,
      after: null,
      request_id: "seeded",
      ip: null,
      ...change,
    },
    pool,
  );
  return id;
};

const digestOf = (day: string) => db.transaction((tx) => auditDigestOf(tx, day));

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** The hash of no rows at all. */
const EMPTY = sha256("");

/** What the schema owner can do and the application cannot: change a row of the history. */
const tamper = async (statement: string, values: unknown[]): Promise<void> => {
  const client = await schemaOwner.connect();
  try {
    await client.query("alter table audit_log disable trigger audit_log_immutable");
    await client.query(statement, values);
    await client.query("alter table audit_log enable trigger audit_log_immutable");
  } finally {
    client.release();
  }
};

describe("auditDigestOf: the digest of one UTC day (document 06 §4.9, TC-AUD-07)", () => {
  it("is the count and the SHA-256 of the day's rows in the fixed form, in ID order", async () => {
    const actor = newId();
    await insertRow(
      "users",
      {
        id: actor,
        name: "An Owner",
        login: `o.${actor.slice(-12)}`,
        password_hash: "x",
        role: "owner",
      },
      pool,
    );
    const entity = newId();
    const full = await entry("2025-01-10T04:05:06.123456Z", {
      actor_id: actor,
      action: "customer.update",
      entity_type: "customer",
      entity_id: entity,
      reference: "C-0001",
      reason: "নাম ঠিক করা হলো",
      before: { name: "করিম" },
      after: { name: "Karim", nested: { a: [1, 2] } },
      request_id: "req-1",
      ip: "10.1.2.3",
    });
    const bare = await entry("2025-01-10T23:00:00.000Z");
    // The form of each row, written out here by hand from the document, not taken from the code.
    const lines = new Map([
      [
        full,
        [
          full,
          "1736481906123456",
          actor,
          "customer.update",
          "customer",
          entity,
          "C-0001",
          "নাম ঠিক করা হলো",
          '{"name": "করিম"}',
          '{"name": "Karim", "nested": {"a": [1, 2]}}',
          "req-1",
          "10.1.2.3",
        ].join("|"),
      ],
      [
        bare,
        [bare, "1736550000000000", "", "seed.entry", "test", "", "", "", "", "", "seeded", ""].join(
          "|",
        ),
      ],
    ]);
    const expected = [full, bare]
      .toSorted()
      .map((id) => lines.get(id))
      .join("\n");

    expect(await digestOf("2025-01-10")).toEqual({
      day: "2025-01-10",
      count: 2,
      sha256: sha256(expected),
    });
  });

  it("gives count 0 and the hash of nothing for a day without entries", async () => {
    expect(await digestOf("2019-06-01")).toEqual({ day: "2019-06-01", count: 0, sha256: EMPTY });
  });

  it("takes a day from 00:00:00 UTC to the last microsecond before the next", async () => {
    await entry("2025-02-09T23:59:59.999999Z");
    await entry("2025-02-10T00:00:00.000000Z");
    await entry("2025-02-10T23:59:59.999999Z");
    await entry("2025-02-11T00:00:00.000000Z");

    expect((await digestOf("2025-02-10")).count).toBe(2);
    expect((await digestOf("2025-02-09")).count).toBe(1);
    expect((await digestOf("2025-02-11")).count).toBe(1);
  });

  it.each([
    ["UTC", "ISO, MDY"],
    ["Asia/Dhaka", "German, DMY"],
    ["America/New_York", "SQL, DMY"],
    ["Pacific/Kiritimati", "Postgres, YMD"],
  ])("is the same under the session time zone %s and date style %s", async (zone, style) => {
    await entry("2025-03-10T00:00:00.000Z", { reason: `zone ${zone}` });
    await entry("2025-03-10T18:30:00.500Z", { after: { at: "2025-03-10" }, ip: "192.168.1.9" });
    const plain = await digestOf("2025-03-10");

    const under = await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('TimeZone', ${zone}, true)`);
      await tx.execute(sql`select set_config('DateStyle', ${style}, true)`);
      return auditDigestOf(tx, "2025-03-10");
    });

    expect(under).toEqual(plain);
    expect(plain.count).toBeGreaterThanOrEqual(2);
  });

  it("does not depend on the rows of another day", async () => {
    await entry("2025-04-10T05:00:00.000Z");
    const before = await digestOf("2025-04-10");

    await entry("2025-04-09T05:00:00.000Z");
    await entry("2025-04-11T05:00:00.000Z");

    expect(await digestOf("2025-04-10")).toEqual(before);
  });

  it("changes when an entry is added to the day", async () => {
    await entry("2025-05-10T05:00:00.000Z");
    const before = await digestOf("2025-05-10");

    await entry("2025-05-10T06:00:00.000Z");
    const after = await digestOf("2025-05-10");

    expect(after.count).toBe(before.count + 1);
    expect(after.sha256).not.toBe(before.sha256);
  });

  it.each([
    ["its reason", "update audit_log set reason = $2 where id = $1", "a better story"],
    ["its reference", "update audit_log set reference = $2 where id = $1", "BT-9999"],
    ["its action", "update audit_log set action = $2 where id = $1", "sale.confirm"],
    ["its values", "update audit_log set after = $2::jsonb where id = $1", '{"totalMinor": "1"}'],
    ["its request", "update audit_log set request_id = $2 where id = $1", "other"],
    ["its address", "update audit_log set ip = $2::inet where id = $1", "10.9.9.9"],
    [
      "its time, by one microsecond",
      "update audit_log set occurred_at = $2::timestamptz where id = $1",
      "2025-06-10T05:00:00.000001Z",
    ],
  ])("shows when the schema owner changes an entry: %s", async (_name, statement, value) => {
    await schemaOwner.query("delete from audit_log where false");
    const day = "2025-06-10";
    await tamper("delete from audit_log where occurred_at::date = $1::date", [day]);
    const id = await entry("2025-06-10T05:00:00.000000Z", { after: { totalMinor: "100" } });
    await entry("2025-06-10T06:00:00.000Z");
    const stored = await digestOf(day);

    await tamper(statement, [id, value]);
    const now = await digestOf(day);

    expect(now.count).toBe(stored.count);
    expect(now.sha256).not.toBe(stored.sha256);
  });

  it("shows when the schema owner removes an entry, or changes who did it", async () => {
    const other = newId();
    await insertRow(
      "users",
      {
        id: other,
        name: "Another",
        login: `a.${other.slice(-12)}`,
        password_hash: "x",
        role: "owner",
      },
      pool,
    );
    const kept = await entry("2025-07-10T05:00:00.000Z");
    const removed = await entry("2025-07-10T06:00:00.000Z");
    const stored = await digestOf("2025-07-10");

    await tamper("update audit_log set actor_id = $2 where id = $1", [kept, other]);
    const reassigned = await digestOf("2025-07-10");
    await tamper("delete from audit_log where id = $1", [removed]);
    const shortened = await digestOf("2025-07-10");

    expect(reassigned.sha256).not.toBe(stored.sha256);
    expect(shortened.count).toBe(stored.count - 1);
    expect(shortened.sha256).not.toBe(reassigned.sha256);
  });

  it("refuses the application's own attempt to change an entry, as before (TC-AUD-03)", async () => {
    const id = await entry("2025-08-10T05:00:00.000Z");

    await expect(
      pool.query("update audit_log set reason = 'x' where id = $1", [id]),
    ).rejects.toThrow();
  });
});

// ---- The job -----------------------------------------------------------------------------------

type Call = { readonly key: string; readonly body: string; readonly mime: string };

/** A store that remembers what it was given, and can be told to fail. */
const recordingStore = (): DigestStore & {
  readonly calls: Call[];
  failFrom: number | undefined;
} => {
  const self = {
    calls: [] as Call[],
    failFrom: undefined as number | undefined,
    put: (key: string, bytes: Buffer, mime: string): Promise<void> => {
      if (self.failFrom !== undefined && self.calls.length >= self.failFrom) {
        return Promise.reject(new Error("the storage is not reachable"));
      }
      self.calls.push({ key, body: bytes.toString("utf8"), mime });
      return Promise.resolve();
    },
  };
  return self;
};

type Harness = {
  readonly run: (job: Job) => Promise<string>;
  readonly alerts: Alert[];
  readonly logText: () => string;
};

const harness = (now: string): Harness => {
  const clock = fixedClock(now);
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
    newId: createIdGenerator(systemClock),
    logger: createLogger({ level: "debug", release: "test" }, destination),
    alert: (alert) => {
      alerts.push(alert);
      return Promise.resolve();
    },
  });
  return { run: (job) => runner.run(job), alerts, logText: () => chunks.join("") };
};

type Run = { status: string; detail: Record<string, unknown> | null };

const runs = async (): Promise<Run[]> =>
  (
    await pool.query<Run>(
      "select status, detail from job_runs where job = 'audit_digest' order by started_at, id",
    )
  ).rows;

/** A day's digest as the object must hold it. */
const objectFor = async (day: string): Promise<Call> => {
  const { count, sha256: hash } = await digestOf(day);
  return {
    key: `audit-digests/${day}.json`,
    body: `{"day":"${day}","count":${String(count)},"sha256":"${hash}"}\n`,
    mime: "application/json",
  };
};

describe("the job audit_digest (document 08 §9)", () => {
  beforeEach(async () => {
    await pool.query("delete from job_runs");
  });

  it("is scheduled daily at 07:00 in the shop, which is 01:00 UTC", () => {
    expect(JOB_SCHEDULES.audit_digest).toEqual({ kind: "daily", at: "07:00" });
  });

  it("writes one object for yesterday, with the day, the count and the hash", async () => {
    await entry("2024-03-04T05:00:00.000Z");
    await entry("2024-03-04T06:00:00.000Z", { reason: "second" });
    const store = recordingStore();
    const { run, alerts } = harness("2024-03-05T01:00:00.000Z");

    expect(await run(auditDigestJob(store))).toBe("succeeded");

    expect(store.calls).toEqual([await objectFor("2024-03-04")]);
    expect(JSON.parse(store.calls[0]?.body ?? "{}")).toMatchObject({ day: "2024-03-04", count: 2 });
    expect(await runs()).toEqual([
      {
        status: "succeeded",
        detail: { from: "2024-03-04", through: "2024-03-04", days: 1, entries: 2, stored: true },
      },
    ]);
    expect(alerts).toEqual([]);
  });

  it("writes an object for a day without entries too", async () => {
    const store = recordingStore();

    await harness("2018-03-05T01:00:00.000Z").run(auditDigestJob(store));

    expect(store.calls).toEqual([
      {
        key: "audit-digests/2018-03-04.json",
        body: `{"day":"2018-03-04","count":0,"sha256":"${EMPTY}"}\n`,
        mime: "application/json",
      },
    ]);
  });

  it("writes nothing when run again for the same day, and keeps how far it has come", async () => {
    const store = recordingStore();
    await harness("2024-04-05T01:00:00.000Z").run(auditDigestJob(store));

    expect(await harness("2024-04-05T09:00:00.000Z").run(auditDigestJob(store))).toBe("succeeded");

    expect(store.calls).toHaveLength(1);
    expect((await runs())[1]?.detail).toEqual({
      from: null,
      through: "2024-04-04",
      days: 0,
      entries: 0,
      stored: true,
    });
    // And the day after that, the run goes on from where the first one stopped.
    await harness("2024-04-06T01:00:00.000Z").run(auditDigestJob(store));
    expect(store.calls.map((call) => call.key)).toEqual([
      "audit-digests/2024-04-04.json",
      "audit-digests/2024-04-05.json",
    ]);
  });

  it("covers each day missed while the worker was down, the oldest first", async () => {
    await entry("2024-05-03T05:00:00.000Z");
    await entry("2024-05-05T05:00:00.000Z");
    const store = recordingStore();
    await harness("2024-05-02T01:00:00.000Z").run(auditDigestJob(store));

    await harness("2024-05-06T01:00:00.000Z").run(auditDigestJob(store));

    expect(store.calls.slice(1)).toEqual([
      await objectFor("2024-05-02"),
      await objectFor("2024-05-03"),
      await objectFor("2024-05-04"),
      await objectFor("2024-05-05"),
    ]);
    expect((await runs())[1]?.detail).toEqual({
      from: "2024-05-02",
      through: "2024-05-05",
      days: 4,
      entries: 2,
      stored: true,
    });
  });

  it("covers only the latest 35 days after a longer gap", async () => {
    const store = recordingStore();
    await harness("2024-06-02T01:00:00.000Z").run(auditDigestJob(store));

    await harness("2024-09-01T01:00:00.000Z").run(auditDigestJob(store));

    expect(store.calls).toHaveLength(36);
    expect(store.calls[1]?.key).toBe("audit-digests/2024-07-28.json");
    expect(store.calls.at(-1)?.key).toBe("audit-digests/2024-08-31.json");
  });

  it("fails and alerts when the storage cannot be reached, and covers the day at the next run", async () => {
    await entry("2024-10-04T05:00:00.000Z");
    const store = recordingStore();
    store.failFrom = 0;
    const first = harness("2024-10-05T01:00:00.000Z");

    expect(await first.run(auditDigestJob(store))).toBe("failed");

    expect(first.alerts).toMatchObject([{ job: "audit_digest", status: "failed" }]);
    expect((await runs())[0]).toMatchObject({ status: "failed" });
    expect(store.calls).toEqual([]);

    store.failFrom = undefined;
    expect(await harness("2024-10-06T01:00:00.000Z").run(auditDigestJob(store))).toBe("succeeded");
    expect(store.calls).toEqual([await objectFor("2024-10-05")]);
  });

  it("goes on from the last successful run after a failure, so no day is left out", async () => {
    await entry("2024-11-03T05:00:00.000Z");
    const store = recordingStore();
    await harness("2024-11-02T01:00:00.000Z").run(auditDigestJob(store));
    // Three days are due; the storage takes the first and then fails.
    store.failFrom = 2;
    expect(await harness("2024-11-05T01:00:00.000Z").run(auditDigestJob(store))).toBe("failed");
    expect(store.calls.map((call) => call.key)).toEqual([
      "audit-digests/2024-11-01.json",
      "audit-digests/2024-11-02.json",
    ]);

    store.failFrom = undefined;
    expect(await harness("2024-11-05T02:00:00.000Z").run(auditDigestJob(store))).toBe("succeeded");

    // The day written before the failure is written again, with the same content.
    expect(store.calls.slice(2)).toEqual([
      await objectFor("2024-11-02"),
      await objectFor("2024-11-03"),
      await objectFor("2024-11-04"),
    ]);
    expect(store.calls[2]).toEqual(store.calls[1]);
  });

  it("succeeds without a backup bucket, writes nowhere and says so", async () => {
    await entry("2024-12-04T05:00:00.000Z");
    const { run, alerts, logText } = harness("2024-12-05T01:00:00.000Z");

    expect(await run(auditDigestJob(undefined))).toBe("succeeded");

    expect((await runs())[0]?.detail).toEqual({
      from: "2024-12-04",
      through: "2024-12-04",
      days: 1,
      entries: 1,
      stored: false,
    });
    expect(alerts).toEqual([]);
    expect(logText()).toContain("no backup bucket");
  });

  it("writes no audit entry and reads nothing back: the store has only `put`", async () => {
    const before = await pool.query("select count(*)::int as n from audit_log");
    const store = recordingStore();

    await harness("2017-03-05T01:00:00.000Z").run(auditDigestJob(store));

    expect(Object.keys(store).filter((key) => typeof store[key as "put"] === "function")).toEqual([
      "put",
    ]);
    expect(await pool.query("select count(*)::int as n from audit_log")).toMatchObject({
      rows: before.rows,
    });
  });
});

describe("the worker's list of jobs", () => {
  const backup = (bucket: string): Record<string, string> => ({
    BACKUP_S3_ENDPOINT: "http://localhost:9090",
    BACKUP_S3_BUCKET: bucket,
    BACKUP_S3_ACCESS_KEY_ID: "bt_local",
    BACKUP_S3_SECRET_ACCESS_KEY: "bt_local_secret",
    BACKUP_PUBLIC_KEY: "age1invented",
  });
  const jobFor = (env: Record<string, string>): Job => {
    const config = parseConfig(testEnv({ ...env, DATABASE_URL: own.appUrl }));
    const job = buildJobs(config, createIdGenerator(systemClock)).find(
      (each) => each.name === "audit_digest",
    );
    if (job === undefined) {
      throw new Error("the worker has no audit_digest job");
    }
    return job;
  };

  beforeEach(async () => {
    await pool.query("delete from job_runs");
  });

  it("writes the digest to the backup bucket of the configuration", async () => {
    const bucket = `bt-test-backup-${randomBytes(6).toString("hex")}`;
    const config = parseConfig(testEnv(backup(bucket)));
    // The bucket is part of the installation; here the test makes it, and reads it back, with an
    // adapter of its own. The job's adapter does neither.
    const reader = createS3Storage({ ...config.storage, bucket }, { canCreateBucket: true });
    // While the whole suite runs, the local mock can take longer than the adapter's time limit to
    // create a bucket (see test/files/storage.test.ts), so making it is tried until it is through.
    const attempts = 3;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        await reader.put("made-by-the-test", Buffer.from("x"), "text/plain");
        break;
      } catch (error) {
        if (attempt === attempts) {
          throw error;
        }
      }
    }
    await entry("2023-03-04T05:00:00.000Z");

    expect(await harness("2023-03-05T01:00:00.000Z").run(jobFor(backup(bucket)))).toBe("succeeded");

    const stored = await reader.get("audit-digests/2023-03-04.json");
    expect(stored?.toString("utf8")).toBe((await objectFor("2023-03-04")).body);
  }, 90_000);

  it("fails when the backup bucket does not exist, and does not create it", async () => {
    const bucket = `bt-test-missing-${randomBytes(6).toString("hex")}`;
    const { run, alerts } = harness("2023-04-05T01:00:00.000Z");

    expect(await run(jobFor(backup(bucket)))).toBe("failed");

    expect(alerts).toHaveLength(1);
    const reader = createS3Storage(
      { ...parseConfig(testEnv()).storage, bucket },
      { canCreateBucket: false },
    );
    await expect(reader.put("probe", Buffer.from("x"), "text/plain")).rejects.toThrow();
  });

  it("runs without a backup bucket on a developer's machine", async () => {
    expect(await harness("2023-05-05T01:00:00.000Z").run(jobFor({}))).toBe("succeeded");
    expect((await runs())[0]?.detail).toMatchObject({ stored: false });
  });
});
