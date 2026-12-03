import { Controller, Get, Post } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { CurrentUser } from "../../src/modules/iam/guards/current-user.decorator.js";
import type { RequestUser } from "../../src/modules/iam/guards/current-user.decorator.js";
import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import {
  AllowedBeforePasswordChange,
  AllowedBeforeSecondFactor,
  Public,
  SignedIn,
} from "../../src/platform/access/route-access.decorators.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { findRequestActor } from "../../src/platform/context/request-context.js";
import { startApp } from "../support/app.js";
import { app as database, newId } from "../support/database.js";
import {
  cookieOf,
  createUser,
  fakeHasher,
  movableClock,
  SESSION_COOKIE,
  signIn,
} from "../support/iam.js";
import type { TestUser } from "../support/iam.js";

// Document 08 §6.2 (TC-AUTH-03, 04, 06, 14, 16): the guard every request passes.

@Controller("guarded")
class GuardedController {
  @Get("whoami")
  @SignedIn()
  whoami(@CurrentUser() user: RequestUser): {
    id: string;
    role: string;
    actor: string | undefined;
  } {
    return { id: user.id, role: user.role, actor: findRequestActor() };
  }

  @Post("action")
  @SignedIn()
  action(): { done: true } {
    return { done: true };
  }

  @Get("open")
  @Public()
  open(): { open: true } {
    return { open: true };
  }

  @Get("enrolment")
  @SignedIn()
  @AllowedBeforeSecondFactor()
  enrolment(): { step: string } {
    return { step: "enrolment" };
  }

  @Post("password")
  @SignedIn()
  @AllowedBeforePasswordChange()
  @AllowedBeforeSecondFactor()
  password(): { step: string } {
    return { step: "password" };
  }
}

const PASSWORD = "the green rickshaw waits";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const clock = movableClock(new Date().toISOString());
const server = await startApp({
  controllers: [GuardedController],
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, fakeHasher()],
  ],
});

const account = (overrides: object = {}): Promise<TestUser> =>
  createUser({ passwordHash: `fake$${PASSWORD}`, ...overrides });

const signedIn = async (overrides: object = {}): Promise<{ user: TestUser; cookie: string }> => {
  const user = await account(overrides);
  const cookie = cookieOf(await signIn(server, { login: user.login, password: PASSWORD }));
  expect(cookie).not.toBe("");
  return { user, cookie };
};

/** An Owner who has confirmed an authenticator, so the guard lets them use every route. */
const enrolledOwner = async (): Promise<{ user: TestUser; cookie: string }> => {
  const owner = await signedIn({ role: "owner" });
  await database.query(
    "insert into user_totp (user_id, secret_encrypted, confirmed_at) values ($1, '\\x00', now())",
    [owner.user.id],
  );
  return owner;
};

const whoami = (cookie: string) =>
  server.http().get("/api/v1/guarded/whoami").set("Cookie", cookie);

describe("the session guard", () => {
  it("lets a signed-in user through and tells the route who they are", async () => {
    const { user, cookie } = await signedIn();

    const response = await whoami(cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: user.id, role: "staff", actor: user.id });
  });

  it("puts the user on the request's log line", async () => {
    const { user, cookie } = await signedIn();

    await whoami(cookie).set("X-Request-Id", "guard-log-0001");

    const line = server.logs().find((entry) => entry["requestId"] === "guard-log-0001");
    expect(line).toMatchObject({ userId: user.id, status: 200 });
  });

  it.each([
    ["no cookie", ""],
    ["an empty cookie", `${SESSION_COOKIE}=`],
    ["a made-up token", `${SESSION_COOKIE}=${"A".repeat(43)}`],
    ["a token that is not a token", `${SESSION_COOKIE}=../../etc/passwd`],
    ["a very long value", `${SESSION_COOKIE}=${"x".repeat(4000)}`],
    ["the right value under another name", "bt_session=whatever"],
  ])("answers 401 AUTH_REQUIRED for %s", async (_name, cookie) => {
    const request = server.http().get("/api/v1/guarded/whoami");
    const response = await (cookie === "" ? request : request.set("Cookie", cookie));

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: "AUTH_REQUIRED" });
  });

  it("does not accept a session made under another pepper (TC-AUTH-14)", async () => {
    const { cookie } = await signedIn();
    const rotated = await startApp({
      controllers: [GuardedController],
      env: { SESSION_TOKEN_PEPPER: "ef".repeat(32) },
      overrides: [[CLOCK, clock]],
    });

    const response = await rotated.http().get("/api/v1/guarded/whoami").set("Cookie", cookie);

    expect(response.status).toBe(401);
    expect((await whoami(cookie)).status).toBe(200);
  });

  it("never writes the cookie's value to the log", async () => {
    const { cookie } = await signedIn();

    await whoami(cookie);
    await whoami(`${SESSION_COOKIE}=bogus-token-value-123456`);

    expect(server.logText()).not.toContain(cookie.split("=")[1]);
    expect(server.logText()).not.toContain("bogus-token-value-123456");
  });

  it("serves two hundred requests at once on one session", async () => {
    const { user, cookie } = await signedIn();

    const responses = await Promise.all(Array.from({ length: 200 }, () => whoami(cookie)));

    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect(new Set(responses.map((response) => (response.body as { id: string }).id))).toEqual(
      new Set([user.id]),
    );
  });
});

describe("timeouts by role (TC-AUTH-16, FR-AUTH-017)", () => {
  it("keeps staff signed in while they are active, and ends the session after two idle hours", async () => {
    const { cookie } = await signedIn();

    clock.advance(2 * HOUR - 1000);
    expect((await whoami(cookie)).status).toBe(200);
    clock.advance(2 * HOUR - 1000);
    expect((await whoami(cookie)).status).toBe(200);
    clock.advance(2 * HOUR);
    expect((await whoami(cookie)).status).toBe(401);
  });

  it("ends an Owner's session after thirty idle minutes", async () => {
    const { cookie } = await enrolledOwner();

    clock.advance(30 * MINUTE - 1000);
    expect((await whoami(cookie)).status).toBe(200);
    clock.advance(30 * MINUTE);
    expect((await whoami(cookie)).status).toBe(401);
  });

  it("ends an Owner's session after twelve hours however active", async () => {
    const { cookie } = await enrolledOwner();

    for (let elapsed = 0; elapsed < 12 * HOUR - 20 * MINUTE; elapsed += 20 * MINUTE) {
      clock.advance(20 * MINUTE);
      expect((await whoami(cookie)).status).toBe(200);
    }
    clock.advance(20 * MINUTE);
    expect((await whoami(cookie)).status).toBe(401);
  });

  it("ends a staff session after seven days however active", async () => {
    const { cookie } = await signedIn();

    for (let elapsed = 0; elapsed < 7 * 24 * HOUR - HOUR; elapsed += HOUR) {
      clock.advance(HOUR);
      expect((await whoami(cookie)).status).toBe(200);
    }
    clock.advance(HOUR);
    expect((await whoami(cookie)).status).toBe(401);
  });

  it("writes the time of last use at most once a minute", async () => {
    const { user, cookie } = await signedIn();
    const lastSeen = async (): Promise<number> => {
      const result = await database.query<{ last_seen_at: Date }>(
        "select last_seen_at from sessions where user_id = $1",
        [user.id],
      );
      return result.rows[0]?.last_seen_at.getTime() ?? 0;
    };
    const atSignIn = await lastSeen();

    clock.advance(30_000);
    await whoami(cookie);
    expect(await lastSeen()).toBe(atSignIn);

    clock.advance(31_000);
    await whoami(cookie);
    expect(await lastSeen()).toBe(atSignIn + 61_000);
  });

  it("judges idle time by the role the user has now", async () => {
    const { user, cookie } = await signedIn();
    clock.advance(40 * MINUTE);
    expect((await whoami(cookie)).status).toBe(200);
    clock.advance(40 * MINUTE);

    await database.query("delete from user_permissions where user_id = $1", [user.id]);
    await database.query("update users set role = 'owner' where id = $1", [user.id]);

    expect((await whoami(cookie)).status).toBe(401);
  });
});

describe("what ends a session at once (TC-AUTH-03)", () => {
  it("refuses the next request of a user who was deactivated", async () => {
    const { user, cookie } = await signedIn();
    expect((await whoami(cookie)).status).toBe(200);

    await database.query("update users set is_active = false where id = $1", [user.id]);

    expect((await whoami(cookie)).status).toBe(401);
  });

  it("refuses the next request after the session row is deleted", async () => {
    const { user, cookie } = await signedIn();

    await database.query("delete from sessions where user_id = $1", [user.id]);

    expect((await whoami(cookie)).status).toBe(401);
  });

  it("picks up a changed permission on the very next request", async () => {
    const { user, cookie } = await signedIn();
    const permissions = async (): Promise<string[]> =>
      (
        (await server.http().get("/api/v1/auth/me").set("Cookie", cookie)).body as {
          permissions: string[];
        }
      ).permissions;
    expect(await permissions()).toEqual(["sales.create"]);

    await database.query(
      "insert into user_permissions (user_id, permission) values ($1, 'purchase.create')",
      [user.id],
    );

    expect(await permissions()).toEqual(["purchase.create", "sales.create"]);
  });
});

describe("a password that must be changed first (FR-AUTH-011)", () => {
  it("allows only sign-out, the current user and the password change", async () => {
    const { cookie } = await signedIn({ mustChangePassword: true });

    const me = await server.http().get("/api/v1/auth/me").set("Cookie", cookie);
    const password = await server.http().post("/api/v1/guarded/password").set("Cookie", cookie);
    const other = await whoami(cookie);
    const action = await server.http().post("/api/v1/guarded/action").set("Cookie", cookie);
    const logout = await server.http().post("/api/v1/auth/logout").set("Cookie", cookie);

    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ mustChangePassword: true });
    expect(password.status).toBe(201);
    expect([other.status, other.body]).toMatchObject([403, { code: "PASSWORD_CHANGE_REQUIRED" }]);
    expect([action.status, action.body]).toMatchObject([403, { code: "PASSWORD_CHANGE_REQUIRED" }]);
    expect(logout.status).toBe(204);
  });
});

describe("an Owner without an authenticator (FR-AUTH-014)", () => {
  it("gets a session that reaches only enrolment, the password change, the current user and sign-out", async () => {
    const { cookie } = await signedIn({ role: "owner" });

    const enrolment = await server.http().get("/api/v1/guarded/enrolment").set("Cookie", cookie);
    const password = await server.http().post("/api/v1/guarded/password").set("Cookie", cookie);
    const me = await server.http().get("/api/v1/auth/me").set("Cookie", cookie);
    const other = await whoami(cookie);
    const logout = await server.http().post("/api/v1/auth/logout").set("Cookie", cookie);

    expect([enrolment.status, password.status, me.status]).toEqual([200, 201, 200]);
    expect([other.status, other.body]).toMatchObject([403, { code: "SECOND_FACTOR_REQUIRED" }]);
    expect(logout.status).toBe(204);
  });

  it("asks for the password change first when both apply", async () => {
    const { cookie } = await signedIn({ role: "owner", mustChangePassword: true });

    const enrolment = await server.http().get("/api/v1/guarded/enrolment").set("Cookie", cookie);

    expect(enrolment.body).toMatchObject({ code: "PASSWORD_CHANGE_REQUIRED" });
  });

  it("lets an Owner with a confirmed authenticator use every route", async () => {
    const { cookie } = await enrolledOwner();

    expect((await whoami(cookie)).status).toBe(200);
  });

  it("is not satisfied by an enrolment that was started but not confirmed", async () => {
    const { user, cookie } = await signedIn({ role: "owner" });
    await database.query("insert into user_totp (user_id, secret_encrypted) values ($1, '\\x00')", [
      user.id,
    ]);

    expect((await whoami(cookie)).body).toMatchObject({ code: "SECOND_FACTOR_REQUIRED" });
  });

  it("gives an Owner every permission, whatever is stored", async () => {
    const { cookie } = await enrolledOwner();

    const me = await server.http().get("/api/v1/auth/me").set("Cookie", cookie);

    expect((me.body as { permissions: string[] }).permissions).toHaveLength(9);
  });
});

describe("the Owner's sign-in with an authenticator", () => {
  it("asks for the code and creates no session: the second step is its own request", async () => {
    const owner = await account({ role: "owner" });
    await database.query(
      "insert into user_totp (user_id, secret_encrypted, confirmed_at) values ($1, '\\x00', now())",
      [owner.id],
    );

    const response = await signIn(server, {
      login: owner.login,
      password: PASSWORD,
      ip: "203.0.113.200",
    });

    expect(response.status).toBe(200);
    expect(Object.keys(response.body as object).sort()).toEqual(["codeRequired", "pendingToken"]);
    expect(cookieOf(response)).toBe("");
    const sessions = await database.query("select 1 from sessions where user_id = $1", [owner.id]);
    expect(sessions.rowCount).toBe(0);
    const pending = (response.body as { pendingToken: string }).pendingToken;
    const challenge = await database.query<{
      token_hash: Buffer;
      address: string;
      life: number;
      consumed_at: Date | null;
    }>(
      `select token_hash, host(ip) as address, consumed_at,
              extract(epoch from expires_at - created_at)::int as life
         from login_challenges where user_id = $1`,
      [owner.id],
    );
    expect(challenge.rows).toHaveLength(1);
    expect(challenge.rows[0]).toMatchObject({ address: "203.0.113.200", consumed_at: null });
    expect(JSON.stringify(challenge.rows[0])).not.toContain(pending);
    expect(server.logText()).not.toContain(pending);
  });

  it("does not let the pending token be used as a session", async () => {
    const owner = await account({ role: "owner" });
    await database.query(
      "insert into user_totp (user_id, secret_encrypted, confirmed_at) values ($1, '\\x00', now())",
      [owner.id],
    );
    const response = await signIn(server, { login: owner.login, password: PASSWORD });
    const pending = (response.body as { pendingToken: string }).pendingToken;

    expect((await whoami(`${SESSION_COOKIE}=${pending}`)).status).toBe(401);
  });
});

describe("deny by default (TC-AUTH-06)", () => {
  it("serves a route marked public without a session", async () => {
    expect((await server.http().get("/api/v1/guarded/open")).status).toBe(200);
    expect((await server.http().get("/api/health/live")).status).toBe(200);
  });

  it("refuses a route that is declared for signed-in users only", async () => {
    expect((await server.http().get("/api/v1/guarded/whoami")).status).toBe(401);
    expect((await server.http().post("/api/v1/guarded/action")).status).toBe(401);
  });

  it("refuses every route of the application without a session, except the public ones", async () => {
    type Layer = { route?: { path: string; methods: Record<string, boolean> } };
    const router = (
      server.app.getHttpAdapter().getInstance() as unknown as { router: { stack: Layer[] } }
    ).router;
    const routes = router.stack
      // A layer that answers every method is the framework's own catch-all, not a route of ours.
      .filter(
        (layer) =>
          layer.route !== undefined &&
          !layer.route.path.includes("*") &&
          Object.keys(layer.route.methods).length <= 2,
      )
      .flatMap((layer) =>
        Object.keys(layer.route?.methods ?? {}).map((method) => ({
          method,
          path: layer.route?.path ?? "",
        })),
      );
    const open = new Set([
      "get /api/health/live",
      "get /api/health/ready",
      "get /api/health/jobs",
      "post /api/v1/auth/login",
      "post /api/v1/auth/login/verify",
      "post /api/v1/csp-reports",
      "get /api/v1/guarded/open",
    ]);

    expect(routes.length).toBeGreaterThanOrEqual(10);
    for (const route of routes) {
      const key = `${route.method} ${route.path}`;
      const address = route.path.replaceAll(/:\w+/g, newId());
      const call = server.http()[route.method as "get" | "post"](address);
      const response = await (route.method === "get" ? call : call.send({}));
      if (open.has(key)) {
        expect(response.status, key).not.toBe(401);
      } else {
        expect(response.status, key).toBe(401);
      }
    }
  });
});
