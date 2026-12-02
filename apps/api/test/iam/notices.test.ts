import { afterAll, describe, expect, it } from "vitest";

import { AuditService } from "../../src/modules/audit/services/audit.service.js";
import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { recoverOwner } from "../../src/modules/iam/recover-owner.js";
import { systemClock } from "../../src/platform/clock/clock.js";
import { runInRequest, setRequestActor } from "../../src/platform/context/request-context.js";
import type { Database } from "../../src/platform/db/database.js";
import { DATABASE } from "../../src/platform/db/db.module.js";
import { createIdGenerator } from "../../src/platform/db/id-generator.js";
import { applyMigrations } from "../../src/platform/db/migrate.js";
import { failedRuns } from "../../src/platform/jobs/job-history.js";
import { startApp } from "../support/app.js";
import { insertRow, newId } from "../support/database.js";
import {
  codeFor,
  cookieOf,
  fakeHasher,
  newAddress,
  pendingTokenOf,
  signIn,
  verifyCode,
} from "../support/iam.js";
import type { EnrolledOwner } from "../support/iam.js";
import { openPool, pause } from "../support/platform.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";
import {
  codeOf,
  insertEnrolledOwner,
  newUserBody,
  PASSWORD,
  TEMPORARY,
  userRoutes,
} from "../support/users.js";

// Security notices to the Owner (SRS FR-AUTH-019; document 08 §6.2d, document 09 §2.7, SEC-22;
// TC-AUTH-22). The system has no email: what an Owner must know about is shown inside the
// application and stays until they acknowledge it. The notice is shop-wide, so these tests have
// a database of their own; the shared one holds the events of every other test.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);

const pool = openPool({ max: 4, connectionString: own.appUrl });
const hasher = fakeHasher();
const server = await startApp({
  env: { DATABASE_URL: own.appUrl, DATABASE_POOL_MAX: "6" },
  overrides: [[PASSWORD_HASHER, hasher]],
});
const NOTICES = "/api/v1/auth/notices";
const ACKNOWLEDGE = `${NOTICES}/acknowledge`;
const currentPassword = PASSWORD;

type Person = { id: string; name: string; login: string };
type Line = {
  kind: string;
  occurredAt: string;
  count: number;
  account: Person | null;
  actor: Person | null;
  role: string | null;
  operator: string | null;
  job: string | null;
};
type Notice = { items: Line[]; through: string | null };

/** Signs an Owner in from the given address; a later sign-in needs a later code. */
const cookieFor = async (owner: EnrolledOwner, ip = newAddress(), stepsAway = 0) => {
  const pendingToken = await pendingTokenOf(server, { login: owner.login, password: PASSWORD, ip });
  const code = codeFor(owner.secret, new Date(), stepsAway);
  return cookieOf(await verifyCode(server, { pendingToken, code, ip }));
};

type Watcher = {
  readonly owner: EnrolledOwner;
  readonly cookie: string;
  /** The address the Owner signed in from: a sign-in from it again is not from a new address. */
  readonly ip: string;
};

/**
 * An Owner created now and signed in. Their notice starts at the creation of their account, so
 * it shows nothing of the tests before; events without a time of their own are removed first.
 */
const watcher = async (): Promise<Watcher> => {
  await pool.query("delete from security_events");
  await pool.query("delete from job_runs");
  const owner = await insertEnrolledOwner(pool);
  // The account's creation is timed by the database, events of the application by this machine.
  // The two clocks may differ by a little: wait until this one has passed the creation.
  const created = await pool.query<{ created_at: Date }>(
    "select created_at from users where id = $1",
    [owner.id],
  );
  const createdAt = created.rows[0]?.created_at.getTime() ?? 0;
  while (Date.now() <= createdAt + 5) {
    await pause(5);
  }
  const ip = newAddress();
  return { owner, cookie: await cookieFor(owner, ip), ip };
};

const read = async (cookie: string): Promise<Notice> => {
  const response = await server.http().get(NOTICES).set("Cookie", cookie);
  expect(response.status).toBe(200);
  return response.body as Notice;
};

const acknowledge = (cookie: string, through: string | null) =>
  server.http().post(ACKNOWLEDGE).set("Cookie", cookie).send({ through });

const kindsOf = (notice: Notice): string[] => notice.items.map((item) => item.kind);

/** The database's own time: events are placed after it, whatever this machine's clock says. */
const databaseNow = async (): Promise<Date> => {
  const result = await pool.query<{ now: Date }>("select clock_timestamp() as now");
  return result.rows[0]?.now ?? new Date();
};

const insertEvent = (kind: string, userId: string | null, occurredAt: Date): Promise<void> =>
  insertRow(
    "security_events",
    { id: newId(), kind, user_id: userId, occurred_at: occurredAt },
    pool,
  );

const insertRun = (job: string, status: string, finishedAt: Date): Promise<void> =>
  insertRow(
    "job_runs",
    { id: newId(), job, started_at: finishedAt, finished_at: finishedAt, status },
    pool,
  );

const insertStaff = async (permissions: readonly string[] = ["sales.create"]) => {
  const id = newId();
  const login = `staff.${id.slice(-12)}`;
  await insertRow(
    "users",
    {
      id,
      name: "A Seller",
      login,
      password_hash: `fake$${PASSWORD}`,
      role: "staff",
      must_change_password: false,
    },
    pool,
  );
  for (const permission of permissions) {
    await insertRow("user_permissions", { user_id: id, permission }, pool);
  }
  return { id, login };
};

const auditCount = async (userId: string, action: string): Promise<number> => {
  const result = await pool.query("select 1 from audit_log where entity_id = $1 and action = $2", [
    userId,
    action,
  ]);
  return result.rowCount ?? 0;
};

const markOf = async (userId: string): Promise<Date | null> => {
  const result = await pool.query<{ notices_acknowledged_at: Date | null }>(
    "select notices_acknowledged_at from users where id = $1",
    [userId],
  );
  return result.rows[0]?.notices_acknowledged_at ?? null;
};

const person = (owner: { id: string; login: string }, name = "An Owner"): Person => ({
  id: owner.id,
  name,
  login: owner.login,
});

describe("GET /auth/notices: what makes a line (TC-AUTH-22)", () => {
  it("is empty, with nothing to acknowledge, when nothing happened", async () => {
    const { cookie } = await watcher();

    expect(await read(cookie)).toEqual({ items: [], through: null });
  });

  it("shows a new Owner account, and not a new staff account", async () => {
    const { owner, cookie } = await watcher();
    const routes = userRoutes(server, cookie);
    const body = newUserBody({ role: "owner", name: "Second Owner" });

    const created = await routes.create(body);
    await routes.create(newUserBody());

    const notice = await read(cookie);
    expect(notice.items).toEqual([
      {
        kind: "owner_created",
        occurredAt: notice.through,
        count: 1,
        account: {
          id: (created.body as { id: string }).id,
          name: "Second Owner",
          login: body["login"],
        },
        actor: person(owner),
        role: "owner",
        operator: null,
        job: null,
      },
    ]);
  });

  it("shows a role change either way, and a change of purchase entry", async () => {
    const { owner, cookie } = await watcher();
    const routes = userRoutes(server, cookie);
    const staff = await insertStaff();

    await routes.edit(staff.id, 1, { role: "owner", currentPassword });
    await routes.edit(staff.id, 2, { role: "staff", currentPassword });
    await routes.edit(staff.id, 3, { allowPurchaseEntry: true, currentPassword });

    const notice = await read(cookie);
    expect(notice.items).toMatchObject([
      { kind: "permission_changed", role: null },
      { kind: "role_changed", role: "staff" },
      { kind: "role_changed", role: "owner" },
    ]);
    for (const line of notice.items) {
      expect(line).toMatchObject({
        account: person(staff, "A Seller"),
        actor: person(owner),
        count: 1,
      });
    }
  });

  it("shows a password reset and an authenticator reset", async () => {
    const { owner, cookie } = await watcher();
    const routes = userRoutes(server, cookie);
    const staff = await insertStaff();
    const other = await insertEnrolledOwner(pool, { name: "Other Owner" });

    await routes.resetPassword(staff.id, { temporaryPassword: TEMPORARY, currentPassword });
    await routes.resetTotp(other.id, { currentPassword });

    expect((await read(cookie)).items).toMatchObject([
      {
        kind: "authenticator_reset",
        account: person(other, "Other Owner"),
        actor: person(owner),
      },
      { kind: "password_reset", account: person(staff, "A Seller"), actor: person(owner) },
    ]);
  });

  it("shows the use of the recovery tool, with its operator and no actor", async () => {
    const { cookie } = await watcher();
    const other = await insertEnrolledOwner(pool, { name: "Locked Out" });
    const newIdOf = createIdGenerator(systemClock);

    await recoverOwner(
      {
        database: server.app.get<Database>(DATABASE),
        clock: systemClock,
        newId: newIdOf,
        hasher,
        audit: new AuditService(newIdOf),
      },
      { login: other.login, operator: "Invented Operator" },
    );

    expect((await read(cookie)).items).toEqual([
      expect.objectContaining({
        kind: "owner_recovered",
        account: person(other, "Locked Out"),
        actor: null,
        operator: "Invented Operator",
        count: 1,
      }),
    ]);
  });

  it("shows an Owner's sign-in from an address not seen before, and not their first", async () => {
    const { cookie } = await watcher();
    const other = await insertEnrolledOwner(pool, { name: "Travelling Owner" });

    await cookieFor(other);
    const afterFirst = await read(cookie);
    await cookieFor(other, newAddress(), 1);

    expect(afterFirst.items).toEqual([]);
    expect((await read(cookie)).items).toEqual([
      expect.objectContaining({
        kind: "new_address",
        account: person(other, "Travelling Owner"),
        actor: null,
        count: 1,
      }),
    ]);
  });

  it("shows a staff account paused by thirty failed sign-ins", async () => {
    const { cookie } = await watcher();
    const staff = await insertStaff();
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await signIn(server, { login: staff.login, password: "a wrong guess" });
    }

    const notice = await read(cookie);

    expect(notice.items).toEqual([
      expect.objectContaining({
        kind: "account_paused",
        account: person(staff, "A Seller"),
        count: 1,
      }),
    ]);
  });

  it("shows a delayed Owner account, failed approvals and a wrong server clock", async () => {
    const { owner, cookie } = await watcher();
    const at = await databaseNow();

    await insertEvent("owner_delayed", owner.id, new Date(at.getTime() + 1000));
    await insertEvent("approval_failed", owner.id, new Date(at.getTime() + 2000));
    await insertEvent("clock_drift", null, new Date(at.getTime() + 3000));

    expect((await read(cookie)).items).toMatchObject([
      { kind: "clock_drift", account: null, actor: null },
      { kind: "approval_failed", account: person(owner) },
      { kind: "owner_delayed", account: person(owner) },
    ]);
  });

  it("shows a failed reconciliation, and no other job and no run that succeeded", async () => {
    const { cookie } = await watcher();
    const at = await databaseNow();

    await insertRun("reconciliation", "failed", new Date(at.getTime() + 1000));
    await insertRun("reconciliation", "succeeded", new Date(at.getTime() + 2000));
    await insertRun("purge_idempotency", "failed", new Date(at.getTime() + 3000));
    await insertRun("clock_check", "failed", new Date(at.getTime() + 4000));
    await insertRun("audit_digest", "failed", new Date(at.getTime() + 5000));

    expect((await read(cookie)).items).toMatchObject([
      { kind: "job_failed", job: "audit_digest", account: null, actor: null, count: 1 },
      { kind: "job_failed", job: "reconciliation" },
    ]);
  });

  it("shows nothing for what is not a notice", async () => {
    const { owner, cookie } = await watcher();
    const routes = userRoutes(server, cookie);
    const staff = await insertStaff();
    const at = await databaseNow();

    await routes.edit(staff.id, 1, { name: "Renamed Seller", currentPassword });
    await routes.edit(staff.id, 2, { isActive: false, currentPassword });
    await routes.release(staff.id, { currentPassword });
    await signIn(server, { login: staff.login, password: "a wrong guess" });
    await insertEvent("login_failed", owner.id, new Date(at.getTime() + 1000));
    await insertEvent("login_refused", owner.id, new Date(at.getTime() + 1000));
    await insertEvent("forbidden", owner.id, new Date(at.getTime() + 1000));
    await insertEvent("csp_report", null, new Date(at.getTime() + 1000));
    await server.http().post("/api/v1/auth/step-up").set("Cookie", cookie).send({
      password: PASSWORD,
    });
    await server.http().post("/api/v1/auth/totp/backup-codes").set("Cookie", cookie).send({});

    expect(await read(cookie)).toEqual({ items: [], through: null });
  });

  it("carries no address, hash or code, in the answer or in the log", async () => {
    const { cookie } = await watcher();
    const other = await insertEnrolledOwner(pool);
    const first = newAddress();
    const second = newAddress();
    await cookieFor(other, first);
    await cookieFor(other, second, 1);

    const text = JSON.stringify(await read(cookie));

    for (const secret of [first, second, "fake$", PASSWORD, "password", "secret"]) {
      expect(text, secret).not.toContain(secret);
    }
    expect(Object.keys((await read(cookie)).items[0] ?? {}).sort()).toEqual(
      ["account", "actor", "count", "job", "kind", "occurredAt", "operator", "role"].sort(),
    );
  });
});

describe("GET /auth/notices: grouping, order and bound", () => {
  // Shop days are days in Asia/Dhaka, six hours ahead of UTC: a shop day starts at 18:00 UTC.
  const DAY = (day: number, time: string): Date => new Date(`2099-03-${String(day)}T${time}Z`);

  it("makes one line of an Owner's new addresses of one shop day, with their number", async () => {
    const { owner, cookie } = await watcher();

    await insertEvent("new_address", owner.id, DAY(10, "02:00:00"));
    await insertEvent("new_address", owner.id, DAY(10, "09:30:00"));
    await insertEvent("new_address", owner.id, DAY(10, "05:00:00"));

    expect((await read(cookie)).items).toEqual([
      expect.objectContaining({
        kind: "new_address",
        count: 3,
        occurredAt: "2099-03-10T09:30:00.000Z",
        account: person(owner),
      }),
    ]);
  });

  it("keeps accounts, days and kinds apart", async () => {
    const { owner, cookie } = await watcher();
    const other = await insertEnrolledOwner(pool, { name: "Other Owner" });

    await insertEvent("new_address", owner.id, DAY(10, "02:00:00"));
    await insertEvent("new_address", other.id, DAY(10, "03:00:00"));
    await insertEvent("new_address", owner.id, DAY(11, "02:00:00"));
    await insertEvent("owner_delayed", owner.id, DAY(10, "04:00:00"));
    await insertEvent("owner_delayed", owner.id, DAY(10, "04:00:01"));

    const lines = (await read(cookie)).items.map(
      (item) =>
        `${item.kind} ${item.account?.name ?? ""} ${item.occurredAt} x${String(item.count)}`,
    );
    expect(lines).toEqual([
      "new_address An Owner 2099-03-11T02:00:00.000Z x1",
      "owner_delayed An Owner 2099-03-10T04:00:01.000Z x2",
      "new_address Other Owner 2099-03-10T03:00:00.000Z x1",
      "new_address An Owner 2099-03-10T02:00:00.000Z x1",
    ]);
  });

  it("counts the day as the shop does: 17:59 and 18:01 UTC are two days", async () => {
    const { owner, cookie } = await watcher();

    await insertEvent("new_address", owner.id, DAY(10, "17:59:00"));
    await insertEvent("new_address", owner.id, DAY(10, "18:01:00"));
    await insertEvent("new_address", owner.id, DAY(11, "17:58:00"));

    expect((await read(cookie)).items.map((item) => [item.occurredAt, item.count])).toEqual([
      ["2099-03-11T17:58:00.000Z", 2],
      ["2099-03-10T17:59:00.000Z", 1],
    ]);
  });

  it("makes one line of a thousand events of one day", async () => {
    const { owner, cookie } = await watcher();
    await pool.query(
      `insert into security_events (id, kind, user_id, occurred_at)
       select gen_random_uuid(), 'owner_delayed', $1, $2::timestamptz + make_interval(secs => n)
         from generate_series(1, 1000) as n`,
      [owner.id, DAY(10, "18:00:00")],
    );

    const notice = await read(cookie);

    expect(notice.items).toHaveLength(1);
    expect(notice.items[0]).toMatchObject({ kind: "owner_delayed", count: 1000 });
    expect(notice.through).toBe("2099-03-10T18:16:40.000Z");
  });

  it("puts the newest line first, whatever it comes from, and gives its time as `through`", async () => {
    const { owner, cookie } = await watcher();
    const staff = await insertStaff();
    await userRoutes(server, cookie).resetPassword(staff.id, {
      temporaryPassword: TEMPORARY,
      currentPassword,
    });
    const at = await databaseNow();
    await insertRun("reconciliation", "failed", new Date(at.getTime() + 60_000));
    await insertEvent("owner_delayed", owner.id, new Date(at.getTime() + 120_000));

    const notice = await read(cookie);

    expect(kindsOf(notice)).toEqual(["owner_delayed", "job_failed", "password_reset"]);
    expect(notice.through).toBe(new Date(at.getTime() + 120_000).toISOString());
    const times = notice.items.map((item) => Date.parse(item.occurredAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it("returns at most 200 lines of the audit history, and one acknowledgement clears them all", async () => {
    const { owner, cookie } = await watcher();
    const staff = await insertStaff();
    const audit = server.app.get(AuditService);
    const database = server.app.get<Database>(DATABASE);
    await runInRequest({ requestId: `notice-test-${newId()}`, ip: "" }, async () => {
      setRequestActor(owner.id);
      await database.transaction(async (tx) => {
        for (let count = 0; count < 300; count += 1) {
          await audit.record(tx, {
            action: "user.password_reset",
            entityType: "user",
            entityId: staff.id,
            reference: staff.login,
          });
        }
      });
    });

    const notice = await read(cookie);
    const acknowledged = await acknowledge(cookie, notice.through);

    expect(notice.items).toHaveLength(200);
    expect(acknowledged.status).toBe(204);
    expect(await read(cookie)).toEqual({ items: [], through: null });
  });
});

describe("the notice stays until acknowledged", () => {
  it("is the same on a second read, and after signing out and in again", async () => {
    const { owner, cookie, ip } = await watcher();
    const staff = await insertStaff();
    await userRoutes(server, cookie).resetPassword(staff.id, {
      temporaryPassword: TEMPORARY,
      currentPassword,
    });
    const first = await read(cookie);

    const second = await read(cookie);
    await server.http().post("/api/v1/auth/logout").set("Cookie", cookie).send({});
    // From the address they signed in from before, so that the sign-in itself is no event.
    const again = await read(await cookieFor(owner, ip, 1));

    expect(first.items).toHaveLength(1);
    expect(second).toEqual(first);
    expect(again).toEqual(first);
  });

  it("has a mark for each Owner: one acknowledges, the other still sees everything", async () => {
    const first = await watcher();
    const second = await insertEnrolledOwner(pool);
    const secondCookie = await cookieFor(second);
    const staff = await insertStaff();
    await userRoutes(server, first.cookie).resetPassword(staff.id, {
      temporaryPassword: TEMPORARY,
      currentPassword,
    });

    await acknowledge(first.cookie, (await read(first.cookie)).through);

    expect(kindsOf(await read(first.cookie))).toEqual([]);
    expect(kindsOf(await read(secondCookie))).toEqual(["password_reset"]);
    expect(await markOf(second.id)).toBeNull();
  });

  it("shows an Owner who never acknowledged nothing older than their own account", async () => {
    const older = await watcher();
    const staff = await insertStaff();
    await userRoutes(server, older.cookie).resetPassword(staff.id, {
      temporaryPassword: TEMPORARY,
      currentPassword,
    });

    const newer = await insertEnrolledOwner(pool);
    const newerCookie = await cookieFor(newer);

    expect(kindsOf(await read(older.cookie))).toEqual(["password_reset"]);
    expect(kindsOf(await read(newerCookie))).toEqual([]);
  });
});

describe("POST /auth/notices/acknowledge (API-AUTH-19)", () => {
  const withOneLine = async (): Promise<Watcher & { staff: { id: string; login: string } }> => {
    const seen = await watcher();
    const staff = await insertStaff();
    await userRoutes(server, seen.cookie).resetPassword(staff.id, {
      temporaryPassword: TEMPORARY,
      currentPassword,
    });
    return { ...seen, staff };
  };

  it("empties the notice, sets the mark to the newest line and is audited once", async () => {
    const { owner, cookie } = await withOneLine();
    const notice = await read(cookie);

    const response = await acknowledge(cookie, notice.through);

    expect(response.status).toBe(204);
    expect(await read(cookie)).toEqual({ items: [], through: null });
    expect((await markOf(owner.id))?.toISOString()).toBe(notice.through);
    expect(await auditCount(owner.id, "auth.notices_acknowledged")).toBe(1);
    const audit = await pool.query<Record<string, unknown>>(
      "select actor_id, reference, before, after from audit_log where entity_id = $1 and action = 'auth.notices_acknowledged'",
      [owner.id],
    );
    expect(audit.rows).toEqual([
      { actor_id: owner.id, reference: owner.login, before: null, after: null },
    ]);
  });

  it("keeps what happened after the Owner looked", async () => {
    const { cookie, staff } = await withOneLine();
    const seen = await read(cookie);
    await userRoutes(server, cookie).edit(staff.id, 1, { role: "owner", currentPassword });

    await acknowledge(cookie, seen.through);

    expect(kindsOf(await read(cookie))).toEqual(["role_changed"]);
  });

  it("cannot be used to hide what happens next: a time far ahead marks only what exists", async () => {
    const { owner, cookie, staff } = await withOneLine();
    const seen = await read(cookie);

    const response = await acknowledge(cookie, "2999-01-01T00:00:00.000Z");
    await userRoutes(server, cookie).edit(staff.id, 1, { role: "owner", currentPassword });

    expect(response.status).toBe(204);
    expect((await markOf(owner.id))?.toISOString()).toBe(seen.through);
    expect(kindsOf(await read(cookie))).toEqual(["role_changed"]);
  });

  it("changes nothing and writes nothing when there is nothing to acknowledge", async () => {
    const { owner, cookie } = await withOneLine();

    const tooEarly = await acknowledge(cookie, "2001-01-01T00:00:00.000Z");

    expect(tooEarly.status).toBe(204);
    expect(await markOf(owner.id)).toBeNull();
    expect(await auditCount(owner.id, "auth.notices_acknowledged")).toBe(0);
    expect(kindsOf(await read(cookie))).toEqual(["password_reset"]);
  });

  it("never moves the mark back", async () => {
    const { owner, cookie, staff } = await withOneLine();
    const first = await read(cookie);
    await userRoutes(server, cookie).edit(staff.id, 1, { role: "owner", currentPassword });
    const second = await read(cookie);

    await acknowledge(cookie, second.through);
    const back = await acknowledge(cookie, first.through);

    expect(back.status).toBe(204);
    expect((await markOf(owner.id))?.toISOString()).toBe(second.through);
    expect(await auditCount(owner.id, "auth.notices_acknowledged")).toBe(1);
  });

  it("sent twice at once marks once and is audited once", async () => {
    const { owner, cookie } = await withOneLine();
    const { through } = await read(cookie);

    const responses = await Promise.all([
      acknowledge(cookie, through),
      acknowledge(cookie, through),
    ]);

    expect(responses.map((response) => response.status)).toEqual([204, 204]);
    expect(await auditCount(owner.id, "auth.notices_acknowledged")).toBe(1);
  });

  it("does not bring back a line whose stored time is finer than a millisecond", async () => {
    const { owner, cookie } = await watcher();
    await pool.query(
      "insert into security_events (id, kind, user_id, occurred_at) values ($1, 'owner_delayed', $2, '2099-03-10 04:00:00.123789+00')",
      [newId(), owner.id],
    );
    const notice = await read(cookie);

    await acknowledge(cookie, notice.through);

    expect(notice.through).toBe("2099-03-10T04:00:00.123Z");
    expect(await read(cookie)).toEqual({ items: [], through: null });
  });

  it.each([
    ["no time", {}],
    ["a text that is no time", { through: "now" }],
    ["null", { through: null }],
    ["an extra field", { through: "2026-12-02T04:00:00.000Z", all: true }],
  ])("refuses a body with %s", async (_name, body) => {
    const { owner, cookie } = await withOneLine();

    const response = await server.http().post(ACKNOWLEDGE).set("Cookie", cookie).send(body);

    expect(response.status).toBe(422);
    expect(await markOf(owner.id)).toBeNull();
  });
});

describe("the notice is for Owners", () => {
  it("is refused to staff, also to staff who may manage users", async () => {
    await watcher();
    for (const permissions of [["sales.create"], ["sales.create", "users.manage"]]) {
      const staff = await insertStaff(permissions);
      const cookie = cookieOf(await signIn(server, { login: staff.login, password: PASSWORD }));

      const got = await server.http().get(NOTICES).set("Cookie", cookie);
      const posted = await acknowledge(cookie, "2026-12-02T04:00:00.000Z");

      expect(got.status).toBe(403);
      expect(codeOf(got)).toBe("FORBIDDEN");
      expect(posted.status).toBe(403);
    }
  });

  it("needs a session", async () => {
    expect((await server.http().get(NOTICES)).status).toBe(401);
    expect((await server.http().post(ACKNOWLEDGE).send({})).status).toBe(401);
  });

  it("comes after the password change and after setting up the authenticator", async () => {
    const fresh = await insertStaff([]);
    await pool.query("update users set role = 'owner', must_change_password = true where id = $1", [
      fresh.id,
    ]);
    const temporary = cookieOf(await signIn(server, { login: fresh.login, password: PASSWORD }));
    const unenrolled = await insertStaff([]);
    await pool.query("update users set role = 'owner' where id = $1", [unenrolled.id]);
    const withoutApp = cookieOf(
      await signIn(server, { login: unenrolled.login, password: PASSWORD }),
    );

    expect(codeOf(await server.http().get(NOTICES).set("Cookie", temporary))).toBe(
      "PASSWORD_CHANGE_REQUIRED",
    );
    expect(codeOf(await server.http().get(NOTICES).set("Cookie", withoutApp))).toBe(
      "SECOND_FACTOR_REQUIRED",
    );
  });
});

describe("failedRuns: the read of job_runs behind the notice", () => {
  const database = server.app.get<Database>(DATABASE);
  const BASE = new Date("2098-05-01T00:00:00.000Z");
  const at = (minutes: number): Date => new Date(BASE.getTime() + minutes * 60_000);
  const runs = (query: Parameters<typeof failedRuns>[1]) =>
    database.snapshot((tx) => failedRuns(tx, query));

  it("returns the failed runs of the named jobs in the window, newest first", async () => {
    await pool.query("delete from job_runs");
    await insertRun("reconciliation", "failed", at(1));
    await insertRun("reconciliation", "failed", at(3));
    await insertRun("audit_digest", "failed", at(2));
    await insertRun("reconciliation", "succeeded", at(4));
    await insertRun("clock_check", "failed", at(5));
    await insertRow(
      "job_runs",
      { id: newId(), job: "reconciliation", started_at: at(6), status: "running" },
      pool,
    );

    const found = await runs({ jobs: ["reconciliation", "audit_digest"], from: at(0), limit: 10 });

    expect(found).toEqual([
      { job: "reconciliation", at: at(3) },
      { job: "audit_digest", at: at(2) },
      { job: "reconciliation", at: at(1) },
    ]);
  });

  it("includes `from`, leaves out `before`, and keeps to its limit", async () => {
    await pool.query("delete from job_runs");
    for (const minute of [1, 2, 3, 4]) {
      await insertRun("reconciliation", "failed", at(minute));
    }
    const jobs = ["reconciliation"];

    const window = await runs({ jobs, from: at(2), before: at(4), limit: 10 });
    const limited = await runs({ jobs, from: at(0), limit: 2 });
    const none = await runs({ jobs: [], from: at(0), limit: 10 });

    expect(window.map((run) => run.at)).toEqual([at(3), at(2)]);
    expect(limited.map((run) => run.at)).toEqual([at(4), at(3)]);
    expect(none).toEqual([]);
  });
});
