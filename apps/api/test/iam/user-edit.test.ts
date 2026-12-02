import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { startApp } from "../support/app.js";
import { app as database, newId } from "../support/database.js";
import {
  cookieOf,
  createEnrolledOwner,
  createUser,
  fakeHasher,
  signIn,
  signInOwner,
} from "../support/iam.js";
import type { EnrolledOwner, TestUser } from "../support/iam.js";
import { codeOf, fieldsOf, PASSWORD, userRoutes } from "../support/users.js";

// PATCH /users/{id} (API-AUTH-07; SRS FR-AUTH-003, 005, 006, 023, FR-GEN-011; TC-AUTH-03, 29):
// an Owner edits an account. The request names the version it was made against, and a change of
// what the user may do ends the user's sessions at once (document 09 §2.4).

const server = await startApp({ overrides: [[PASSWORD_HASHER, fakeHasher()]] });
const passwordHash = `fake$${PASSWORD}`;
const currentPassword = PASSWORD;
const ME = "/api/v1/auth/me";

type Acting = { readonly owner: EnrolledOwner; readonly cookie: string };

const signInAs = (owner: EnrolledOwner): Promise<string> =>
  signInOwner(server, owner, { password: PASSWORD, now: new Date() });

const acting = async (): Promise<Acting> => {
  const owner = await createEnrolledOwner({ passwordHash });
  return { owner, cookie: await signInAs(owner) };
};

const staffCookie = async (user: TestUser): Promise<string> =>
  cookieOf(await signIn(server, { login: user.login, password: PASSWORD }));

const me = async (cookie: string): Promise<number> =>
  (await server.http().get(ME).set("Cookie", cookie)).status;

type Row = Record<string, unknown>;

const userRow = async (id: string): Promise<Row> => {
  const result = await database.query<Row>("select * from users where id = $1", [id]);
  return result.rows[0] ?? {};
};

const permissionsOf = async (userId: string): Promise<string[]> => {
  const result = await database.query<{ permission: string }>(
    "select permission from user_permissions where user_id = $1 order by permission",
    [userId],
  );
  return result.rows.map((row) => row.permission);
};

const auditOf = async (userId: string): Promise<Row[]> => {
  const result = await database.query<Row>(
    "select actor_id, action, reference, before, after from audit_log where entity_id = $1 and action like 'user.%' order by occurred_at, id",
    [userId],
  );
  return result.rows;
};

describe("PATCH /users/{id} (API-AUTH-07)", () => {
  it("changes the name, raises the version and answers with the user", async () => {
    const { owner, cookie } = await acting();
    const staff = await createUser({ passwordHash, name: "Rahim Uddin" });

    const response = await userRoutes(server, cookie).edit(staff.id, 1, {
      name: "  Rahim Uddin Khan ",
      currentPassword,
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: staff.id, name: "Rahim Uddin Khan", version: 2 });
    expect(response.headers["etag"]).toBe('"2"');
    expect(await userRow(staff.id)).toMatchObject({
      name: "Rahim Uddin Khan",
      version: 2,
      updated_by: owner.id,
    });
  });

  it("audits only what changed", async () => {
    const { owner, cookie } = await acting();
    const staff = await createUser({ passwordHash, name: "Rahim Uddin" });

    await userRoutes(server, cookie).edit(staff.id, 1, {
      name: "Rahim Uddin Khan",
      role: "staff",
      isActive: true,
      currentPassword,
    });

    expect(await auditOf(staff.id)).toEqual([
      {
        actor_id: owner.id,
        action: "user.update",
        reference: staff.login,
        before: { name: "Rahim Uddin" },
        after: { name: "Rahim Uddin Khan" },
      },
    ]);
  });

  it("leaves the user signed in when only the name changes", async () => {
    const { cookie } = await acting();
    const staff = await createUser({ passwordHash });
    const theirs = await staffCookie(staff);

    await userRoutes(server, cookie).edit(staff.id, 1, { name: "New Name", currentPassword });

    expect(await me(theirs)).toBe(200);
  });

  it("changes nothing and writes nothing when the values are what they already were", async () => {
    const { cookie } = await acting();
    const staff = await createUser({ passwordHash, name: "Rahim Uddin" });
    const theirs = await staffCookie(staff);

    const response = await userRoutes(server, cookie).edit(staff.id, 1, {
      name: "Rahim Uddin",
      role: "staff",
      allowPurchaseEntry: false,
      currentPassword,
    });

    expect(response.status).toBe(200);
    expect((response.body as Row)["version"]).toBe(1);
    expect(await auditOf(staff.id)).toEqual([]);
    expect(await me(theirs)).toBe(200);
  });
});

describe("PATCH /users/{id}: the version (FR-GEN-011)", () => {
  it("is required", async () => {
    const { cookie } = await acting();
    const staff = await createUser({ passwordHash });

    const response = await userRoutes(server, cookie).edit(staff.id, undefined, {
      name: "New Name",
      currentPassword,
    });

    expect(response.status).toBe(428);
    expect(codeOf(response)).toBe("IF_MATCH_REQUIRED");
  });

  it("refuses an edit made against an older version", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const staff = await createUser({ passwordHash, name: "Rahim Uddin" });
    await routes.edit(staff.id, 1, { name: "First Edit", currentPassword });

    const stale = await routes.edit(staff.id, 1, { name: "Second Edit", currentPassword });
    const unchanged = await routes.edit(staff.id, 1, { name: "First Edit", currentPassword });

    expect(stale.status).toBe(412);
    expect(codeOf(stale)).toBe("STALE_VERSION");
    expect(unchanged.status).toBe(412);
    expect((await userRow(staff.id))["name"]).toBe("First Edit");
  });

  it("lets one of two edits of the same version win", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const staff = await createUser({ passwordHash });

    const responses = await Promise.all([
      routes.edit(staff.id, 1, { name: "One", currentPassword }),
      routes.edit(staff.id, 1, { name: "Two", currentPassword }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 412]);
    expect((await userRow(staff.id))["version"]).toBe(2);
  });

  it("answers 404 for a user that does not exist, and 422 for an ID that is none", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);

    const missing = await routes.edit(newId(), 1, { name: "New Name", currentPassword });
    const malformed = await routes.edit("not-an-id", 1, { name: "New Name", currentPassword });

    expect(missing.status).toBe(404);
    expect(codeOf(missing)).toBe("NOT_FOUND");
    expect(malformed.status).toBe(422);
  });
});

describe("PATCH /users/{id}: the Owner's password (FR-AUTH-023, TC-AUTH-29)", () => {
  it("is asked for in the request, whatever was entered a moment ago", async () => {
    const { cookie } = await acting();
    const staff = await createUser({ passwordHash, name: "Rahim Uddin" });
    await server.http().post("/api/v1/auth/step-up").set("Cookie", cookie).send({
      password: PASSWORD,
    });

    const response = await userRoutes(server, cookie).edit(staff.id, 1, { isActive: false });

    expect(response.status).toBe(422);
    expect((await userRow(staff.id))["is_active"]).toBe(true);
  });

  it("refuses a wrong one on its field and changes nothing", async () => {
    const { cookie } = await acting();
    const staff = await createUser({ passwordHash });

    const response = await userRoutes(server, cookie).edit(staff.id, 1, {
      isActive: false,
      currentPassword: "not the password",
    });

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual(["currentPassword"]);
    expect((await userRow(staff.id))["is_active"]).toBe(true);
  });

  it("is refused to staff before any password is looked at", async () => {
    const staff = await createUser({ passwordHash });
    const other = await createUser({ passwordHash });

    const response = await userRoutes(server, await staffCookie(staff)).edit(other.id, 1, {
      role: "owner",
      currentPassword,
    });

    expect(response.status).toBe(403);
    expect((await userRow(other.id))["role"]).toBe("staff");
  });

  it.each([
    ["nothing to change", { currentPassword }],
    ["a login", { login: "another.login", currentPassword }],
    ["a password", { temporaryPassword: "a-brand-new-Temp-41", currentPassword }],
    ["permissions", { permissions: ["users.manage"], currentPassword }],
  ])("refuses a body with %s", async (_name, body) => {
    const { cookie } = await acting();
    const staff = await createUser({ passwordHash });

    const response = await userRoutes(server, cookie).edit(staff.id, 1, body);

    expect(response.status).toBe(422);
    expect(await userRow(staff.id)).toMatchObject({ login: staff.login, version: 1 });
    expect(await permissionsOf(staff.id)).toEqual(["sales.create"]);
  });
});

describe("PATCH /users/{id}: role and permissions (FR-AUTH-005)", () => {
  it("turns purchase entry on and off, and ends the user's sessions each time", async () => {
    const { owner, cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const staff = await createUser({ passwordHash });
    const before = await staffCookie(staff);

    const on = await routes.edit(staff.id, 1, { allowPurchaseEntry: true, currentPassword });

    expect(on.body).toMatchObject({ allowPurchaseEntry: true, version: 2 });
    expect(await permissionsOf(staff.id)).toEqual(["purchase.create", "sales.create"]);
    expect(await me(before)).toBe(401);

    const between = await staffCookie(staff);
    const off = await routes.edit(staff.id, 2, { allowPurchaseEntry: false, currentPassword });

    expect(off.body).toMatchObject({ allowPurchaseEntry: false, version: 3 });
    expect(await permissionsOf(staff.id)).toEqual(["sales.create"]);
    expect(await me(between)).toBe(401);
    expect(await auditOf(staff.id)).toMatchObject([
      {
        actor_id: owner.id,
        action: "user.permission_change",
        before: { allowPurchaseEntry: false },
        after: { allowPurchaseEntry: true },
      },
      { action: "user.permission_change", after: { allowPurchaseEntry: false } },
    ]);
  });

  it("makes staff an Owner: no permission rows, no pause, sessions ended", async () => {
    const { cookie } = await acting();
    const staff = await createUser({
      passwordHash,
      permissions: ["sales.create", "purchase.create"],
      row: { paused_until: new Date(Date.now() + 600_000) },
    });
    const theirs = await database.query("select 1 from sessions where user_id = $1", [staff.id]);
    expect(theirs.rowCount).toBe(0);
    await database.query(
      "insert into sessions (id, token_hash, user_id, expires_at, last_seen_at) values ($1, $2, $3, now() + interval '1 hour', now())",
      [newId(), Buffer.from(newId()), staff.id],
    );

    const response = await userRoutes(server, cookie).edit(staff.id, 1, {
      role: "owner",
      currentPassword,
    });

    expect(response.body).toMatchObject({
      role: "owner",
      allowPurchaseEntry: false,
      isPaused: false,
      version: 2,
    });
    expect(await userRow(staff.id)).toMatchObject({ role: "owner", paused_until: null });
    expect(await permissionsOf(staff.id)).toEqual([]);
    const sessions = await database.query("select 1 from sessions where user_id = $1", [staff.id]);
    expect(sessions.rowCount).toBe(0);
    expect(await auditOf(staff.id)).toMatchObject([
      {
        action: "user.role_change",
        before: { role: "staff", allowPurchaseEntry: true },
        after: { role: "owner", allowPurchaseEntry: false },
      },
    ]);
  });

  it("makes an Owner staff, with the staff permission and purchase entry only if asked", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const plain = await createEnrolledOwner({ passwordHash });
    const buyer = await createEnrolledOwner({ passwordHash });
    const theirs = await signInAs(plain);

    const first = await routes.edit(plain.id, 1, { role: "staff", currentPassword });
    const second = await routes.edit(buyer.id, 1, {
      role: "staff",
      allowPurchaseEntry: true,
      currentPassword,
    });

    expect(first.body).toMatchObject({ role: "staff", allowPurchaseEntry: false });
    expect(second.body).toMatchObject({ role: "staff", allowPurchaseEntry: true });
    expect(await permissionsOf(plain.id)).toEqual(["sales.create"]);
    expect(await permissionsOf(buyer.id)).toEqual(["purchase.create", "sales.create"]);
    expect(await me(theirs)).toBe(401);
  });

  it("gives an Owner no permission row, whatever the purchase switch says", async () => {
    const { cookie } = await acting();
    const other = await createEnrolledOwner({ passwordHash });

    const response = await userRoutes(server, cookie).edit(other.id, 1, {
      allowPurchaseEntry: true,
      name: "Still An Owner",
      currentPassword,
    });

    expect(response.body).toMatchObject({ role: "owner", allowPurchaseEntry: false, version: 2 });
    expect(await permissionsOf(other.id)).toEqual([]);
  });

  it("keeps a permission that only a future kind of account holds", async () => {
    const { cookie } = await acting();
    const manager = await createUser({ passwordHash, permissions: ["sales.create", "cost.view"] });

    await userRoutes(server, cookie).edit(manager.id, 1, {
      allowPurchaseEntry: true,
      currentPassword,
    });

    expect(await permissionsOf(manager.id)).toEqual([
      "cost.view",
      "purchase.create",
      "sales.create",
    ]);
  });
});

describe("PATCH /users/{id}: switching an account off (FR-AUTH-003, TC-AUTH-03)", () => {
  it("ends the user's sessions at once and refuses their sign-in", async () => {
    const { cookie } = await acting();
    const staff = await createUser({ passwordHash });
    const first = await staffCookie(staff);
    const second = await staffCookie(staff);

    const response = await userRoutes(server, cookie).edit(staff.id, 1, {
      isActive: false,
      currentPassword,
    });

    expect(response.body).toMatchObject({ isActive: false, version: 2 });
    expect(await me(first)).toBe(401);
    expect(await me(second)).toBe(401);
    const attempt = await signIn(server, { login: staff.login, password: PASSWORD });
    expect(attempt.status).toBe(401);
    expect(await auditOf(staff.id)).toMatchObject([
      { action: "user.deactivate", before: { isActive: true }, after: { isActive: false } },
    ]);
  });

  it("lets the user sign in again once switched back on", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const staff = await createUser({ passwordHash, isActive: false });

    await routes.edit(staff.id, 1, { isActive: true, currentPassword });

    expect(await me(await staffCookie(staff))).toBe(200);
    expect(await auditOf(staff.id)).toMatchObject([{ action: "user.activate" }]);
  });

  it("lets an Owner switch themselves off when another Owner remains, and ends their session", async () => {
    const { owner, cookie } = await acting();
    await createEnrolledOwner({ passwordHash });

    const response = await userRoutes(server, cookie).edit(owner.id, 1, {
      isActive: false,
      currentPassword,
    });

    expect(response.status).toBe(200);
    expect(await me(cookie)).toBe(401);
  });
});
