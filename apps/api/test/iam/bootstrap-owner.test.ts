import { afterAll, describe, expect, it } from "vitest";

import { AuditService } from "../../src/modules/audit/services/audit.service.js";
import { bootstrapOwner, BootstrapRefused } from "../../src/modules/iam/bootstrap-owner.js";
import { createPasswordHasher } from "../../src/modules/iam/services/password-hasher.js";
import { fixedClock } from "../../src/platform/clock/fixed-clock.js";
import { createDatabase } from "../../src/platform/db/database.js";
import { createIdGenerator } from "../../src/platform/db/id-generator.js";
import { applyMigrations } from "../../src/platform/db/migrate.js";
import { openPool } from "../support/platform.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";

// The one-time command that creates the first Owner (document 09 §2.1, document 11 §3). It must
// work exactly once, on a database with no user at all.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);

const pool = openPool({ max: 4, connectionString: own.appUrl });
const owner = openPool({ max: 1, connectionString: own.migratorUrl });
const clock = fixedClock("2026-12-02T04:00:00.000Z");
const newId = createIdGenerator(clock);
const hasher = createPasswordHasher();
const parts = {
  database: createDatabase(pool),
  clock,
  newId,
  hasher,
  audit: new AuditService(newId),
};

const PASSWORD = "first-Owner-temp-9f2";

type UserRow = {
  id: string;
  login: string;
  name: string;
  role: string;
  is_active: boolean;
  must_change_password: boolean;
  password_hash: string;
  temp_password_expires_at: Date | null;
  password_changed_at: Date | null;
  created_by: string | null;
};

const users = async (): Promise<UserRow[]> => {
  const result = await pool.query<UserRow>("select * from users order by created_at");
  return result.rows;
};

/** Empties the tables the command writes, as the schema owner: the audit log cannot be emptied otherwise. */
const reset = async (): Promise<void> => {
  await owner.query("alter table audit_log disable trigger user");
  await owner.query("truncate audit_log");
  await owner.query("delete from users");
  await owner.query("alter table audit_log enable trigger user");
};

const refusalOf = async (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => "created",
    (error: unknown) =>
      error instanceof BootstrapRefused ? error.reason : `other: ${String(error)}`,
  );

describe("bootstrapOwner", () => {
  it("creates one active Owner with a temporary password that must be changed", async () => {
    await reset();

    const created = await bootstrapOwner(parts, { login: "first.owner", password: PASSWORD });

    const all = await users();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      id: created.id,
      login: "first.owner",
      name: "first.owner",
      role: "owner",
      is_active: true,
      must_change_password: true,
      password_changed_at: null,
      created_by: null,
    });
    // 72 hours after the clock's time.
    expect(all[0]?.temp_password_expires_at?.toISOString()).toBe("2026-12-05T04:00:00.000Z");
  });

  it("stores the password only as an argon2id hash that verifies", async () => {
    const [user] = await users();

    expect(user?.password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(user?.password_hash).not.toContain(PASSWORD);
    expect(await hasher.verify(user?.password_hash ?? "", PASSWORD)).toBe(true);
  });

  it("writes an audit entry that holds neither the password nor the hash", async () => {
    const [user] = await users();
    const audit = await pool.query<Record<string, unknown>>(
      "select actor_id, action, entity_type, entity_id, reference, before, after from audit_log",
    );

    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({
      actor_id: null,
      action: "user.bootstrap",
      entity_type: "user",
      entity_id: user?.id,
      reference: "first.owner",
    });
    const text = JSON.stringify(audit.rows);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain("argon2");
  });

  it("refuses to run a second time", async () => {
    expect(
      await refusalOf(bootstrapOwner(parts, { login: "second.owner", password: PASSWORD })),
    ).toBe("users_exist");
    expect(await users()).toHaveLength(1);
  });

  it("refuses when any user exists, even an inactive staff member", async () => {
    await reset();
    await pool.query(
      "insert into users (id, name, login, password_hash, role, is_active) values ($1, 'Old', 'old.staff', 'x', 'staff', false)",
      [newId()],
    );

    expect(
      await refusalOf(bootstrapOwner(parts, { login: "first.owner", password: PASSWORD })),
    ).toBe("users_exist");
    expect((await users()).map((user) => user.login)).toEqual(["old.staff"]);
  });

  it.each([
    ["too short", "short-9f"],
    ["a common password", "qwertyuiop"],
    ["the login name itself", "First.Owner"],
    ["the shop name", "brother telecom"],
    ["129 characters", `${"a1".repeat(64)}b`],
    ["empty", ""],
  ])("refuses a password that is %s, and creates nobody", async (_name, password) => {
    await reset();

    expect(await refusalOf(bootstrapOwner(parts, { login: "first.owner", password }))).toBe(
      "password_not_allowed",
    );
    expect(await users()).toHaveLength(0);
  });

  it.each([
    ["two characters", "ab"],
    ["41 characters", "a".repeat(41)],
    ["a space inside", "first owner"],
    ["empty", ""],
  ])("refuses a login name of %s", async (_name, login) => {
    await reset();

    expect(await refusalOf(bootstrapOwner(parts, { login, password: PASSWORD }))).toBe(
      "login_not_allowed",
    );
    expect(await users()).toHaveLength(0);
  });

  it("removes the spaces around the login name it was given", async () => {
    await reset();

    await bootstrapOwner(parts, { login: "  first.owner ", password: PASSWORD });

    expect((await users())[0]?.login).toBe("first.owner");
  });

  it("creates exactly one Owner when it is started twice at the same moment", async () => {
    await reset();

    const outcomes = await Promise.all([
      refusalOf(bootstrapOwner(parts, { login: "owner.one", password: PASSWORD })),
      refusalOf(bootstrapOwner(parts, { login: "owner.two", password: PASSWORD })),
    ]);

    expect(outcomes.sort()).toEqual(["created", "users_exist"]);
    expect(await users()).toHaveLength(1);
    const audit = await pool.query("select 1 from audit_log");
    expect(audit.rowCount).toBe(1);
  });

  it("leaves nothing behind when it fails part of the way", async () => {
    await reset();
    const failing = {
      ...parts,
      audit: {
        record: () => Promise.reject(new Error("the audit entry could not be written")),
      } as unknown as AuditService,
    };

    await expect(
      bootstrapOwner(failing, { login: "first.owner", password: PASSWORD }),
    ).rejects.toThrow(/audit entry/);
    expect(await users()).toHaveLength(0);
  });

  it("never puts the password in an error", async () => {
    await reset();
    const failure = await bootstrapOwner(parts, {
      login: "first.owner",
      password: "qwertyuiop",
    }).catch((error: unknown) => `${String(error)} ${JSON.stringify(error)}`);

    expect(failure).not.toContain("qwertyuiop");
  });
});
