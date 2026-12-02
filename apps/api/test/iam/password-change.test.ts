import { Controller, Get } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { SignedIn } from "../../src/platform/access/route-access.decorators.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { startApp } from "../support/app.js";
import { app as database } from "../support/database.js";
import {
  cookieOf,
  createUser,
  fakeHasher,
  movableClock,
  SESSION_COOKIE,
  setCookieLine,
  signIn,
} from "../support/iam.js";
import type { TestUser } from "../support/iam.js";

// API-AUTH-04 (document 09 §2.2; FR-AUTH-008, 011, 020; TC-AUTH-24): a user changes their own
// password by giving the current one. For a password set by someone else it is the first thing
// they must do.

@Controller("shop")
class ShopController {
  @Get("anything")
  @SignedIn()
  anything(): { reached: true } {
    return { reached: true };
  }
}

const OLD = "the green rickshaw waits";
const NEW = "nine quiet boats at dawn";
const CHANGE = "/api/v1/auth/password";
const clock = movableClock(new Date().toISOString());
const server = await startApp({
  controllers: [ShopController],
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, fakeHasher()],
  ],
});

type Signed = { readonly user: TestUser; readonly cookie: string };
type NewUser = Partial<Parameters<typeof createUser>[0]>;

const signedIn = async (overrides: NewUser = {}, existing?: TestUser): Promise<Signed> => {
  const user = existing ?? (await createUser({ passwordHash: `fake$${OLD}`, ...overrides }));
  const cookie = cookieOf(await signIn(server, { login: user.login, password: OLD }));
  return { user, cookie };
};

const change = (cookie: string, body: object = { currentPassword: OLD, newPassword: NEW }) =>
  server.http().post(CHANGE).set("Cookie", cookie).send(body);

const reach = async (cookie: string): Promise<{ status: number; code: unknown }> => {
  const response = await server.http().get("/api/v1/shop/anything").set("Cookie", cookie);
  return { status: response.status, code: (response.body as { code?: unknown }).code };
};

const userRow = async (user: TestUser): Promise<Record<string, unknown>> => {
  const result = await database.query<Record<string, unknown>>(
    "select password_hash, must_change_password, temp_password_expires_at, password_changed_at from users where id = $1",
    [user.id],
  );
  return result.rows[0] ?? {};
};

const canSignInWith = async (user: TestUser, password: string): Promise<boolean> =>
  (await signIn(server, { login: user.login, password })).status === 200;

const sessionCount = async (user: TestUser): Promise<number> => {
  const result = await database.query("select 1 from sessions where user_id = $1", [user.id]);
  return result.rowCount ?? -1;
};

describe("POST /auth/password (FR-AUTH-008)", () => {
  it("changes the password: the old one no longer signs in, the new one does", async () => {
    const { user, cookie } = await signedIn({ name: "Rahim Uddin" });

    const response = await change(cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: {
        id: user.id,
        name: "Rahim Uddin",
        login: user.login,
        role: "staff",
        permissions: ["sales.create"],
        mustChangePassword: false,
      },
    });
    expect(await canSignInWith(user, OLD)).toBe(false);
    expect(await canSignInWith(user, NEW)).toBe(true);
  });

  it("stores a hash, never the password", async () => {
    const { user, cookie } = await signedIn();

    await change(cookie);

    expect((await userRow(user))["password_hash"]).toBe(`fake$${NEW}`);
  });

  it("keeps this device signed in with a new token; the old cookie is refused", async () => {
    const { cookie } = await signedIn();

    const response = await change(cookie);
    const line = setCookieLine(response);
    const fresh = cookieOf(response);
    const attributes = line.split(";").map((part) => part.trim().toLowerCase());

    expect(fresh.startsWith(`${SESSION_COOKIE}=`)).toBe(true);
    expect(fresh).not.toBe(cookie);
    expect(attributes).toEqual(
      expect.arrayContaining(["httponly", "secure", "samesite=strict", "path=/"]),
    );
    expect((await reach(fresh)).status).toBe(200);
    expect((await reach(cookie)).status).toBe(401);
  });

  it("ends every other session of the user, and nobody else's (document 09 §2.2)", async () => {
    const here = await signedIn();
    const elsewhere = await signedIn({}, here.user);
    const third = await signedIn({}, here.user);
    const bystander = await signedIn();

    const fresh = cookieOf(await change(here.cookie));

    expect((await reach(elsewhere.cookie)).status).toBe(401);
    expect((await reach(third.cookie)).status).toBe(401);
    expect((await reach(fresh)).status).toBe(200);
    expect(await sessionCount(here.user)).toBe(1);
    expect((await reach(bystander.cookie)).status).toBe(200);
  });

  it("writes an audit entry without either password", async () => {
    const { user, cookie } = await signedIn();

    await change(cookie);

    const audit = await database.query<Record<string, unknown>>(
      "select * from audit_log where entity_id = $1 and action = 'auth.password_change'",
      [user.id],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]?.["actor_id"]).toBe(user.id);
    expect(JSON.stringify(audit.rows)).not.toContain(OLD);
    expect(JSON.stringify(audit.rows)).not.toContain(NEW);
  });

  it("keeps both passwords out of the log and the answer", async () => {
    const { cookie } = await signedIn();
    const secretOld = "old secret is wrong here";
    const secretNew = "a brand new secret phrase";

    const response = await change(cookie, { currentPassword: secretOld, newPassword: secretNew });

    expect(JSON.stringify(response.body)).not.toContain(secretOld);
    expect(JSON.stringify(response.body)).not.toContain(secretNew);
    expect(server.logText()).not.toContain(secretOld);
    expect(server.logText()).not.toContain(secretNew);
  });

  it("counts as a password re-entry for the next ten minutes", async () => {
    const { user, cookie } = await signedIn();

    await change(cookie);

    const session = await database.query<{ stepped_up_at: Date | null }>(
      "select stepped_up_at from sessions where user_id = $1",
      [user.id],
    );
    expect(session.rows[0]?.stepped_up_at?.getTime()).toBe(clock.now().getTime());
  });

  it("is refused without a session", async () => {
    const response = await server
      .http()
      .post(CHANGE)
      .send({ currentPassword: OLD, newPassword: NEW });

    expect(response.status).toBe(401);
  });
});

describe("a wrong current password", () => {
  it("is refused on its field, and nothing changes", async () => {
    const { user, cookie } = await signedIn();

    const response = await change(cookie, { currentPassword: "not the one", newPassword: NEW });
    const body = response.body as { code: string; errors: { path: string }[] };

    expect(response.status).toBe(422);
    expect(body.errors.map((error) => error.path)).toEqual(["currentPassword"]);
    expect((await userRow(user))["password_hash"]).toBe(`fake$${OLD}`);
    expect(cookieOf(response)).toBe("");
    expect((await reach(cookie)).status).toBe(200);
  });

  it("is counted like a re-entry: the fifth ends the session (FR-AUTH-025)", async () => {
    const { user, cookie } = await signedIn();
    for (let count = 0; count < 4; count += 1) {
      await change(cookie, { currentPassword: "wrong", newPassword: NEW });
    }

    const fifth = await change(cookie, { currentPassword: "wrong", newPassword: NEW });

    expect(fifth.status).toBe(401);
    expect(await sessionCount(user)).toBe(0);
    expect(await canSignInWith(user, OLD)).toBe(true);
  });
});

describe("the new password must be allowed (FR-AUTH-020, TC-AUTH-24)", () => {
  const refused = async (
    newPassword: string,
    overrides: NewUser = {},
  ): Promise<{ status: number; code: string; paths: string[] }> => {
    const { user, cookie } = await signedIn(overrides);
    const response = await change(cookie, { currentPassword: OLD, newPassword });
    const body = response.body as { code: string; errors?: { path: string }[] };

    expect((await userRow(user))["password_hash"], "nothing changed").toBe(`fake$${OLD}`);
    expect(cookieOf(response), "no new token").toBe("");
    expect((await reach(cookie)).status, "still signed in").toBe(200);
    return {
      status: response.status,
      code: body.code,
      paths: (body.errors ?? []).map((error) => error.path),
    };
  };

  it.each([
    ["nine characters", "123456789"],
    ["129 characters", "x".repeat(129)],
    ["ten spaces", " ".repeat(10)],
  ])("refuses %s as VALIDATION_FAILED on newPassword", async (_name, password) => {
    expect(await refused(password)).toEqual({
      status: 422,
      code: "VALIDATION_FAILED",
      paths: ["newPassword"],
    });
  });

  it("accepts exactly ten and exactly 128 characters", async () => {
    const short = await signedIn();
    const long = await signedIn();

    expect(
      (await change(short.cookie, { currentPassword: OLD, newPassword: "k7!mQ2x#Pr" })).status,
    ).toBe(200);
    expect(
      (await change(long.cookie, { currentPassword: OLD, newPassword: "কখ".repeat(64) })).status,
    ).toBe(200);
  });

  it("refuses the login name, in any letter case", async () => {
    const login = `longlogin.${String(Date.now())}`;

    expect(await refused(login.toUpperCase(), { login })).toEqual({
      status: 422,
      code: "PASSWORD_TOO_COMMON",
      paths: ["newPassword"],
    });
  });

  it("refuses the display name", async () => {
    expect((await refused("Rahim Uddin Ahmed", { name: "Rahim Uddin Ahmed" })).code).toBe(
      "PASSWORD_TOO_COMMON",
    );
  });

  it("refuses the shop's name", async () => {
    const shop = await database.query<{ name: string }>("select name from business_settings");
    const name = shop.rows[0]?.name ?? "";

    expect(name.length).toBeGreaterThanOrEqual(10);
    expect((await refused(name)).code).toBe("PASSWORD_TOO_COMMON");
  });

  it("refuses a commonly used password", async () => {
    expect((await refused("1234567890")).code).toBe("PASSWORD_TOO_COMMON");
  });

  it("refuses the current password as the new one", async () => {
    expect(await refused(OLD)).toEqual({
      status: 422,
      code: "VALIDATION_FAILED",
      paths: ["newPassword"],
    });
  });

  it.each([
    ["no new password", { currentPassword: OLD }],
    ["no current password", { newPassword: NEW }],
    ["a number", { currentPassword: OLD, newPassword: 1234567890 }],
    ["an extra field", { currentPassword: OLD, newPassword: NEW, role: "owner" }],
  ])("answers 422 for a body with %s", async (_name, body) => {
    const { cookie } = await signedIn();

    expect((await change(cookie, body)).status).toBe(422);
  });
});

describe("a password set by someone else (FR-AUTH-011)", () => {
  it("must be changed before anything else, and then everything opens", async () => {
    const { user, cookie } = await signedIn({
      mustChangePassword: true,
      row: { temp_password_expires_at: new Date(Date.now() + 3_600_000) },
    });
    expect(await reach(cookie)).toEqual({ status: 403, code: "PASSWORD_CHANGE_REQUIRED" });

    const response = await change(cookie);

    expect(response.status).toBe(200);
    expect(
      (response.body as { user: { mustChangePassword: boolean } }).user.mustChangePassword,
    ).toBe(false);
    expect(await reach(cookieOf(response))).toEqual({ status: 200, code: undefined });
    const row = await userRow(user);
    expect(row).toMatchObject({ must_change_password: false, temp_password_expires_at: null });
    // When the password was last changed is recorded.
    expect(row["password_changed_at"]).toBeInstanceOf(Date);
  });

  it("can be changed by an Owner who has no authenticator yet, who is then asked to enrol", async () => {
    const { cookie } = await signedIn({ role: "owner", mustChangePassword: true });
    expect(await reach(cookie)).toEqual({ status: 403, code: "PASSWORD_CHANGE_REQUIRED" });

    const response = await change(cookie);

    expect(response.status).toBe(200);
    expect(await reach(cookieOf(response))).toEqual({
      status: 403,
      code: "SECOND_FACTOR_REQUIRED",
    });
  });
});

describe("two changes at the same moment", () => {
  it("one wins: exactly one of the two new passwords signs in afterwards", async () => {
    const { user, cookie } = await signedIn();
    const other = "seven red kites in rain";

    const responses = await Promise.all([
      change(cookie, { currentPassword: OLD, newPassword: NEW }),
      change(cookie, { currentPassword: OLD, newPassword: other }),
    ]);

    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
    const works = [await canSignInWith(user, NEW), await canSignInWith(user, other)];
    expect(works.filter(Boolean)).toHaveLength(1);
    expect(await canSignInWith(user, OLD)).toBe(false);
  });
});
