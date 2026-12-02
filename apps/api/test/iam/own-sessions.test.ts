import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { startApp } from "../support/app.js";
import { app as database } from "../support/database.js";
import { cookieOf, createUser, fakeHasher, movableClock, newAddress } from "../support/iam.js";
import type { TestUser } from "../support/iam.js";

// API-AUTH-12 and 13 (document 09 §2.4 "Own sessions", SEC-22; FR-AUTH-018): a user sees where
// they are signed in and can sign out everywhere else.

const PASSWORD = "the green rickshaw waits";
const SESSIONS = "/api/v1/auth/sessions";
const HOUR = 3_600_000;
const clock = movableClock(new Date().toISOString());
const server = await startApp({
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, fakeHasher()],
  ],
});

type Signed = { readonly user: TestUser; readonly cookie: string; readonly ip: string };
type Listed = {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  ip: string | null;
  userAgent: string | null;
  isCurrent: boolean;
};

const signedIn = async (existing?: TestUser, browser = "Test Browser 1.0"): Promise<Signed> => {
  const user = existing ?? (await createUser({ passwordHash: `fake$${PASSWORD}` }));
  const ip = newAddress();
  const response = await server
    .http()
    .post("/api/v1/auth/login")
    .set("X-Forwarded-For", ip)
    .set("User-Agent", browser)
    .send({ login: user.login, password: PASSWORD });
  return { user, cookie: cookieOf(response), ip };
};

const list = async (cookie: string): Promise<Listed[]> => {
  const response = await server.http().get(SESSIONS).set("Cookie", cookie);
  expect(response.status).toBe(200);
  return (response.body as { items: Listed[] }).items;
};

const reenter = (cookie: string) =>
  server.http().post("/api/v1/auth/step-up").set("Cookie", cookie).send({ password: PASSWORD });

const endOthers = (cookie: string) => server.http().delete(SESSIONS).set("Cookie", cookie).send({});

const me = async (cookie: string): Promise<number> =>
  (await server.http().get("/api/v1/auth/me").set("Cookie", cookie)).status;

describe("GET /auth/sessions (API-AUTH-12)", () => {
  it("lists the user's sessions: when started, last used, address, browser, and which is this one", async () => {
    const phone = await signedIn(undefined, "Phone Browser");
    clock.advance(5 * 60_000);
    const desk = await signedIn(phone.user, "Desk Browser");

    const items = await list(desk.cookie);

    expect(items).toHaveLength(2);
    expect(items.map((item) => item.userAgent)).toEqual(["Desk Browser", "Phone Browser"]);
    expect(items.map((item) => item.isCurrent)).toEqual([true, false]);
    expect(items.map((item) => item.ip)).toEqual([desk.ip, phone.ip]);
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual([
        "createdAt",
        "id",
        "ip",
        "isCurrent",
        "lastSeenAt",
        "userAgent",
      ]);
      expect(new Date(item.createdAt).toISOString()).toBe(item.createdAt);
      expect(new Date(item.lastSeenAt).toISOString()).toBe(item.lastSeenAt);
    }
  });

  it("marks the session of the request, whichever asks", async () => {
    const first = await signedIn(undefined, "First");
    const second = await signedIn(first.user, "Second");

    const seenByFirst = await list(first.cookie);
    const seenBySecond = await list(second.cookie);

    expect(seenByFirst.find((item) => item.isCurrent)?.userAgent).toBe("First");
    expect(seenBySecond.find((item) => item.isCurrent)?.userAgent).toBe("Second");
  });

  it("never shows another user's sessions", async () => {
    const mine = await signedIn();
    const theirs = await signedIn();

    const items = await list(mine.cookie);

    expect(items).toHaveLength(1);
    expect(items.map((item) => item.ip)).not.toContain(theirs.ip);
  });

  it("holds no token and no hash of one", async () => {
    const { cookie } = await signedIn();
    const token = cookie.split("=")[1] ?? "";

    const response = await server.http().get(SESSIONS).set("Cookie", cookie);
    const text = JSON.stringify(response.body);

    expect(text).not.toContain(token);
    expect(text.toLowerCase()).not.toContain("hash");
    expect(text.toLowerCase()).not.toContain("token");
  });

  it("leaves out sessions that have ended by time", async () => {
    const old = await signedIn(undefined, "Old");
    clock.advance(3 * HOUR);
    const current = await signedIn(old.user, "Current");

    const items = await list(current.cookie);

    // Staff are signed out after two idle hours: the old session is no longer one.
    expect(items.map((item) => item.userAgent)).toEqual(["Current"]);
    expect(await me(old.cookie)).toBe(401);
  });

  it("is refused without a session", async () => {
    expect((await server.http().get(SESSIONS)).status).toBe(401);
  });
});

describe("DELETE /auth/sessions (API-AUTH-13)", () => {
  it("asks for the password again first", async () => {
    const here = await signedIn();
    const elsewhere = await signedIn(here.user);

    const response = await endOthers(here.cookie);

    expect(response.status).toBe(403);
    expect((response.body as { code: string }).code).toBe("STEP_UP_REQUIRED");
    expect(await me(elsewhere.cookie)).toBe(200);
  });

  it("ends every other session of the user and keeps this one", async () => {
    const here = await signedIn();
    const second = await signedIn(here.user);
    const third = await signedIn(here.user);
    await reenter(here.cookie);

    const response = await endOthers(here.cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ended: 2 });
    expect(await me(here.cookie)).toBe(200);
    expect(await me(second.cookie)).toBe(401);
    expect(await me(third.cookie)).toBe(401);
    expect(await list(here.cookie)).toHaveLength(1);
  });

  it("ends nobody else's session", async () => {
    const here = await signedIn();
    const bystander = await signedIn();
    await reenter(here.cookie);

    await endOthers(here.cookie);

    expect(await me(bystander.cookie)).toBe(200);
  });

  it("ends nothing when there is no other session, and says so", async () => {
    const here = await signedIn();
    await reenter(here.cookie);

    const response = await endOthers(here.cookie);

    expect(response.body).toEqual({ ended: 0 });
    expect(await me(here.cookie)).toBe(200);
  });

  it("writes an audit entry with the number ended", async () => {
    const here = await signedIn();
    await signedIn(here.user);
    await reenter(here.cookie);

    await endOthers(here.cookie);

    const audit = await database.query<{ after: unknown; actor_id: string }>(
      "select after, actor_id from audit_log where entity_id = $1 and action = 'auth.sessions_ended'",
      [here.user.id],
    );
    expect(audit.rows).toEqual([{ after: { ended: 1 }, actor_id: here.user.id }]);
  });

  it("needs the application's own origin and a session", async () => {
    const here = await signedIn();
    await reenter(here.cookie);

    expect((await server.rawHttp().delete(SESSIONS).set("Cookie", here.cookie)).status).toBe(403);
    expect((await server.http().delete(SESSIONS)).status).toBe(401);
  });
});
