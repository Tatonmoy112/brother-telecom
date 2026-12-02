import type { Response } from "supertest";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { startApp } from "../support/app.js";
import { app as database, newId } from "../support/database.js";
import {
  codeFor,
  cookieOf,
  createEnrolledOwner,
  createUser,
  fakeHasher,
  movableClock,
  newAddress,
  pendingTokenOf,
  signIn,
  signInOwner,
  verifyCode,
} from "../support/iam.js";
import type { EnrolledOwner, TestUser } from "../support/iam.js";
import { codeOf, fieldsOf, PASSWORD, TEMPORARY, userRoutes } from "../support/users.js";

// Reset of a password, release of a paused account and reset of an authenticator (API-AUTH-08,
// 09, 17; SRS FR-AUTH-006, 011, 012, 016, 023; TC-AUTH-11, 15, 21, 24, 29). Each asks for the
// acting Owner's password in the request and ends the sessions of the account it touches.

const HOUR = 3_600_000;
const clock = movableClock(new Date().toISOString());
const server = await startApp({
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, fakeHasher()],
  ],
});
const passwordHash = `fake$${PASSWORD}`;
const currentPassword = PASSWORD;
const ME = "/api/v1/auth/me";

type Acting = { readonly owner: EnrolledOwner; readonly cookie: string };

const signInAs = (owner: EnrolledOwner): Promise<string> =>
  signInOwner(server, owner, { password: PASSWORD, now: clock.now() });

const acting = async (): Promise<Acting> => {
  const owner = await createEnrolledOwner({ passwordHash });
  return { owner, cookie: await signInAs(owner) };
};

const staffCookie = async (user: TestUser): Promise<string> =>
  cookieOf(await signIn(server, { login: user.login, password: PASSWORD }));

const me = async (cookie: string): Promise<{ status: number; code: unknown }> => {
  const response = await server.http().get(ME).set("Cookie", cookie);
  return { status: response.status, code: codeOf(response) };
};

type Row = Record<string, unknown>;

const userRow = async (id: string): Promise<Row> => {
  const result = await database.query<Row>("select * from users where id = $1", [id]);
  return result.rows[0] ?? {};
};

const count = async (table: string, userId: string): Promise<number> => {
  const result = await database.query(`select 1 from ${table} where user_id = $1`, [userId]);
  return result.rowCount ?? 0;
};

const auditOf = async (userId: string, action: string): Promise<Row[]> => {
  const result = await database.query<Row>(
    "select actor_id, action, reference, before, after from audit_log where entity_id = $1 and action = $2",
    [userId, action],
  );
  return result.rows;
};

describe("POST /users/{id}/reset-password (API-AUTH-08, TC-AUTH-11)", () => {
  it("sets a temporary password: the old one stops, the new one must be changed", async () => {
    const { owner, cookie } = await acting();
    const staff = await createUser({ passwordHash });

    const response = await userRoutes(server, cookie).resetPassword(staff.id, {
      temporaryPassword: TEMPORARY,
      currentPassword,
    });

    expect(response.status).toBe(204);
    const row = await userRow(staff.id);
    expect(row).toMatchObject({
      password_hash: `fake$${TEMPORARY}`,
      must_change_password: true,
      updated_by: owner.id,
      version: 1,
    });
    expect((row["temp_password_expires_at"] as Date).getTime()).toBe(
      clock.now().getTime() + 72 * HOUR,
    );
    expect((row["password_changed_at"] as Date).getTime()).toBe(clock.now().getTime());
    expect((await signIn(server, { login: staff.login, password: PASSWORD })).status).toBe(401);
    const first = await signIn(server, { login: staff.login, password: TEMPORARY });
    expect((first.body as { user: Row }).user["mustChangePassword"]).toBe(true);
  });

  it("ends every session of the user at once", async () => {
    const { cookie } = await acting();
    const staff = await createUser({ passwordHash });
    const sessions = [await staffCookie(staff), await staffCookie(staff)];

    await userRoutes(server, cookie).resetPassword(staff.id, {
      temporaryPassword: TEMPORARY,
      currentPassword,
    });

    expect((await me(sessions[0] ?? "")).status).toBe(401);
    expect((await me(sessions[1] ?? "")).status).toBe(401);
    expect(await count("sessions", staff.id)).toBe(0);
  });

  it("stops working after 72 hours (TC-AUTH-24)", async () => {
    const { cookie } = await acting();
    const early = await createUser({ passwordHash });
    const late = await createUser({ passwordHash });
    const routes = userRoutes(server, cookie);
    await routes.resetPassword(early.id, { temporaryPassword: TEMPORARY, currentPassword });
    await routes.resetPassword(late.id, { temporaryPassword: TEMPORARY, currentPassword });

    clock.advance(72 * HOUR - 1000);
    const inTime = await signIn(server, { login: early.login, password: TEMPORARY });
    clock.advance(1000);
    const tooLate = await signIn(server, { login: late.login, password: TEMPORARY });

    expect(inTime.status).toBe(200);
    expect(tooLate.status).toBe(401);
  });

  it("leaves an Owner's authenticator alone: a code is still asked for", async () => {
    const { cookie } = await acting();
    const other = await createEnrolledOwner({ passwordHash });

    await userRoutes(server, cookie).resetPassword(other.id, {
      temporaryPassword: TEMPORARY,
      currentPassword,
    });

    const first = await signIn(server, { login: other.login, password: TEMPORARY });
    expect(first.body).toMatchObject({ codeRequired: true });
    expect(await count("user_totp", other.id)).toBe(1);
    expect(await count("user_backup_codes", other.id)).toBe(10);
  });

  it("is audited without the password, and neither password is logged", async () => {
    const { owner, cookie } = await acting();
    const staff = await createUser({ passwordHash });

    const response = await userRoutes(server, cookie).resetPassword(staff.id, {
      temporaryPassword: "reset-Temp-secret-77",
      currentPassword,
    });

    const audit = await auditOf(staff.id, "user.password_reset");
    expect(audit).toEqual([
      {
        actor_id: owner.id,
        action: "user.password_reset",
        reference: staff.login,
        before: null,
        after: null,
      },
    ]);
    const everything = JSON.stringify([audit, response.body]) + server.logText();
    expect(everything).not.toContain("reset-Temp-secret-77");
    expect(everything).not.toContain(PASSWORD);
  });

  it.each([
    ["the login name", (user: TestUser) => user.login, "PASSWORD_TOO_COMMON"],
    ["the display name", () => "Test User 1", "PASSWORD_TOO_COMMON"],
    ["a common password", () => "1234567890", "PASSWORD_TOO_COMMON"],
    ["nine characters", () => "nine-char", "VALIDATION_FAILED"],
    ["129 characters", () => "p".repeat(129), "VALIDATION_FAILED"],
  ])("refuses a temporary password that is %s, and changes nothing", async (_name, of, code) => {
    const { cookie } = await acting();
    const staff = await createUser({ passwordHash, name: "Test User 1" });
    const theirs = await staffCookie(staff);

    const response = await userRoutes(server, cookie).resetPassword(staff.id, {
      temporaryPassword: of(staff),
      currentPassword,
    });

    expect(response.status).toBe(422);
    expect(codeOf(response)).toBe(code);
    expect(fieldsOf(response)).toEqual(["temporaryPassword"]);
    expect((await userRow(staff.id))["password_hash"]).toBe(passwordHash);
    expect((await me(theirs)).status).toBe(200);
  });

  it("is refused on oneself: one's own password is changed with the current one", async () => {
    const { owner, cookie } = await acting();

    const response = await userRoutes(server, cookie).resetPassword(owner.id, {
      temporaryPassword: TEMPORARY,
      currentPassword,
    });

    expect(response.status).toBe(422);
    expect((await userRow(owner.id))["password_hash"]).toBe(passwordHash);
    expect((await me(cookie)).status).toBe(200);
  });

  it("answers 404 for a user that does not exist", async () => {
    const { cookie } = await acting();

    const response = await userRoutes(server, cookie).resetPassword(newId(), {
      temporaryPassword: TEMPORARY,
      currentPassword,
    });

    expect(response.status).toBe(404);
  });
});

describe("the acting user's password, on every one of these routes (FR-AUTH-023, TC-AUTH-29)", () => {
  type Call = (routes: ReturnType<typeof userRoutes>, id: string, body: Row) => Promise<Response>;
  const calls: [string, Call, Row][] = [
    [
      "reset-password",
      (routes, id, body) => routes.resetPassword(id, body),
      {
        temporaryPassword: TEMPORARY,
      },
    ],
    ["release", (routes, id, body) => routes.release(id, body), {}],
    ["reset-totp", (routes, id, body) => routes.resetTotp(id, body), {}],
  ];

  it.each(calls)("%s: missing or wrong, nothing happens", async (_name, call, body) => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const target = await createEnrolledOwner({ passwordHash });
    const theirs = await signInAs(target);
    await server.http().post("/api/v1/auth/step-up").set("Cookie", cookie).send({
      password: PASSWORD,
    });

    const missing = await call(routes, target.id, body);
    const wrong = await call(routes, target.id, {
      ...body,
      currentPassword: "not the password",
    });

    expect(missing.status).toBe(422);
    expect(wrong.status).toBe(422);
    expect(fieldsOf(wrong)).toEqual(["currentPassword"]);
    expect((await me(theirs)).status).toBe(200);
    expect((await userRow(target.id))["password_hash"]).toBe(passwordHash);
    expect(await count("user_totp", target.id)).toBe(1);
  });

  it("five wrong ones across these routes end the session and add no failed sign-in", async () => {
    const { owner, cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const target = await createEnrolledOwner({ passwordHash });
    const wrong = { currentPassword: "not the password" };

    const statuses = [
      (await routes.resetPassword(target.id, { ...wrong, temporaryPassword: TEMPORARY })).status,
      (await routes.release(target.id, wrong)).status,
      (await routes.resetTotp(target.id, wrong)).status,
      (await routes.edit(target.id, 1, { ...wrong, isActive: false })).status,
      (await routes.resetTotp(target.id, wrong)).status,
    ];
    const afterwards = await routes.resetTotp(target.id, { currentPassword });

    expect(statuses).toEqual([422, 422, 422, 422, 401]);
    expect(afterwards.status).toBe(401);
    expect(await count("user_totp", target.id)).toBe(1);
    const failures = await database.query(
      "select 1 from login_attempts where user_id = $1 and not succeeded",
      [owner.id],
    );
    expect(failures.rowCount).toBe(0);
  });

  it.each(calls)("%s: refused to staff", async (_name, call, body) => {
    const staff = await createUser({ passwordHash });
    const target = await createEnrolledOwner({ passwordHash });

    const response = await call(userRoutes(server, await staffCookie(staff)), target.id, {
      ...body,
      currentPassword,
    });

    expect(response.status).toBe(403);
    expect(await count("user_totp", target.id)).toBe(1);
  });
});

describe("POST /users/{id}/release (API-AUTH-09, TC-AUTH-15)", () => {
  it("lets a staff account paused by thirty failures sign in again", async () => {
    const { owner, cookie } = await acting();
    const staff = await createUser({ passwordHash });
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await signIn(server, { login: staff.login, password: "a wrong guess", ip: newAddress() });
    }
    const paused = await signIn(server, { login: staff.login, password: PASSWORD });

    const response = await userRoutes(server, cookie).release(staff.id, { currentPassword });

    expect(paused.status).toBe(401);
    expect(response.status).toBe(204);
    expect(await userRow(staff.id)).toMatchObject({ paused_until: null, updated_by: owner.id });
    expect((await signIn(server, { login: staff.login, password: PASSWORD })).status).toBe(200);
    expect(await auditOf(staff.id, "user.release")).toMatchObject([
      { actor_id: owner.id, reference: staff.login },
    ]);
  });

  it("answers the same for an account that is not paused, and writes nothing", async () => {
    const { cookie } = await acting();
    const staff = await createUser({ passwordHash });
    const theirs = await staffCookie(staff);

    const response = await userRoutes(server, cookie).release(staff.id, { currentPassword });

    expect(response.status).toBe(204);
    expect(await auditOf(staff.id, "user.release")).toEqual([]);
    expect((await me(theirs)).status).toBe(200);
  });

  it("answers 404 for a user that does not exist", async () => {
    const { cookie } = await acting();

    expect((await userRoutes(server, cookie).release(newId(), { currentPassword })).status).toBe(
      404,
    );
  });
});

describe("POST /users/{id}/reset-totp (API-AUTH-17, TC-AUTH-21)", () => {
  it("clears another Owner's authenticator, backup codes and sessions", async () => {
    const { owner, cookie } = await acting();
    const target = await createEnrolledOwner({ passwordHash });
    const theirs = await signInAs(target);

    const response = await userRoutes(server, cookie).resetTotp(target.id, { currentPassword });

    expect(response.status).toBe(204);
    expect(await count("user_totp", target.id)).toBe(0);
    expect(await count("user_backup_codes", target.id)).toBe(0);
    expect(await count("sessions", target.id)).toBe(0);
    expect((await me(theirs)).status).toBe(401);
    expect(await auditOf(target.id, "user.totp_reset")).toEqual([
      {
        actor_id: owner.id,
        action: "user.totp_reset",
        reference: target.login,
        before: null,
        after: null,
      },
    ]);
  });

  it("makes the Owner set up an authenticator again at the next sign-in", async () => {
    const { cookie } = await acting();
    const target = await createEnrolledOwner({ passwordHash });
    await userRoutes(server, cookie).resetTotp(target.id, { currentPassword });

    const first = await signIn(server, { login: target.login, password: PASSWORD });

    expect(first.status).toBe(200);
    expect(first.body).not.toHaveProperty("codeRequired");
    expect(await me(cookieOf(first))).toEqual({ status: 200, code: undefined });
    const sessions = await server
      .http()
      .get("/api/v1/auth/sessions")
      .set("Cookie", cookieOf(first));
    expect(codeOf(sessions)).toBe("SECOND_FACTOR_REQUIRED");
    const enrol = await server
      .http()
      .post("/api/v1/auth/totp/enrol")
      .set("Cookie", cookieOf(first))
      .send({});
    expect(enrol.status).toBe(200);
  });

  it("stops a sign-in of that Owner that was waiting for its code", async () => {
    const { cookie } = await acting();
    const target = await createEnrolledOwner({ passwordHash });
    const ip = newAddress();
    const pendingToken = await pendingTokenOf(server, {
      login: target.login,
      password: PASSWORD,
      ip,
    });

    await userRoutes(server, cookie).resetTotp(target.id, { currentPassword });
    const verify = await verifyCode(server, {
      pendingToken,
      code: codeFor(target.secret, clock.now()),
      ip,
    });
    const backup = await verifyCode(server, {
      pendingToken,
      code: target.backupCodes[0] ?? "",
      ip,
    });

    expect(verify.status).toBe(401);
    expect(backup.status).toBe(401);
    expect(await count("login_challenges", target.id)).toBe(0);
    expect(await count("sessions", target.id)).toBe(0);
  });

  it("is refused on oneself", async () => {
    const { owner, cookie } = await acting();

    const response = await userRoutes(server, cookie).resetTotp(owner.id, { currentPassword });

    expect(response.status).toBe(422);
    expect(await count("user_totp", owner.id)).toBe(1);
    expect((await me(cookie)).status).toBe(200);
  });

  it("is refused for a staff account, which has no authenticator", async () => {
    const { cookie } = await acting();
    const staff = await createUser({ passwordHash });
    const theirs = await staffCookie(staff);

    const response = await userRoutes(server, cookie).resetTotp(staff.id, { currentPassword });

    expect(response.status).toBe(422);
    expect((await me(theirs)).status).toBe(200);
  });

  it("ends the sessions of an Owner who has no authenticator yet, and changes nothing else", async () => {
    const { cookie } = await acting();
    const fresh = await createUser({ passwordHash, role: "owner" });
    const theirs = cookieOf(await signIn(server, { login: fresh.login, password: PASSWORD }));

    const response = await userRoutes(server, cookie).resetTotp(fresh.id, { currentPassword });

    expect(response.status).toBe(204);
    expect((await me(theirs)).status).toBe(401);
    expect((await signIn(server, { login: fresh.login, password: PASSWORD })).status).toBe(200);
  });

  it("answers 404 for a user that does not exist", async () => {
    const { cookie } = await acting();

    expect((await userRoutes(server, cookie).resetTotp(newId(), { currentPassword })).status).toBe(
      404,
    );
  });

  it("sent twice at once clears the authenticator once and both are answered", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const target = await createEnrolledOwner({ passwordHash });

    const responses = await Promise.all([
      routes.resetTotp(target.id, { currentPassword }),
      routes.resetTotp(target.id, { currentPassword }),
    ]);

    expect(responses.map((response) => response.status)).toEqual([204, 204]);
    expect(await count("user_totp", target.id)).toBe(0);
  });
});
