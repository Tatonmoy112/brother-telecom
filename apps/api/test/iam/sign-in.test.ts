import { describe, expect, it } from "vitest";

import { createPasswordHasher } from "../../src/modules/iam/services/password-hasher.js";
import { startApp } from "../support/app.js";
import { app as database } from "../support/database.js";
import {
  cookieOf,
  createUser,
  newAddress,
  SESSION_COOKIE,
  setCookieLine,
  signIn,
} from "../support/iam.js";
import type { TestUser } from "../support/iam.js";

// API-AUTH-01, 02, 03 (document 08 §6.1, document 09 §2.4): sign-in, sign-out and the current
// user, with the real password hashing.

const hasher = createPasswordHasher();
const PASSWORD = "the green rickshaw waits";
const passwordHash = await hasher.hash(PASSWORD);
const server = await startApp();

const staff = (overrides: Parameters<typeof createUser>[0] | object = {}): Promise<TestUser> =>
  createUser({ passwordHash, ...overrides });

const sessionsOf = async (user: TestUser): Promise<Record<string, unknown>[]> => {
  const result = await database.query<Record<string, unknown>>(
    "select *, host(ip) as address from sessions where user_id = $1 order by created_at",
    [user.id],
  );
  return result.rows;
};

const eventsOf = async (
  ip: string,
): Promise<{ kind: string; user_id: string | null; detail: unknown }[]> => {
  const result = await database.query<{ kind: string; user_id: string | null; detail: unknown }>(
    "select kind, user_id, detail from security_events where ip = $1::inet order by occurred_at",
    [ip],
  );
  return result.rows;
};

describe("POST /auth/login (TC-AUTH-01)", () => {
  it("signs a staff member in: the user in the body, a session in the database", async () => {
    const user = await staff({
      name: "Rahim Uddin",
      permissions: ["sales.create", "purchase.create"],
    });
    const ip = newAddress();

    const response = await signIn(server, { login: user.login, password: PASSWORD, ip });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: {
        id: user.id,
        name: "Rahim Uddin",
        login: user.login,
        role: "staff",
        permissions: ["purchase.create", "sales.create"],
        mustChangePassword: false,
      },
    });
    const sessions = await sessionsOf(user);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ address: ip, step_up_failures: 0, stepped_up_at: null });
  });

  it("sets the session cookie with its fixed name and attributes (TC-AUTH-14)", async () => {
    const user = await staff();

    const line = setCookieLine(await signIn(server, { login: user.login, password: PASSWORD }));
    const attributes = line.split(";").map((part) => part.trim().toLowerCase());

    expect(line.startsWith(`${SESSION_COOKIE}=`)).toBe(true);
    expect(attributes).toContain("httponly");
    expect(attributes).toContain("secure");
    expect(attributes).toContain("samesite=strict");
    expect(attributes).toContain("path=/");
    expect(attributes.some((attribute) => attribute.startsWith("domain"))).toBe(false);
  });

  it("stores only a hash of the token: the token is in no table, no body and no log", async () => {
    const user = await staff();

    const response = await signIn(server, { login: user.login, password: PASSWORD });
    const token = cookieOf(response).split("=")[1] ?? "";
    const [session] = await sessionsOf(user);

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(response.body)).not.toContain(token);
    expect(server.logText()).not.toContain(token);
    expect(Buffer.isBuffer(session?.["token_hash"])).toBe(true);
    expect((session?.["token_hash"] as Buffer).toString("base64url")).not.toBe(token);
    expect(JSON.stringify(session)).not.toContain(token);
  });

  it("gives staff seven days and records the browser", async () => {
    const user = await staff();

    await server
      .http()
      .post("/api/v1/auth/login")
      .set("X-Forwarded-For", newAddress())
      .set("User-Agent", "Test Browser 1.0")
      .send({ login: user.login, password: PASSWORD });

    const [session] = await sessionsOf(user);
    const lifetime =
      (session?.["expires_at"] as Date).getTime() - (session?.["created_at"] as Date).getTime();
    expect(Math.abs(lifetime - 7 * 24 * 3_600_000)).toBeLessThan(60_000);
    expect(session?.["user_agent"]).toBe("Test Browser 1.0");
  });

  it("accepts the login name in another letter case and with spaces around it", async () => {
    const user = await staff();

    const response = await signIn(server, {
      login: `  ${user.login.toUpperCase()} `,
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
  });

  it("gives a second sign-in a second session with another token", async () => {
    const user = await staff();

    const first = cookieOf(await signIn(server, { login: user.login, password: PASSWORD }));
    const second = cookieOf(await signIn(server, { login: user.login, password: PASSWORD }));

    expect(first).not.toBe(second);
    expect(await sessionsOf(user)).toHaveLength(2);
  });

  it("records the successful attempt, the time of sign-in and an audit entry", async () => {
    const user = await staff();
    const ip = newAddress();

    await signIn(server, { login: user.login, password: PASSWORD, ip });

    const attempts = await database.query(
      "select succeeded, source from login_attempts where user_id = $1",
      [user.id],
    );
    const audit = await database.query(
      "select action, actor_id, host(ip) as ip, before, after from audit_log where entity_id = $1",
      [user.id],
    );
    const row = await database.query<{ last_login_at: Date | null }>(
      "select last_login_at from users where id = $1",
      [user.id],
    );
    expect(attempts.rows).toEqual([{ succeeded: true, source: "sign_in" }]);
    expect(audit.rows).toEqual([
      { action: "auth.login", actor_id: user.id, ip, before: null, after: null },
    ]);
    expect(row.rows[0]?.last_login_at).toBeInstanceOf(Date);
  });

  it("makes the stored hash again when it was made with older parameters", async () => {
    const { hash: weaker } = await import("@node-rs/argon2");
    const old = await weaker(PASSWORD, { memoryCost: 8192, timeCost: 2, parallelism: 1 });
    const user = await createUser({ passwordHash: old });

    const response = await signIn(server, { login: user.login, password: PASSWORD });

    const stored = await database.query<{ password_hash: string }>(
      "select password_hash from users where id = $1",
      [user.id],
    );
    expect(response.status).toBe(200);
    expect(stored.rows[0]?.password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await hasher.verify(stored.rows[0]?.password_hash ?? "", PASSWORD)).toBe(true);
  });
});

describe("one answer for every refusal (TC-AUTH-13, FR-AUTH-002)", () => {
  const refused = async (
    credentials: { login: string; password: string },
    ip = newAddress(),
  ): Promise<{ status: number; body: string; cookie: string; reasons: unknown[]; ip: string }> => {
    const response = await signIn(server, { ...credentials, ip });
    // The request ID is the one part of an error body that is different every time.
    const body = JSON.stringify({ ...(response.body as object), requestId: "" });
    const events = await eventsOf(ip);
    return {
      status: response.status,
      body,
      cookie: cookieOf(response),
      reasons: events.map((event) => (event.detail as { reason?: string } | null)?.reason),
      ip,
    };
  };

  it("answers the same for six different reasons, and records which it was", async () => {
    const active = await staff();
    const inactive = await staff({ isActive: false });
    const paused = await staff({ row: { paused_until: new Date(Date.now() + 600_000) } });
    const expired = await staff({
      mustChangePassword: true,
      row: { temp_password_expires_at: new Date(Date.now() - 1000) },
    });

    const outcomes = {
      unknown_login: await refused({ login: "nobody.at.all", password: PASSWORD }),
      wrong_password: await refused({ login: active.login, password: "not the password" }),
      inactive: await refused({ login: inactive.login, password: PASSWORD }),
      paused: await refused({ login: paused.login, password: PASSWORD }),
      temp_password_expired: await refused({ login: expired.login, password: PASSWORD }),
      password_too_long: await refused({ login: active.login, password: "x".repeat(129) }),
    };

    const bodies = new Set(Object.values(outcomes).map((outcome) => outcome.body));
    expect(bodies.size).toBe(1);
    expect([...bodies][0]).toContain('"code":"AUTH_INVALID"');
    for (const [reason, outcome] of Object.entries(outcomes)) {
      expect(outcome.status, reason).toBe(401);
      expect(outcome.cookie, reason).toBe("");
      expect(outcome.reasons, reason).toEqual([
        reason === "password_too_long" ? "wrong_password" : reason,
      ]);
    }
  });

  it("creates no session for any of them", async () => {
    const inactive = await staff({ isActive: false });

    await signIn(server, { login: inactive.login, password: PASSWORD });
    await signIn(server, { login: inactive.login, password: "wrong" });

    expect(await sessionsOf(inactive)).toHaveLength(0);
  });

  it("names the user in the security event only when the login matched one, and never stores what was typed", async () => {
    const user = await staff();
    const typed = `typed-${String(Date.now())}-secret-login`;

    const unknown = await refused({ login: typed, password: PASSWORD });
    const known = await refused({ login: user.login, password: "wrong" });

    expect((await eventsOf(unknown.ip))[0]).toMatchObject({ kind: "login_failed", user_id: null });
    expect((await eventsOf(known.ip))[0]).toMatchObject({ kind: "login_failed", user_id: user.id });
    const everywhere = await database.query<{ found: number }>(
      `select (select count(*) from security_events where detail::text like $1)
            + (select count(*) from audit_log where coalesce(before::text, '') || coalesce(after::text, '') || reference like $1) as found`,
      [`%${typed}%`],
    );
    expect(Number(everywhere.rows[0]?.found)).toBe(0);
    expect(server.logText()).not.toContain(typed);
  });

  it("never writes a password to the log, right or wrong", async () => {
    const user = await staff();

    await signIn(server, { login: user.login, password: PASSWORD });
    await signIn(server, { login: user.login, password: "a-wrong-password-9x" });

    expect(server.logText()).not.toContain(PASSWORD);
    expect(server.logText()).not.toContain("a-wrong-password-9x");
  });

  it("answers a very long password without failing or hanging", async () => {
    const user = await staff();

    const started = performance.now();
    const response = await signIn(server, { login: user.login, password: "x".repeat(100_000) });

    expect(response.status).toBe(401);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it("takes about as long for an unknown login as for a wrong password", async () => {
    const user = await staff();
    const time = async (login: string): Promise<number> => {
      const started = performance.now();
      await signIn(server, { login, password: "wrong password here" });
      return performance.now() - started;
    };
    await time(user.login);

    const known = Math.min(await time(user.login), await time(user.login));
    const unknown = Math.min(await time("no.such.login.a"), await time("no.such.login.b"));

    // A generous band: the point is that neither path skips the hashing.
    expect(unknown).toBeGreaterThan(known * 0.3);
    expect(unknown).toBeLessThan(known * 3 + 50);
  });

  it.each([
    ["no body", undefined],
    ["no password", { login: "someone" }],
    ["an extra field", { login: "someone", password: "x", role: "owner" }],
    ["a password that is a number", { login: "someone", password: 12345678 }],
    ["an empty login", { login: "", password: "x" }],
  ])("answers 422 for a request with %s, before anything is looked up", async (_name, body) => {
    const response = await server
      .http()
      .post("/api/v1/auth/login")
      .set("X-Forwarded-For", newAddress())
      .send(body);

    expect(response.status).toBe(422);
    expect(response.body).toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it.each([
    "' or 1=1 --",
    "admin'; drop table users; --",
    "<script>alert(1)</script>",
    "রহিম",
    "a".repeat(200),
  ])("treats the login %j as any unknown login", async (login) => {
    const response = await signIn(server, { login, password: PASSWORD });

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: "AUTH_INVALID" });
  });
});

describe("GET /auth/me and POST /auth/logout", () => {
  const signedIn = async (overrides: object = {}): Promise<{ user: TestUser; cookie: string }> => {
    const user = await staff(overrides);
    const cookie = cookieOf(await signIn(server, { login: user.login, password: PASSWORD }));
    return { user, cookie };
  };

  it("returns the signed-in user with their permissions", async () => {
    const { user, cookie } = await signedIn({ permissions: ["sales.create", "purchase.create"] });

    const response = await server.http().get("/api/v1/auth/me").set("Cookie", cookie);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: user.id,
      role: "staff",
      permissions: ["purchase.create", "sales.create"],
      mustChangePassword: false,
    });
  });

  it("returns nothing internal: no hash, no token, no dates", async () => {
    const { cookie } = await signedIn();

    const response = await server.http().get("/api/v1/auth/me").set("Cookie", cookie);

    expect(Object.keys(response.body as object).sort()).toEqual([
      "id",
      "login",
      "mustChangePassword",
      "name",
      "permissions",
      "role",
    ]);
    expect(JSON.stringify(response.body)).not.toContain("argon2");
  });

  it("answers 401 without a session", async () => {
    const response = await server.http().get("/api/v1/auth/me");

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: "AUTH_REQUIRED" });
  });

  it("signs out: the session row is gone, the cookie is cleared, the old token no longer works", async () => {
    const { user, cookie } = await signedIn();

    const response = await server.http().post("/api/v1/auth/logout").set("Cookie", cookie);
    const after = await server.http().get("/api/v1/auth/me").set("Cookie", cookie);

    expect(response.status).toBe(204);
    expect(setCookieLine(response)).toMatch(new RegExp(`^${SESSION_COOKIE}=;`));
    expect(await sessionsOf(user)).toHaveLength(0);
    expect(after.status).toBe(401);
    const audit = await database.query(
      "select action from audit_log where entity_id = $1 order by occurred_at",
      [user.id],
    );
    expect(audit.rows.map((row: { action: string }) => row.action)).toEqual([
      "auth.login",
      "auth.logout",
    ]);
  });

  it("ends only the session it was sent with", async () => {
    const { user, cookie } = await signedIn();
    const other = cookieOf(await signIn(server, { login: user.login, password: PASSWORD }));

    await server.http().post("/api/v1/auth/logout").set("Cookie", cookie);

    expect((await server.http().get("/api/v1/auth/me").set("Cookie", other)).status).toBe(200);
    expect(await sessionsOf(user)).toHaveLength(1);
  });

  it("answers 401 to a second sign-out with the same cookie", async () => {
    const { cookie } = await signedIn();
    await server.http().post("/api/v1/auth/logout").set("Cookie", cookie);

    expect((await server.http().post("/api/v1/auth/logout").set("Cookie", cookie)).status).toBe(
      401,
    );
  });
});
