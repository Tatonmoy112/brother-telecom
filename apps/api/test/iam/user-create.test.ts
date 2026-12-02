import { Controller, Get } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { Requires } from "../../src/platform/access/route-access.decorators.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { startApp } from "../support/app.js";
import { app as database, newId } from "../support/database.js";
import {
  cookieOf,
  createEnrolledOwner,
  createUser,
  fakeHasher,
  movableClock,
  signIn,
  signInOwner,
} from "../support/iam.js";
import type { EnrolledOwner } from "../support/iam.js";
import {
  codeOf,
  fieldsOf,
  newUserBody,
  PASSWORD,
  TEMPORARY,
  USERS,
  userRoutes,
} from "../support/users.js";

// POST /users (API-AUTH-06; SRS FR-AUTH-005, 006, 011, 020, 023; TC-AUTH-11, 24, 29): an Owner
// creates an account. The password the Owner types is temporary, and the Owner's own password is
// asked for with every request.

@Controller("needs")
class NeedsController {
  @Get("purchase")
  @Requires("purchase.create")
  purchase(): { reached: true } {
    return { reached: true };
  }

  @Get("sale")
  @Requires("sales.create")
  sale(): { reached: true } {
    return { reached: true };
  }
}

const HOUR = 3_600_000;
const clock = movableClock(new Date().toISOString());
const server = await startApp({
  controllers: [NeedsController],
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, fakeHasher()],
  ],
});
const passwordHash = `fake$${PASSWORD}`;

type Acting = { readonly owner: EnrolledOwner; readonly cookie: string };

const acting = async (): Promise<Acting> => {
  const owner = await createEnrolledOwner({ passwordHash });
  return {
    owner,
    cookie: await signInOwner(server, owner, { password: PASSWORD, now: clock.now() }),
  };
};

type Row = Record<string, unknown>;

const userRow = async (login: unknown): Promise<Row | undefined> => {
  const result = await database.query<Row>("select * from users where login = $1", [login]);
  return result.rows[0];
};

const permissionsOf = async (userId: unknown): Promise<string[]> => {
  const result = await database.query<{ permission: string }>(
    "select permission from user_permissions where user_id = $1 order by permission",
    [userId],
  );
  return result.rows.map((row) => row.permission);
};

const reach = async (path: string, cookie: string): Promise<number> =>
  (await server.http().get(`/api/v1/needs/${path}`).set("Cookie", cookie)).status;

/** Signs the new user in and changes the temporary password, as the user would. */
const firstSignIn = async (
  login: unknown,
  newPassword = "my-own-new-Password-7",
): Promise<string> => {
  const response = await signIn(server, { login: String(login), password: TEMPORARY });
  const changed = await server
    .http()
    .post("/api/v1/auth/password")
    .set("Cookie", cookieOf(response))
    .send({ currentPassword: TEMPORARY, newPassword });
  return cookieOf(changed);
};

describe("POST /users (API-AUTH-06, TC-AUTH-11)", () => {
  it("creates a staff user and answers 201 with the user", async () => {
    const { owner, cookie } = await acting();
    const body = newUserBody({ name: "  Rahim Uddin " });

    const response = await userRoutes(server, cookie).create(body);

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      name: "Rahim Uddin",
      login: body["login"],
      role: "staff",
      isActive: true,
      allowPurchaseEntry: false,
      mustChangePassword: true,
      isPaused: false,
      hasSecondFactor: false,
      lastLoginAt: null,
      version: 1,
    });
    const row = await userRow(body["login"]);
    expect(row).toMatchObject({
      id: (response.body as Row)["id"],
      name: "Rahim Uddin",
      role: "staff",
      is_active: true,
      must_change_password: true,
      password_hash: `fake$${TEMPORARY}`,
      created_by: owner.id,
      updated_by: owner.id,
      version: 1,
    });
    expect(await permissionsOf(row?.["id"])).toEqual(["sales.create"]);
  });

  it("gives a temporary password: 72 hours, and to be changed before anything else", async () => {
    const { cookie } = await acting();
    const body = newUserBody();

    await userRoutes(server, cookie).create(body);

    const row = await userRow(body["login"]);
    expect((row?.["temp_password_expires_at"] as Date).getTime()).toBe(
      clock.now().getTime() + 72 * HOUR,
    );
    const first = await signIn(server, { login: String(body["login"]), password: TEMPORARY });
    expect(first.status).toBe(200);
    expect((first.body as { user: Row }).user["mustChangePassword"]).toBe(true);
    const blocked = await server.http().get("/api/v1/needs/sale").set("Cookie", cookieOf(first));
    expect(codeOf(blocked)).toBe("PASSWORD_CHANGE_REQUIRED");

    expect(await reach("sale", await firstSignIn(body["login"]))).toBe(200);
  });

  it("refuses the temporary password once 72 hours have passed", async () => {
    const { cookie } = await acting();
    const early = newUserBody();
    const late = newUserBody();
    await userRoutes(server, cookie).create(early);
    await userRoutes(server, cookie).create(late);

    clock.advance(72 * HOUR - 1000);
    const inTime = await signIn(server, { login: String(early["login"]), password: TEMPORARY });
    clock.advance(1000);
    const tooLate = await signIn(server, { login: String(late["login"]), password: TEMPORARY });

    expect(inTime.status).toBe(200);
    expect(tooLate.status).toBe(401);
    expect(codeOf(tooLate)).toBe("AUTH_INVALID");
  });

  it("allows purchase entry only when asked", async () => {
    const { cookie } = await acting();
    const withIt = newUserBody({ allowPurchaseEntry: true });
    const without = newUserBody();
    const routes = userRoutes(server, cookie);

    const created = await routes.create(withIt);
    await routes.create(without);

    expect((created.body as Row)["allowPurchaseEntry"]).toBe(true);
    expect(await permissionsOf((created.body as Row)["id"])).toEqual([
      "purchase.create",
      "sales.create",
    ]);
    expect(await reach("purchase", await firstSignIn(withIt["login"]))).toBe(200);
    expect(await reach("purchase", await firstSignIn(without["login"]))).toBe(403);
  });

  it("creates an Owner with no permission rows, who must set up an authenticator", async () => {
    const { cookie } = await acting();
    const body = newUserBody({ role: "owner", allowPurchaseEntry: true });

    const response = await userRoutes(server, cookie).create(body);

    expect(response.body).toMatchObject({ role: "owner", allowPurchaseEntry: false });
    expect(await permissionsOf((response.body as Row)["id"])).toEqual([]);
    const blocked = await server
      .http()
      .get("/api/v1/needs/sale")
      .set("Cookie", await firstSignIn(body["login"]));
    expect(codeOf(blocked)).toBe("SECOND_FACTOR_REQUIRED");
  });

  it("creates an account that is switched off, when asked", async () => {
    const { cookie } = await acting();
    const body = newUserBody({ isActive: false });

    const response = await userRoutes(server, cookie).create(body);

    expect((response.body as Row)["isActive"]).toBe(false);
    const attempt = await signIn(server, { login: String(body["login"]), password: TEMPORARY });
    expect(attempt.status).toBe(401);
  });

  it("writes an audit entry by the Owner, without either password", async () => {
    const { owner, cookie } = await acting();
    const body = newUserBody({
      temporaryPassword: "audit-Temp-secret-55",
      allowPurchaseEntry: true,
    });

    const response = await userRoutes(server, cookie).create(body);

    const audit = await database.query<Row>(
      "select * from audit_log where entity_id = $1 and action = 'user.create'",
      [(response.body as Row)["id"]],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({
      actor_id: owner.id,
      entity_type: "user",
      reference: body["login"],
      after: {
        name: "Rahim Uddin",
        login: body["login"],
        role: "staff",
        isActive: true,
        allowPurchaseEntry: true,
      },
    });
    const everything = JSON.stringify([audit.rows, response.body]) + server.logText();
    expect(everything).not.toContain("audit-Temp-secret-55");
    expect(everything).not.toContain(PASSWORD);
  });
});

describe("POST /users: what is refused", () => {
  it("refuses a login name that is taken, in any letter case", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const body = newUserBody();
    await routes.create(body);

    const same = await routes.create(newUserBody({ login: body["login"] }));
    const upper = await routes.create(newUserBody({ login: String(body["login"]).toUpperCase() }));

    expect(same.status).toBe(409);
    expect(codeOf(same)).toBe("LOGIN_EXISTS");
    expect(codeOf(upper)).toBe("LOGIN_EXISTS");
  });

  it.each([
    ["the login name", (body: Row) => String(body["login"]), "PASSWORD_TOO_COMMON"],
    ["the display name", () => "Rahim Uddin", "PASSWORD_TOO_COMMON"],
    ["a common password", () => "1234567890", "PASSWORD_TOO_COMMON"],
    ["nine characters", () => "nine-char", "VALIDATION_FAILED"],
    ["129 characters", () => "p".repeat(129), "VALIDATION_FAILED"],
  ])("refuses a temporary password that is %s, and creates nothing", async (_name, of, code) => {
    const { cookie } = await acting();
    const body = newUserBody();

    const response = await userRoutes(server, cookie).create({
      ...body,
      temporaryPassword: of(body),
    });

    expect(response.status).toBe(422);
    expect(codeOf(response)).toBe(code);
    expect(fieldsOf(response)).toEqual(["temporaryPassword"]);
    expect(await userRow(body["login"])).toBeUndefined();
  });

  it("refuses the shop's name as a temporary password", async () => {
    const shop = await database.query<{ name: string }>("select name from business_settings");
    const { cookie } = await acting();

    const response = await userRoutes(server, cookie).create(
      newUserBody({ temporaryPassword: shop.rows[0]?.name ?? "" }),
    );

    expect(codeOf(response)).toBe("PASSWORD_TOO_COMMON");
  });

  it("asks for the Owner's password in the request, whatever was entered a moment ago", async () => {
    const { cookie } = await acting();
    await server.http().post("/api/v1/auth/step-up").set("Cookie", cookie).send({
      password: PASSWORD,
    });
    const body = newUserBody();
    delete body["currentPassword"];

    const response = await userRoutes(server, cookie).create(body);

    expect(response.status).toBe(422);
    expect(await userRow(body["login"])).toBeUndefined();
  });

  it("refuses a wrong password on its field, and creates nothing", async () => {
    const { cookie } = await acting();
    const body = newUserBody({ currentPassword: "not the password" });

    const response = await userRoutes(server, cookie).create(body);

    expect(response.status).toBe(422);
    expect(codeOf(response)).toBe("VALIDATION_FAILED");
    expect(fieldsOf(response)).toEqual(["currentPassword"]);
    expect(await userRow(body["login"])).toBeUndefined();
  });

  it("ends the session at the fifth wrong password, with no failed sign-in written", async () => {
    const { owner, cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const body = newUserBody({ currentPassword: "not the password" });
    const statuses: number[] = [];
    for (let count = 0; count < 5; count += 1) {
      statuses.push((await routes.create(body)).status);
    }

    const afterwards = await routes.create(newUserBody());

    expect(statuses).toEqual([422, 422, 422, 422, 401]);
    expect(afterwards.status).toBe(401);
    expect(await userRow(body["login"])).toBeUndefined();
    const failures = await database.query(
      "select 1 from login_attempts where user_id = $1 and not succeeded",
      [owner.id],
    );
    expect(failures.rowCount).toBe(0);
  });

  it("is refused to staff, who are not asked for a password first", async () => {
    const staff = await createUser({ passwordHash });
    const cookie = cookieOf(await signIn(server, { login: staff.login, password: PASSWORD }));
    const body = newUserBody({ role: "owner" });

    const response = await userRoutes(server, cookie).create(body);

    expect(response.status).toBe(403);
    expect(codeOf(response)).toBe("FORBIDDEN");
    expect(await userRow(body["login"])).toBeUndefined();
    expect((await server.http().post(USERS).send(body)).status).toBe(401);
  });

  it.each([
    ["no name", { name: undefined }],
    ["a login with a space", { login: "two words" }],
    ["a role that does not exist", { role: "manager" }],
    ["a list of permissions", { permissions: ["users.manage"] }],
  ])("refuses a body with %s", async (_name, change) => {
    const { cookie } = await acting();

    const response = await userRoutes(server, cookie).create(newUserBody(change));

    expect(response.status).toBe(422);
  });
});

describe("POST /users: the idempotency key", () => {
  it("is required", async () => {
    const { cookie } = await acting();
    const body = newUserBody();

    const response = await server.http().post(USERS).set("Cookie", cookie).send(body);

    expect(response.status).toBe(400);
    expect(codeOf(response)).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(await userRow(body["login"])).toBeUndefined();
  });

  it("creates one user when the request is sent twice with one key", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const body = newUserBody();
    const key = newId();

    const first = await routes.create(body, key);
    const second = await routes.create(body, key);

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    const rows = await database.query("select 1 from users where login = $1", [body["login"]]);
    expect(rows.rowCount).toBe(1);
  });

  it("still checks the password when the request is repeated", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const body = newUserBody();
    const key = newId();
    await routes.create(body, key);

    const repeated = await routes.create({ ...body, currentPassword: "not the password" }, key);

    expect(repeated.status).toBe(422);
    expect(fieldsOf(repeated)).toEqual(["currentPassword"]);
  });

  it("refuses one key used for another user", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const key = newId();
    await routes.create(newUserBody(), key);
    const other = newUserBody();

    const response = await routes.create(other, key);

    expect(response.status).toBe(422);
    expect(codeOf(response)).toBe("IDEMPOTENCY_CONFLICT");
    expect(await userRow(other["login"])).toBeUndefined();
  });

  it("can be used again after a refusal, with the mistake corrected", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const body = newUserBody();
    const key = newId();

    const refused = await routes.create({ ...body, currentPassword: "not the password" }, key);
    const created = await routes.create(body, key);

    expect(refused.status).toBe(422);
    expect(created.status).toBe(201);
  });

  it("lets one of two requests for the same login win", async () => {
    const { cookie } = await acting();
    const routes = userRoutes(server, cookie);
    const login = newUserBody()["login"];

    const responses = await Promise.all([
      routes.create(newUserBody({ login, name: "First" })),
      routes.create(newUserBody({ login, name: "Second" })),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const rows = await database.query("select 1 from users where login = $1", [login]);
    expect(rows.rowCount).toBe(1);
  });
});
