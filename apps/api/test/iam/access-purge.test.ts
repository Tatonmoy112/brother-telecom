import { Writable } from "node:stream";

import { afterAll, describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { countFailures } from "../../src/modules/iam/repositories/sign-in.repository.js";
import {
  purgeSecurityEvents,
  purgeSessionsAndAttempts,
} from "../../src/modules/iam/services/access-purge.js";
import { systemClock } from "../../src/platform/clock/clock.js";
import type { Clock } from "../../src/platform/clock/clock.js";
import { fixedClock } from "../../src/platform/clock/fixed-clock.js";
import { parseConfig } from "../../src/platform/config/config.js";
import { createDatabase } from "../../src/platform/db/database.js";
import type { Database } from "../../src/platform/db/database.js";
import { createIdGenerator } from "../../src/platform/db/id-generator.js";
import { applyMigrations } from "../../src/platform/db/migrate.js";
import type { Alert } from "../../src/platform/jobs/alert.js";
import { purgeJobRuns } from "../../src/platform/jobs/job-history.js";
import { createJobRunner } from "../../src/platform/jobs/job-runner.js";
import type { Job } from "../../src/platform/jobs/job-runner.js";
import { JOB_SCHEDULES } from "../../src/platform/jobs/job-schedules.js";
import { createLogger } from "../../src/platform/logging/logger.js";
import { buildJobs } from "../../src/worker/jobs.js";
import { startApp, testEnv } from "../support/app.js";
import { insertRow, newId } from "../support/database.js";
import {
  codeFor,
  cookieOf,
  fakeHasher,
  newAddress,
  pendingTokenOf,
  verifyCode,
} from "../support/iam.js";
import type { EnrolledOwner } from "../support/iam.js";
import { openPool } from "../support/platform.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";
import { insertEnrolledOwner, PASSWORD } from "../support/users.js";

// The purge jobs of the access tables and the `clock_drift` event (document 08 §9; document 09
// §2.4, §2.5, §7, §8; TC-AUD-08, TC-AUTH-28, TC-DB-16). The purges delete across whole tables, so
// these tests have a database of their own.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);

const pool = openPool({ max: 6, connectionString: own.appUrl });
const db = createDatabase(pool);

const NOW = new Date("2026-12-03T04:00:00.000Z");
const clock = fixedClock(NOW.toISOString());
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** A moment so long before the fixed "now". */
const ago = (ms: number): Date => new Date(NOW.getTime() - ms);
const ahead = (ms: number): Date => new Date(NOW.getTime() + ms);

const emptyTables = async (): Promise<void> => {
  for (const table of [
    "sessions",
    "login_challenges",
    "login_attempts",
    "security_events",
    "job_runs",
  ]) {
    await pool.query(`delete from ${table}`);
  }
};

const insertUser = async (role: "owner" | "staff", change: object = {}): Promise<string> => {
  const id = newId();
  await insertRow(
    "users",
    { id, name: "A User", login: `u.${id.slice(-12)}`, password_hash: "x", role, ...change },
    pool,
  );
  return id;
};

type SessionTimes = { readonly expiresAt?: Date; readonly lastSeenAt?: Date };

/** A session that is live unless the test says otherwise. Gives its ID. */
const insertSession = async (userId: string, times: SessionTimes = {}): Promise<string> => {
  const id = newId();
  await insertRow(
    "sessions",
    {
      id,
      token_hash: Buffer.from(id),
      user_id: userId,
      expires_at: times.expiresAt ?? ahead(HOUR),
      last_seen_at: times.lastSeenAt ?? NOW,
    },
    pool,
  );
  return id;
};

const insertChallenge = async (
  userId: string,
  expiresAt: Date,
  consumedAt: Date | null = null,
): Promise<string> => {
  const id = newId();
  await insertRow(
    "login_challenges",
    {
      id,
      token_hash: Buffer.from(id),
      user_id: userId,
      ip: "10.9.9.9",
      expires_at: expiresAt,
      consumed_at: consumedAt,
    },
    pool,
  );
  return id;
};

type Attempt = { readonly userId: string | null; readonly at: Date; readonly succeeded: boolean };

const insertAttempt = async (attempt: Attempt, ip = "10.9.9.9"): Promise<string> => {
  const id = newId();
  await insertRow(
    "login_attempts",
    {
      id,
      user_id: attempt.userId,
      ip,
      attempted_at: attempt.at,
      succeeded: attempt.succeeded,
    },
    pool,
  );
  return id;
};

const insertEvent = async (kind: string, occurredAt: Date): Promise<string> => {
  const id = newId();
  await insertRow("security_events", { id, kind, occurred_at: occurredAt }, pool);
  return id;
};

const insertRun = async (job: string, startedAt: Date, status = "succeeded"): Promise<string> => {
  const id = newId();
  await insertRow(
    "job_runs",
    { id, job, started_at: startedAt, finished_at: startedAt, status },
    pool,
  );
  return id;
};

/** Which of the given rows are still there. */
const remaining = async (table: string, ids: readonly string[]): Promise<string[]> => {
  const result = await pool.query<{ id: string }>(
    `select id from ${table} where id = any($1::uuid[])`,
    [ids],
  );
  const found = new Set(result.rows.map((row) => row.id));
  return ids.filter((id) => found.has(id));
};

const countOf = async (table: string): Promise<number> => {
  const result = await pool.query<{ count: number }>(`select count(*)::int as count from ${table}`);
  return result.rows[0]?.count ?? 0;
};

describe("purgeSessionsAndAttempts: sessions (document 09 §2.4)", () => {
  it("deletes a session past its end and keeps one that can still be used", async () => {
    await emptyTables();
    const user = await insertUser("staff");
    const ended = await insertSession(user, { expiresAt: ago(HOUR) });
    const live = await insertSession(user);

    const purged = await purgeSessionsAndAttempts(db, clock);

    expect(purged).toEqual({ sessions: 1, challenges: 0, attempts: 0 });
    expect(await remaining("sessions", [ended, live])).toEqual([live]);
  });

  it("is exact about the end: this very millisecond goes, the next one stays", async () => {
    await emptyTables();
    const user = await insertUser("staff");
    const now = await insertSession(user, { expiresAt: NOW });
    const next = await insertSession(user, { expiresAt: ahead(1) });

    await purgeSessionsAndAttempts(db, clock);

    expect(await remaining("sessions", [now, next])).toEqual([next]);
  });

  it("deletes a session idle too long for its user's role, as the session guard would refuse it", async () => {
    await emptyTables();
    const owner = await insertUser("owner");
    const staff = await insertUser("staff");
    const sessions = {
      ownerAtLimit: await insertSession(owner, { lastSeenAt: ago(30 * MINUTE) }),
      ownerJustInside: await insertSession(owner, { lastSeenAt: ago(30 * MINUTE - 1) }),
      staffHalfHour: await insertSession(staff, { lastSeenAt: ago(30 * MINUTE) }),
      staffAtLimit: await insertSession(staff, { lastSeenAt: ago(2 * HOUR) }),
      staffJustInside: await insertSession(staff, { lastSeenAt: ago(2 * HOUR - 1) }),
    };

    const purged = await purgeSessionsAndAttempts(db, clock);

    expect(purged.sessions).toBe(2);
    expect(await remaining("sessions", Object.values(sessions))).toEqual([
      sessions.ownerJustInside,
      sessions.staffHalfHour,
      sessions.staffJustInside,
    ]);
  });

  it("judges a session by the role its user has now", async () => {
    await emptyTables();
    const promoted = await insertUser("staff");
    const demoted = await insertUser("owner");
    const ofPromoted = await insertSession(promoted, { lastSeenAt: ago(45 * MINUTE) });
    const ofDemoted = await insertSession(demoted, { lastSeenAt: ago(45 * MINUTE) });
    await pool.query("update users set role = 'owner' where id = $1", [promoted]);
    await pool.query("update users set role = 'staff' where id = $1", [demoted]);

    await purgeSessionsAndAttempts(db, clock);

    expect(await remaining("sessions", [ofPromoted, ofDemoted])).toEqual([ofDemoted]);
  });

  it("does not judge accounts: a session of a switched-off user goes when it expires, like any other", async () => {
    await emptyTables();
    const off = await insertUser("staff", { is_active: false });
    const inTime = await insertSession(off);
    const ended = await insertSession(off, { expiresAt: ago(1) });

    await purgeSessionsAndAttempts(db, clock);

    expect(await remaining("sessions", [inTime, ended])).toEqual([inTime]);
  });

  it("deletes five thousand ended sessions in one run and leaves the live one", async () => {
    await emptyTables();
    const user = await insertUser("staff");
    const live = await insertSession(user);
    await pool.query(
      `insert into sessions (id, token_hash, user_id, expires_at, last_seen_at)
       select gen_random_uuid(), decode(md5(n::text), 'hex'), $1, $2::timestamptz, $2::timestamptz
         from generate_series(1, 5000) as n`,
      [user, ago(DAY)],
    );

    const purged = await purgeSessionsAndAttempts(db, clock);

    expect(purged.sessions).toBe(5000);
    expect(await countOf("sessions")).toBe(1);
    expect(await remaining("sessions", [live])).toEqual([live]);
  });
});

describe("purgeSessionsAndAttempts: sign-in challenges", () => {
  it("deletes the expired ones, used or not, and keeps those still in time", async () => {
    await emptyTables();
    const owner = await insertUser("owner");
    const challenges = {
      expired: await insertChallenge(owner, ago(MINUTE)),
      expiredAndUsed: await insertChallenge(owner, ago(MINUTE), ago(2 * MINUTE)),
      expiringNow: await insertChallenge(owner, NOW),
      nextMillisecond: await insertChallenge(owner, ahead(1)),
      usedButInTime: await insertChallenge(owner, ahead(MINUTE), ago(MINUTE)),
    };

    const purged = await purgeSessionsAndAttempts(db, clock);

    expect(purged).toEqual({ sessions: 0, challenges: 3, attempts: 0 });
    expect(await remaining("login_challenges", Object.values(challenges))).toEqual([
      challenges.nextMillisecond,
      challenges.usedButInTime,
    ]);
  });
});

describe("purgeSessionsAndAttempts: sign-in attempts (document 09 §2.5)", () => {
  it("deletes failed attempts older than 24 hours and keeps the newer ones", async () => {
    await emptyTables();
    const user = await insertUser("staff");
    const attempts = {
      old: await insertAttempt({ userId: user, at: ago(25 * HOUR), succeeded: false }),
      justOlder: await insertAttempt({ userId: user, at: ago(DAY + 1), succeeded: false }),
      atTheLimit: await insertAttempt({ userId: user, at: ago(DAY), succeeded: false }),
      recent: await insertAttempt({ userId: user, at: ago(MINUTE), succeeded: false }),
    };

    const purged = await purgeSessionsAndAttempts(db, clock);

    expect(purged).toEqual({ sessions: 0, challenges: 0, attempts: 2 });
    expect(await remaining("login_attempts", Object.values(attempts))).toEqual([
      attempts.atTheLimit,
      attempts.recent,
    ]);
  });

  it("keeps successful sign-ins for 90 days: they are how a new address is recognised", async () => {
    await emptyTables();
    const owner = await insertUser("owner");
    const attempts = {
      yesterday: await insertAttempt({ userId: owner, at: ago(25 * HOUR), succeeded: true }),
      almostNinety: await insertAttempt({ userId: owner, at: ago(89 * DAY), succeeded: true }),
      atTheLimit: await insertAttempt({ userId: owner, at: ago(90 * DAY), succeeded: true }),
      justOlder: await insertAttempt({ userId: owner, at: ago(90 * DAY + 1), succeeded: true }),
      lastYear: await insertAttempt({ userId: owner, at: ago(365 * DAY), succeeded: true }),
    };

    const purged = await purgeSessionsAndAttempts(db, clock);

    expect(purged.attempts).toBe(2);
    expect(await remaining("login_attempts", Object.values(attempts))).toEqual([
      attempts.yesterday,
      attempts.almostNinety,
      attempts.atTheLimit,
    ]);
  });

  it("treats attempts on a login name nobody has by the same rule", async () => {
    await emptyTables();
    const old = await insertAttempt({ userId: null, at: ago(2 * DAY), succeeded: false });
    const recent = await insertAttempt({ userId: null, at: ago(HOUR), succeeded: false });

    await purgeSessionsAndAttempts(db, clock);

    expect(await remaining("login_attempts", [old, recent])).toEqual([recent]);
  });

  it("leaves what the throttling counts untouched", async () => {
    await emptyTables();
    const user = await insertUser("staff");
    for (let count = 0; count < 4; count += 1) {
      await insertAttempt({ userId: user, at: ago(count * MINUTE), succeeded: false });
    }
    await insertAttempt({ userId: user, at: ago(2 * DAY), succeeded: false });
    const counts = (): Promise<unknown> =>
      db.transaction((tx) =>
        countFailures(tx, { ip: "10.9.9.9", userId: user, since: ago(15 * MINUTE) }),
      );
    const before = await counts();

    await purgeSessionsAndAttempts(db, clock);

    expect(await counts()).toEqual(before);
    expect(before).toMatchObject({ forAccount: 4, forAccountFromAddress: 4, fromAddress: 4 });
  });

  it("deletes nothing when run again", async () => {
    await emptyTables();
    const user = await insertUser("staff");
    await insertSession(user, { expiresAt: ago(1) });
    await insertChallenge(user, ago(1));
    await insertAttempt({ userId: user, at: ago(2 * DAY), succeeded: false });

    const first = await purgeSessionsAndAttempts(db, clock);
    const second = await purgeSessionsAndAttempts(db, clock);

    expect(first).toEqual({ sessions: 1, challenges: 1, attempts: 1 });
    expect(second).toEqual({ sessions: 0, challenges: 0, attempts: 0 });
  });
});

describe("purgeSecurityEvents and purgeJobRuns (TC-AUD-08)", () => {
  it("deletes security events older than 90 days and keeps the rest", async () => {
    await emptyTables();
    const events = {
      old: await insertEvent("login_failed", ago(200 * DAY)),
      justOlder: await insertEvent("new_address", ago(90 * DAY + 1)),
      atTheLimit: await insertEvent("forbidden", ago(90 * DAY)),
      recent: await insertEvent("account_paused", ago(DAY)),
    };

    const deleted = await purgeSecurityEvents(db, clock);

    expect(deleted).toBe(2);
    expect(await remaining("security_events", Object.values(events))).toEqual([
      events.atTheLimit,
      events.recent,
    ]);
  });

  it("deletes five thousand old events in one run", async () => {
    await emptyTables();
    const recent = await insertEvent("login_failed", ago(HOUR));
    await pool.query(
      `insert into security_events (id, kind, occurred_at)
       select gen_random_uuid(), 'login_failed', $1::timestamptz - make_interval(secs => n)
         from generate_series(1, 5000) as n`,
      [ago(91 * DAY)],
    );

    expect(await purgeSecurityEvents(db, clock)).toBe(5000);
    expect(await remaining("security_events", [recent])).toEqual([recent]);
    expect(await countOf("security_events")).toBe(1);
  });

  it("deletes job runs that started more than a year ago, whatever became of them", async () => {
    await emptyTables();
    const runs = {
      old: await insertRun("reconciliation", ago(400 * DAY)),
      oldAndFailed: await insertRun("clock_check", ago(366 * DAY), "failed"),
      justOlder: await insertRun("clock_check", ago(365 * DAY + 1)),
      atTheLimit: await insertRun("clock_check", ago(365 * DAY)),
      recent: await insertRun("purge_sessions", ago(HOUR)),
    };

    const deleted = await purgeJobRuns(db, clock);

    expect(deleted).toBe(3);
    expect(await remaining("job_runs", Object.values(runs))).toEqual([
      runs.atTheLimit,
      runs.recent,
    ]);
  });

  it("never touches the audit history", async () => {
    await emptyTables();
    const before = await countOf("audit_log");
    await insertEvent("login_failed", ago(200 * DAY));

    await purgeSecurityEvents(db, clock);
    await purgeJobRuns(db, clock);
    await purgeSessionsAndAttempts(db, clock);

    expect(await countOf("audit_log")).toBe(before);
  });
});

// ---- The jobs as the worker runs them ------------------------------------------------------------

const config = parseConfig(testEnv({ DATABASE_URL: own.appUrl }));

type Harness = {
  readonly run: (name: Job["name"]) => Promise<string>;
  readonly alerts: Alert[];
  readonly logText: () => string;
};

/** The worker's own list of jobs, run by a job runner with the given clock and database. */
const harness = (jobClock: Clock = systemClock, database: Database = db): Harness => {
  const alerts: Alert[] = [];
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk.toString("utf8"));
      done();
    },
  });
  const logger = createLogger({ level: "debug", release: "test" }, destination);
  const newJobId = createIdGenerator(jobClock);
  const runner = createJobRunner({
    pool,
    database,
    clock: jobClock,
    newId: newJobId,
    logger,
    alert: (alert) => {
      alerts.push(alert);
      return Promise.resolve();
    },
  });
  const jobs = buildJobs(config, newJobId);
  return {
    run: (name) => {
      const job = jobs.find((each) => each.name === name);
      if (job === undefined) {
        throw new Error(`The worker has no job ${name}.`);
      }
      return runner.run(job);
    },
    alerts,
    logText: () => chunks.join(""),
  };
};

type Run = { status: string; detail: unknown };

const runsOf = async (job: string): Promise<Run[]> => {
  const result = await pool.query<Run>(
    "select status, detail from job_runs where job = $1 order by started_at, id",
    [job],
  );
  return result.rows;
};

describe("the worker's list of jobs (document 08 §9)", () => {
  it("has every scheduled job of this build, each on its schedule", () => {
    const jobs = buildJobs(config, createIdGenerator(systemClock));

    expect(jobs.map((job) => job.name).sort()).toEqual(Object.keys(JOB_SCHEDULES).sort());
    for (const job of jobs) {
      expect(job.schedule, job.name).toEqual(JOB_SCHEDULES[job.name]);
    }
  });

  it("purges sessions and attempts every hour, and security events daily at 04:10", () => {
    expect(JOB_SCHEDULES.purge_sessions).toEqual({ kind: "hourly" });
    expect(JOB_SCHEDULES.purge_security_events).toEqual({ kind: "daily", at: "04:10" });
  });
});

describe("the purge jobs, run by the job runner", () => {
  it("purge_sessions records how many rows of each kind it deleted, and then zeros", async () => {
    await emptyTables();
    const user = await insertUser("staff");
    await insertSession(user, { expiresAt: ago(HOUR) });
    await insertSession(user, { expiresAt: ago(2 * HOUR) });
    await insertChallenge(user, ago(HOUR));
    await insertAttempt({ userId: user, at: ago(3 * DAY), succeeded: false });
    const { run, alerts } = harness(clock);

    const outcomes = [await run("purge_sessions"), await run("purge_sessions")];

    expect(outcomes).toEqual(["succeeded", "succeeded"]);
    expect(await runsOf("purge_sessions")).toEqual([
      { status: "succeeded", detail: { sessions: 2, challenges: 1, attempts: 1 } },
      { status: "succeeded", detail: { sessions: 0, challenges: 0, attempts: 0 } },
    ]);
    expect(alerts).toEqual([]);
  });

  it("purge_security_events records its two counts, and does not delete its own run", async () => {
    await emptyTables();
    await insertEvent("login_failed", ago(100 * DAY));
    await insertRun("clock_check", ago(500 * DAY));
    await insertRun("clock_check", ago(DAY));
    const { run } = harness(clock);

    const outcome = await run("purge_security_events");

    expect(outcome).toBe("succeeded");
    expect(await runsOf("purge_security_events")).toEqual([
      { status: "succeeded", detail: { securityEvents: 1, jobRuns: 1 } },
    ]);
    expect(await countOf("job_runs")).toBe(2);
  });

  it("records a failure and alerts when the database fails the purge", async () => {
    await emptyTables();
    const failing: Database = {
      ...db,
      transaction: () => Promise.reject(new Error("the database is away")),
    };
    const { run, alerts } = harness(clock, failing);

    const outcome = await run("purge_sessions");

    expect(outcome).toBe("failed");
    expect((await runsOf("purge_sessions"))[0]?.status).toBe("failed");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ job: "purge_sessions", status: "failed" });
  });
});

// ---- The clock check and its event ---------------------------------------------------------------

/** A clock that is always `offsetMs` away from the real one. */
const skewed = (offsetMs: number): Clock => ({
  now: () => fixedClock(new Date(Date.now() + offsetMs).toISOString()).now(),
  today: () => systemClock.today(),
});

type DriftEvent = {
  kind: string;
  user_id: string | null;
  ip: string | null;
  detail: { driftMs: number } | null;
  occurred_at: Date;
};

const driftEvents = async (): Promise<DriftEvent[]> => {
  const result = await pool.query<DriftEvent>(
    "select kind, user_id, ip, detail, occurred_at from security_events order by occurred_at",
  );
  return result.rows;
};

describe("the clock check writes a clock_drift event (TC-AUTH-28)", () => {
  it.each([13_000, -13_000])(
    "with the clocks %i ms apart: the run fails, the alert goes out, one event is written",
    async (offset) => {
      await emptyTables();
      const { run, alerts } = harness(skewed(offset));

      const outcome = await run("clock_check");

      expect(outcome).toBe("failed");
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toMatchObject({ job: "clock_check", status: "failed" });
      const events = await driftEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ kind: "clock_drift", user_id: null, ip: null });
      expect(Math.abs((events[0]?.detail?.driftMs ?? 0) - offset)).toBeLessThan(2000);
      // Timed by the database, whose clock is not the one in doubt.
      expect(Math.abs((events[0]?.occurred_at.getTime() ?? 0) - Date.now())).toBeLessThan(5000);
      const [stored] = await runsOf("clock_check");
      expect(stored?.detail).toEqual({ driftMs: events[0]?.detail?.driftMs });
    },
  );

  it.each([0, 5000, -5000])("with the clocks %i ms apart: no event", async (offset) => {
    await emptyTables();
    const { run, alerts } = harness(skewed(offset));

    const outcome = await run("clock_check");

    expect(outcome).toBe("succeeded");
    expect(await driftEvents()).toEqual([]);
    expect(alerts).toEqual([]);
  });

  it("still fails with its drift, and alerts, when the event cannot be written", async () => {
    await emptyTables();
    let calls = 0;
    const flaky: Database = {
      ...db,
      // The first use reads the database's time; the second would write the event.
      transaction: (work, options) => {
        calls += 1;
        return calls === 2
          ? Promise.reject(new Error("the database went away"))
          : db.transaction(work, options);
      },
    };
    const { run, alerts, logText } = harness(skewed(60_000), flaky);

    const outcome = await run("clock_check");

    expect(outcome).toBe("failed");
    expect(alerts).toHaveLength(1);
    const [stored] = await runsOf("clock_check");
    expect(Math.abs((stored?.detail as { driftMs: number }).driftMs - 60_000)).toBeLessThan(2000);
    expect(await driftEvents()).toEqual([]);
    expect(logText()).toContain("clock drift event could not be written");
  });
});

// ---- With the application: the notice, and the new-address check after a purge -------------------

const server = await startApp({
  env: { DATABASE_URL: own.appUrl, DATABASE_POOL_MAX: "6" },
  overrides: [[PASSWORD_HASHER, fakeHasher()]],
});

const signInFrom = async (owner: EnrolledOwner, ip: string): Promise<string> => {
  const pendingToken = await pendingTokenOf(server, { login: owner.login, password: PASSWORD, ip });
  const response = await verifyCode(server, {
    pendingToken,
    code: codeFor(owner.secret, new Date()),
    ip,
  });
  return cookieOf(response);
};

describe("the clock_drift event in the Owner's notice", () => {
  it("is one line for the day, counting each failed check", async () => {
    await emptyTables();
    const owner = await insertEnrolledOwner(pool);
    const cookie = await signInFrom(owner, newAddress());
    const { run } = harness(skewed(30_000));

    await run("clock_check");
    await run("clock_check");

    const notice = await server.http().get("/api/v1/auth/notices").set("Cookie", cookie);
    const lines = (notice.body as { items: { kind: string; count: number }[] }).items;
    expect(lines.filter((line) => line.kind === "clock_drift")).toMatchObject([
      { kind: "clock_drift", count: 2, account: null, actor: null },
    ]);
  });
});

describe("a sign-in from a new address, after the purge has run", () => {
  const newAddressEvents = async (userId: string): Promise<number> => {
    const result = await pool.query(
      "select 1 from security_events where user_id = $1 and kind = 'new_address'",
      [userId],
    );
    return result.rowCount ?? 0;
  };
  const realAgo = (ms: number): Date => new Date(Date.now() - ms);

  it("is still noticed when the Owner last signed in thirty hours ago", async () => {
    await emptyTables();
    const owner = await insertEnrolledOwner(pool);
    const usual = newAddress();
    await insertAttempt({ userId: owner.id, at: realAgo(30 * HOUR), succeeded: true }, usual);
    await insertAttempt({ userId: owner.id, at: realAgo(30 * HOUR), succeeded: false }, usual);

    const purged = await purgeSessionsAndAttempts(db, systemClock);
    await signInFrom(owner, newAddress());

    expect(purged.attempts).toBe(1);
    expect(await newAddressEvents(owner.id)).toBe(1);
  });

  it("is not raised for the address the Owner signed in from before", async () => {
    await emptyTables();
    const owner = await insertEnrolledOwner(pool);
    const usual = newAddress();
    await insertAttempt({ userId: owner.id, at: realAgo(30 * HOUR), succeeded: true }, usual);

    await purgeSessionsAndAttempts(db, systemClock);
    await signInFrom(owner, usual);

    expect(await newAddressEvents(owner.id)).toBe(0);
  });

  it("is not raised after more than 90 days away: the sign-in is then like a first one", async () => {
    await emptyTables();
    const owner = await insertEnrolledOwner(pool);
    await insertAttempt({ userId: owner.id, at: realAgo(91 * DAY), succeeded: true }, newAddress());

    await purgeSessionsAndAttempts(db, systemClock);
    await signInFrom(owner, newAddress());

    expect(await newAddressEvents(owner.id)).toBe(0);
  });
});
