import { afterAll, describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { sealSecret } from "../../src/modules/iam/services/secret-box.js";
import { newTotpSecret } from "../../src/modules/iam/services/totp.js";
import { applyMigrations } from "../../src/platform/db/migrate.js";
import { startApp, testEnv } from "../support/app.js";
import { insertRow, newId } from "../support/database.js";
import { fakeHasher, signInOwner } from "../support/iam.js";
import type { EnrolledOwner } from "../support/iam.js";
import { openPool, pause } from "../support/platform.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";
import { codeOf, PASSWORD, userRoutes } from "../support/users.js";

// SRS FR-AUTH-007, document 08 §5, document 06 §7 step 1 (TC-AUTH-05): at least one active Owner
// must always exist. The rule counts every Owner there is, so these tests have a database of
// their own: the shared one holds the Owners of every other test.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);

const pool = openPool({ max: 3, connectionString: own.appUrl });
const server = await startApp({
  env: { DATABASE_URL: own.appUrl, DATABASE_POOL_MAX: "6" },
  overrides: [[PASSWORD_HASHER, fakeHasher()]],
});
const currentPassword = PASSWORD;

/** An Owner with a confirmed authenticator, in this file's database. */
const createOwner = async (isActive = true): Promise<EnrolledOwner> => {
  const id = newId();
  const login = `owner.${id.slice(-12)}`;
  const secret = newTotpSecret();
  await insertRow(
    "users",
    {
      id,
      name: "An Owner",
      login,
      password_hash: `fake$${PASSWORD}`,
      role: "owner",
      is_active: isActive,
      must_change_password: false,
    },
    pool,
  );
  await insertRow(
    "user_totp",
    {
      user_id: id,
      secret_encrypted: sealSecret(testEnv()["TOTP_ENCRYPTION_KEY"] ?? "", id, secret),
      confirmed_at: new Date(),
    },
    pool,
  );
  return { id, login, secret, backupCodes: [] };
};

const cookieFor = (owner: EnrolledOwner): Promise<string> =>
  signInOwner(server, owner, { password: PASSWORD, now: new Date() });

type OwnerRow = { id: string; role: string; is_active: boolean; version: number };

const rowOf = async (id: string): Promise<OwnerRow | undefined> => {
  const result = await pool.query<OwnerRow>(
    "select id, role, is_active, version from users where id = $1",
    [id],
  );
  return result.rows[0];
};

const activeOwners = async (): Promise<number> => {
  const result = await pool.query("select 1 from users where role = 'owner' and is_active");
  return result.rowCount ?? 0;
};

/** Every test starts from no active Owner but the ones it creates. */
const retireEveryone = async (): Promise<void> => {
  await pool.query("delete from sessions");
  await pool.query("update users set is_active = false");
};

describe("the last active Owner (FR-AUTH-007, TC-AUTH-05)", () => {
  it("cannot be made staff", async () => {
    await retireEveryone();
    const only = await createOwner();
    const routes = userRoutes(server, await cookieFor(only));

    const response = await routes.edit(only.id, 1, { role: "staff", currentPassword });

    expect(response.status).toBe(409);
    expect(codeOf(response)).toBe("LAST_OWNER");
    expect(await rowOf(only.id)).toMatchObject({ role: "owner", is_active: true, version: 1 });
    const permissions = await pool.query("select 1 from user_permissions where user_id = $1", [
      only.id,
    ]);
    expect(permissions.rowCount).toBe(0);
  });

  it("cannot be switched off, and stays signed in", async () => {
    await retireEveryone();
    const only = await createOwner();
    const cookie = await cookieFor(only);

    const response = await userRoutes(server, cookie).edit(only.id, 1, {
      isActive: false,
      currentPassword,
    });

    expect(codeOf(response)).toBe("LAST_OWNER");
    expect(await rowOf(only.id)).toMatchObject({ is_active: true, version: 1 });
    expect((await server.http().get("/api/v1/auth/me").set("Cookie", cookie)).status).toBe(200);
    const audit = await pool.query(
      "select 1 from audit_log where entity_id = $1 and action like 'user.%'",
      [only.id],
    );
    expect(audit.rowCount).toBe(0);
  });

  it("can still be renamed", async () => {
    await retireEveryone();
    const only = await createOwner();

    const response = await userRoutes(server, await cookieFor(only)).edit(only.id, 1, {
      name: "The Only Owner",
      role: "owner",
      isActive: true,
      currentPassword,
    });

    expect(response.status).toBe(200);
  });

  it("is not helped by an Owner who is switched off", async () => {
    await retireEveryone();
    const only = await createOwner();
    await createOwner(false);

    const response = await userRoutes(server, await cookieFor(only)).edit(only.id, 1, {
      isActive: false,
      currentPassword,
    });

    expect(codeOf(response)).toBe("LAST_OWNER");
  });

  it("is whoever remains: of two, one can go and then the other cannot", async () => {
    await retireEveryone();
    const first = await createOwner();
    const second = await createOwner();
    const routes = userRoutes(server, await cookieFor(first));

    const gone = await routes.edit(second.id, 1, { role: "staff", currentPassword });
    const refused = await routes.edit(first.id, 1, { isActive: false, currentPassword });

    expect(gone.status).toBe(200);
    expect(codeOf(refused)).toBe("LAST_OWNER");
    expect(await activeOwners()).toBe(1);
  });

  it("allows an Owner to be switched off and made staff in one edit when another remains", async () => {
    await retireEveryone();
    const first = await createOwner();
    const second = await createOwner();

    const response = await userRoutes(server, await cookieFor(first)).edit(second.id, 1, {
      role: "staff",
      isActive: false,
      currentPassword,
    });

    expect(response.status).toBe(200);
    expect(await rowOf(second.id)).toMatchObject({ role: "staff", is_active: false });
  });
});

/**
 * Holds the lock on the active Owner rows until `count` requests are waiting for it, then lets go.
 * Both requests have then passed every check that comes before the lock, and meet at it.
 */
const meetAtTheLock = async (count: number, requests: () => Promise<unknown>): Promise<void> => {
  const holder = await pool.connect();
  try {
    await holder.query("begin");
    await holder.query(
      "select id from users where role = 'owner' and is_active order by id for no key update",
    );
    const sent = requests();
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const waiting = await pool.query<{ waiting: number }>(
        "select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
      );
      if ((waiting.rows[0]?.waiting ?? 0) >= count) {
        break;
      }
      await pause(25);
    }
    await holder.query("commit");
    await sent;
  } finally {
    holder.release();
  }
};

describe("the last active Owner, with requests at the same moment", () => {
  it("lets exactly one of two Owners make the other staff", async () => {
    await retireEveryone();
    const first = await createOwner();
    const second = await createOwner();
    const [firstCookie, secondCookie] = [await cookieFor(first), await cookieFor(second)];
    let statuses: number[] = [];

    await meetAtTheLock(2, async () => {
      const responses = await Promise.all([
        userRoutes(server, firstCookie).edit(second.id, 1, { role: "staff", currentPassword }),
        userRoutes(server, secondCookie).edit(first.id, 1, { role: "staff", currentPassword }),
      ]);
      statuses = responses.map((response) => response.status);
    });

    expect(statuses.sort()).toEqual([200, 409]);
    expect(await activeOwners()).toBe(1);
  });

  it("lets exactly one of two requests switch off the two Owners", async () => {
    await retireEveryone();
    const first = await createOwner();
    const second = await createOwner();
    const cookie = await cookieFor(first);
    const other = await cookieFor(second);
    let statuses: number[] = [];

    await meetAtTheLock(2, async () => {
      const responses = await Promise.all([
        userRoutes(server, cookie).edit(first.id, 1, { isActive: false, currentPassword }),
        userRoutes(server, other).edit(second.id, 1, { isActive: false, currentPassword }),
      ]);
      statuses = responses.map((response) => response.status);
    });

    expect(statuses.sort()).toEqual([200, 409]);
    expect(await activeOwners()).toBe(1);
  });

  it("keeps one Owner when five Owners are each removed by another at once, many times", async () => {
    for (let round = 0; round < 5; round += 1) {
      await retireEveryone();
      const owners = await Promise.all(Array.from({ length: 5 }, () => createOwner()));
      const cookies: string[] = [];
      for (const owner of owners) {
        cookies.push(await cookieFor(owner));
      }

      const responses = await Promise.all(
        owners.map((owner, index) =>
          userRoutes(server, cookies[(index + 1) % owners.length] ?? "").edit(owner.id, 1, {
            ...(index % 2 === 0 ? { role: "staff" } : { isActive: false }),
            currentPassword,
          }),
        ),
      );
      const statuses = responses.map((response) => response.status);

      // A request whose acting Owner was removed a moment earlier may be answered 401 or 403.
      expect(statuses.every((status) => [200, 409, 401, 403, 422].includes(status))).toBe(true);
      expect(await activeOwners(), `round ${String(round)}: ${statuses.join(",")}`).toBeGreaterThan(
        0,
      );
    }
  });
});
