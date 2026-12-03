import { Controller, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import { hash } from "@node-rs/argon2";
import type { Request, Response } from "express";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { createPasswordHasher } from "../../src/modules/iam/services/password-hasher.js";
import { Requires, SignedIn, StepUp } from "../../src/platform/access/route-access.decorators.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { NEW_ID } from "../../src/platform/db/db.module.js";
import type { IdGenerator } from "../../src/platform/db/id-generator.js";
import { brands } from "../../src/platform/db/schema/index.js";
import { readIdempotentRequest } from "../../src/platform/idempotency/idempotency-request.js";
import type { Idempotency } from "../../src/platform/idempotency/idempotency.js";
import { IDEMPOTENCY } from "../../src/platform/idempotency/idempotency.module.js";
import { startApp } from "../support/app.js";
import { app as database, newId, unique } from "../support/database.js";
import {
  cookieOf,
  createUser,
  fakeHasher,
  movableClock,
  newAddress,
  signIn,
} from "../support/iam.js";
import type { TestUser } from "../support/iam.js";

// Document 09 §2.6, document 08 §6.2a (FR-GEN-020, FR-AUTH-025; TC-AUTH-17, TC-AUTH-29): a
// session left open at the counter must not be enough for a sensitive action. The password is
// asked for again, and is good for ten minutes in that session.

@Controller("vault")
class VaultController {
  constructor(
    @Inject(IDEMPOTENCY) private readonly idempotency: Idempotency,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
  ) {}

  @Post("open")
  @SignedIn()
  @StepUp()
  @HttpCode(200)
  open(): { opened: true } {
    return { opened: true };
  }

  @Post("refund")
  @Requires("sales.refund")
  @StepUp()
  @HttpCode(200)
  refund(): { refunded: true } {
    return { refunded: true };
  }

  @Post("plain")
  @SignedIn()
  @HttpCode(200)
  plain(): { done: true } {
    return { done: true };
  }

  /** A sensitive command as a module will write it: idempotent, and behind the re-entry. */
  @Post("brands/:name")
  @SignedIn()
  @StepUp()
  async createBrand(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const name = String(request.params["name"]);
    const outcome = await this.idempotency.run(readIdempotentRequest(request), async (tx) => {
      const created = { id: this.newId(), name };
      await tx.insert(brands).values(created);
      return { status: 201, body: created };
    });
    response.status(outcome.status);
    return outcome.body;
  }
}

const PASSWORD = "the green rickshaw waits";
const MINUTE = 60_000;
const STEP_UP = "/api/v1/auth/step-up";
const clock = movableClock(new Date().toISOString());
const hasher = fakeHasher();
const server = await startApp({
  controllers: [VaultController],
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, hasher],
  ],
});

type Signed = { readonly user: TestUser; readonly cookie: string };

const signedIn = async (existing?: TestUser): Promise<Signed> => {
  const user = existing ?? (await createUser({ passwordHash: `fake$${PASSWORD}` }));
  const cookie = cookieOf(await signIn(server, { login: user.login, password: PASSWORD }));
  return { user, cookie };
};

const post = (path: string, cookie: string, body: object = {}) =>
  server.http().post(path).set("Cookie", cookie).send(body);

const open = async (cookie: string): Promise<{ status: number; code: unknown }> => {
  const response = await post("/api/v1/vault/open", cookie);
  return { status: response.status, code: (response.body as { code?: unknown }).code };
};

const reenter = (cookie: string, password = PASSWORD) => post(STEP_UP, cookie, { password });

const sessionOf = async (cookie: string, user: TestUser): Promise<Record<string, unknown>[]> => {
  const result = await database.query<Record<string, unknown>>(
    "select id, step_up_failures, stepped_up_at from sessions where user_id = $1 order by created_at, id",
    [user.id],
  );
  expect(cookie).not.toBe("");
  return result.rows;
};

const REQUIRED = { status: 403, code: "STEP_UP_REQUIRED" };
const OPENED = { status: 200, code: undefined };

describe("a route marked for password re-entry (TC-AUTH-17)", () => {
  it("is refused until the password was entered again, and then served", async () => {
    const { cookie } = await signedIn();

    expect(await open(cookie)).toEqual(REQUIRED);

    const reentry = await reenter(cookie);

    expect(reentry.status).toBe(204);
    expect(await open(cookie)).toEqual(OPENED);
  });

  it("does not count the sign-in itself as a re-entry", async () => {
    const { user, cookie } = await signedIn();

    expect((await sessionOf(cookie, user))[0]?.["stepped_up_at"]).toBeNull();
    expect(await open(cookie)).toEqual(REQUIRED);
  });

  it("is good for ten minutes: served a millisecond before, refused at ten", async () => {
    const { cookie } = await signedIn();
    await reenter(cookie);

    clock.advance(10 * MINUTE - 1);
    expect(await open(cookie)).toEqual(OPENED);

    clock.advance(1);
    expect(await open(cookie)).toEqual(REQUIRED);
  });

  it("counts from the last re-entry", async () => {
    const { cookie } = await signedIn();
    await reenter(cookie);
    clock.advance(9 * MINUTE);
    await reenter(cookie);
    clock.advance(9 * MINUTE);

    expect(await open(cookie)).toEqual(OPENED);
  });

  it("belongs to one session: the same user's other session is still asked", async () => {
    const first = await signedIn();
    const second = await signedIn(first.user);
    await reenter(first.cookie);

    expect(await open(first.cookie)).toEqual(OPENED);
    expect(await open(second.cookie)).toEqual(REQUIRED);
  });

  it("leaves routes without the marking alone", async () => {
    const { cookie } = await signedIn();

    expect((await post("/api/v1/vault/plain", cookie)).status).toBe(200);
  });

  it("checks the permission first: who may not do it is not asked for a password", async () => {
    const { cookie } = await signedIn();

    const before = await post("/api/v1/vault/refund", cookie);
    await reenter(cookie);
    const after = await post("/api/v1/vault/refund", cookie);

    expect((before.body as { code: string }).code).toBe("FORBIDDEN");
    expect((after.body as { code: string }).code).toBe("FORBIDDEN");
  });

  it("needs a session", async () => {
    expect((await server.http().post(STEP_UP).send({ password: PASSWORD })).status).toBe(401);
    expect((await server.http().post("/api/v1/vault/open").send({})).status).toBe(401);
  });

  it("reserves no idempotency key when refused, so the same key works after re-entry", async () => {
    const { user, cookie } = await signedIn();
    const key = newId();
    const name = `Vault ${unique()}`;
    const create = () =>
      server
        .http()
        .post(`/api/v1/vault/brands/${encodeURIComponent(name)}`)
        .set("Cookie", cookie)
        .set("Idempotency-Key", key)
        .send({});

    const refused = await create();
    const keys = await database.query("select 1 from idempotency_keys where user_id = $1", [
      user.id,
    ]);
    await reenter(cookie);
    const created = await create();
    const repeated = await create();

    expect(refused.status).toBe(403);
    expect((refused.body as { code: string }).code).toBe("STEP_UP_REQUIRED");
    expect(keys.rowCount).toBe(0);
    expect(created.status).toBe(201);
    expect(repeated.status).toBe(201);
    expect(repeated.body).toEqual(created.body);
    const made = await database.query("select 1 from brands where name = $1", [name]);
    expect(made.rowCount).toBe(1);
  });
});

describe("POST /auth/step-up (API-AUTH-11)", () => {
  it("records when the password was entered, in that session", async () => {
    const { user, cookie } = await signedIn();

    await reenter(cookie);

    const [session] = await sessionOf(cookie, user);
    expect((session?.["stepped_up_at"] as Date).getTime()).toBe(clock.now().getTime());
    expect(session?.["step_up_failures"]).toBe(0);
  });

  it.each([
    ["no password", {}],
    ["an empty password", { password: "" }],
    ["a number", { password: 12345678 }],
    ["an extra field", { password: PASSWORD, minutes: 600 }],
  ])("answers 422 for a body with %s, and counts nothing", async (_name, body) => {
    const { user, cookie } = await signedIn();

    const response = await post(STEP_UP, cookie, body);

    expect(response.status).toBe(422);
    expect((await sessionOf(cookie, user))[0]?.["step_up_failures"]).toBe(0);
  });

  it("refuses a password of 100,000 characters without hashing it", async () => {
    const realHasher = createPasswordHasher();
    const real = await startApp({ overrides: [[CLOCK, clock]] });
    const user = await createUser({ passwordHash: await realHasher.hash(PASSWORD) });
    const realCookie = cookieOf(await signIn(real, { login: user.login, password: PASSWORD }));

    const started = Date.now();
    const response = await real
      .http()
      .post(STEP_UP)
      .set("Cookie", realCookie)
      .send({ password: "x".repeat(100_000) });

    expect(response.status).toBe(422);
    // A real verification takes tens of milliseconds at least; this one did none.
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("needs the application's own origin", async () => {
    const { user, cookie } = await signedIn();

    const response = await server
      .rawHttp()
      .post(STEP_UP)
      .set("Cookie", cookie)
      .send({ password: PASSWORD });

    expect(response.status).toBe(403);
    expect((await sessionOf(cookie, user))[0]?.["stepped_up_at"]).toBeNull();
  });
});

describe("a wrong password at re-entry (FR-AUTH-025, TC-AUTH-29)", () => {
  it("is refused on the password field, counted, and the session lives on", async () => {
    const { user, cookie } = await signedIn();

    const response = await reenter(cookie, "not the password");
    const body = response.body as { code: string; errors: { path: string }[] };

    expect(response.status).toBe(422);
    expect(body.code).toBe("VALIDATION_FAILED");
    expect(body.errors.map((error) => error.path)).toEqual(["password"]);
    const [session] = await sessionOf(cookie, user);
    expect(session?.["step_up_failures"]).toBe(1);
    expect(session?.["stepped_up_at"]).toBeNull();
    expect(await open(cookie)).toEqual(REQUIRED);
  });

  it("is forgotten after a right one", async () => {
    const { user, cookie } = await signedIn();
    for (let count = 0; count < 4; count += 1) {
      await reenter(cookie, "wrong");
    }

    expect((await reenter(cookie)).status).toBe(204);

    expect((await sessionOf(cookie, user))[0]?.["step_up_failures"]).toBe(0);
    for (let count = 0; count < 4; count += 1) {
      expect((await reenter(cookie, "wrong")).status).toBe(422);
    }
    expect((await post("/api/v1/vault/plain", cookie)).status).toBe(200);
  });

  it("ends the session at the fifth, and the user signs in again", async () => {
    const { user, cookie } = await signedIn();
    for (let count = 0; count < 4; count += 1) {
      expect((await reenter(cookie, "wrong")).status).toBe(422);
    }

    const fifth = await reenter(cookie, "wrong");

    expect(fifth.status).toBe(401);
    expect((fifth.body as { code: string }).code).toBe("AUTH_REQUIRED");
    expect(await sessionOf(cookie, user)).toHaveLength(0);
    expect((await post("/api/v1/vault/plain", cookie)).status).toBe(401);
    expect((await reenter(cookie)).status).toBe(401);
    expect((await signedIn(user)).cookie).not.toBe("");
  });

  it("does not cancel a re-entry made earlier in the session until the session ends", async () => {
    const { cookie } = await signedIn();
    await reenter(cookie);

    await reenter(cookie, "wrong");

    expect(await open(cookie)).toEqual(OPENED);
  });

  it("writes no failed sign-in and leaves the sign-in limits alone", async () => {
    const ip = newAddress();
    const user = await createUser({ passwordHash: `fake$${PASSWORD}` });
    const cookie = cookieOf(await signIn(server, { login: user.login, password: PASSWORD, ip }));
    for (let count = 0; count < 5; count += 1) {
      await server
        .http()
        .post(STEP_UP)
        .set("Cookie", cookie)
        .set("X-Forwarded-For", ip)
        .send({ password: "wrong" });
    }

    const failures = await database.query(
      "select 1 from login_attempts where user_id = $1 and not succeeded",
      [user.id],
    );
    const again = await signIn(server, { login: user.login, password: PASSWORD, ip });

    expect(failures.rowCount).toBe(0);
    expect(again.status).toBe(200);
  });

  it("ends only that session: the user's other session is untouched", async () => {
    const first = await signedIn();
    const second = await signedIn(first.user);
    for (let count = 0; count < 5; count += 1) {
      await reenter(first.cookie, "wrong");
    }

    expect((await post("/api/v1/vault/plain", first.cookie)).status).toBe(401);
    expect((await post("/api/v1/vault/plain", second.cookie)).status).toBe(200);
    expect((await sessionOf(second.cookie, second.user))[0]?.["step_up_failures"]).toBe(0);
  });

  it("sent eight times at once ends the session once, and none is taken for right", async () => {
    const { user, cookie } = await signedIn();

    const responses = await Promise.all(Array.from({ length: 8 }, () => reenter(cookie, "wrong")));
    const statuses = responses.map((response) => response.status);

    expect(statuses.every((status) => status === 422 || status === 401)).toBe(true);
    expect(statuses.filter((status) => status === 422).length).toBeLessThanOrEqual(4);
    expect(await sessionOf(cookie, user)).toHaveLength(0);
  });

  it("keeps thirty re-entries at once within the hashing limit", async () => {
    const realHasher = createPasswordHasher({ maxRunning: 2, maxWaiting: 3 });
    const real = await startApp({
      overrides: [
        [CLOCK, clock],
        [PASSWORD_HASHER, realHasher],
      ],
    });
    const user = await createUser({ passwordHash: await realHasher.hash(PASSWORD) });
    const cookie = cookieOf(await signIn(real, { login: user.login, password: PASSWORD }));
    // A hash that takes about a second to check, put in place after the sign-in. However busy
    // the machine is, the thirty requests then meet while the first two are still being checked;
    // with an ordinary hash they could trickle in one by one and never fill the queue.
    const slowHash = await hash(PASSWORD, { memoryCost: 19_456, timeCost: 40, parallelism: 1 });
    await database.query("update users set password_hash = $1 where id = $2", [slowHash, user.id]);

    const responses = await Promise.all(
      Array.from({ length: 30 }, () =>
        real.http().post(STEP_UP).set("Cookie", cookie).send({ password: PASSWORD }),
      ),
    );
    const statuses = responses.map((response) => response.status);

    expect(statuses.every((status) => status === 204 || status === 429)).toBe(true);
    expect(statuses.filter((status) => status === 204).length).toBeGreaterThanOrEqual(1);
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(1);
  });
});
