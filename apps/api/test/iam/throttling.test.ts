import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER, SIGN_IN_DELAY } from "../../src/modules/iam/iam.tokens.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { startApp } from "../support/app.js";
import type { TestApp } from "../support/app.js";
import { app as database } from "../support/database.js";
import {
  cookieOf,
  createUser,
  fakeHasher,
  movableClock,
  newAddress,
  signIn,
} from "../support/iam.js";
import type { MovableClock, TestUser } from "../support/iam.js";

// Document 09 §2.5, document 08 §6.1 steps 2 to 6 (TC-AUTH-02, TC-AUTH-15, TC-AUTH-26).
// Sign-in is throttled, not locked. These tests sign in hundreds of times, so they use a hasher
// that does no real work, a clock they move, and a delay that only records that it was asked for.

const PASSWORD = "the green rickshaw waits";
const MINUTE = 60_000;

type Harness = {
  server: TestApp;
  clock: MovableClock;
  delays: number[];
  hasher: ReturnType<typeof fakeHasher>;
};

const start = async (): Promise<Harness> => {
  const clock = movableClock(new Date().toISOString());
  const delays: number[] = [];
  const hasher = fakeHasher();
  const server = await startApp({
    overrides: [
      [CLOCK, clock],
      [PASSWORD_HASHER, hasher],
      [
        SIGN_IN_DELAY,
        (ms: number) => {
          delays.push(ms);
          return Promise.resolve();
        },
      ],
    ],
  });
  return { server, clock, delays, hasher };
};

const { server, clock, delays, hasher } = await start();

const user = (role: "owner" | "staff" = "staff"): Promise<TestUser> =>
  createUser({ role, passwordHash: `fake$${PASSWORD}` });

const attempt = async (login: string, password: string, ip: string): Promise<number> =>
  (await signIn(server, { login, password, ip })).status;

const fail = async (login: string, ip: string, times: number): Promise<void> => {
  for (let count = 0; count < times; count += 1) {
    await attempt(login, "wrong", ip);
  }
};

const eventKinds = async (userId: string): Promise<string[]> => {
  const result = await database.query<{ kind: string }>(
    "select kind from security_events where user_id = $1 order by occurred_at, id",
    [userId],
  );
  return result.rows.map((row) => row.kind);
};

describe("per account and address: five failures", () => {
  it("lets the right password in after four failures", async () => {
    const account = await user();
    const ip = newAddress();
    await fail(account.login, ip, 4);

    expect(await attempt(account.login, PASSWORD, ip)).toBe(200);
  });

  it("refuses the account from that address after five, even with the right password", async () => {
    const account = await user();
    const ip = newAddress();
    await fail(account.login, ip, 5);
    const before = hasher.verifications;

    expect(await attempt(account.login, PASSWORD, ip)).toBe(401);
    // Refused without checking the password: only the dummy verification ran.
    expect(hasher.verifications).toBe(before + 1);
    expect((await eventKinds(account.id)).at(-1)).toBe("login_refused");
  });

  it("still lets the same account in from another address", async () => {
    const account = await user();
    await fail(account.login, newAddress(), 5);

    expect(await attempt(account.login, PASSWORD, newAddress())).toBe(200);
  });

  it("still lets another account in from the same address", async () => {
    const [blocked, other] = [await user(), await user()];
    const ip = newAddress();
    await fail(blocked.login, ip, 5);

    expect(await attempt(other.login, PASSWORD, ip)).toBe(200);
  });

  it("frees the account again fifteen minutes after the failures", async () => {
    const account = await user();
    const ip = newAddress();
    await fail(account.login, ip, 5);

    clock.advance(14 * MINUTE);
    expect(await attempt(account.login, PASSWORD, ip)).toBe(401);
    clock.advance(16 * MINUTE);
    expect(await attempt(account.login, PASSWORD, ip)).toBe(200);
  });

  it("does not count successful sign-ins", async () => {
    const account = await user();
    const ip = newAddress();
    for (let count = 0; count < 8; count += 1) {
      expect(await attempt(account.login, PASSWORD, ip)).toBe(200);
    }
  });
});

describe("per address: twenty failures", () => {
  it("answers 429 to the twenty-first attempt from one address, whatever the account", async () => {
    const ip = newAddress();
    const accounts = await Promise.all(Array.from({ length: 5 }, () => user()));
    for (const account of accounts) {
      await fail(account.login, ip, 4);
    }

    const response = await signIn(server, { login: "anyone.at.all", password: "x", ip });
    const known = await signIn(server, { login: accounts[0]?.login ?? "", password: PASSWORD, ip });

    expect(response.status).toBe(429);
    expect(response.body).toMatchObject({ code: "RATE_LIMITED" });
    expect(known.status).toBe(429);
    expect(cookieOf(known)).toBe("");
  });

  it("counts failures for unknown logins too", async () => {
    const ip = newAddress();
    for (let count = 0; count < 20; count += 1) {
      await attempt(`nobody.${String(count)}`, "x", ip);
    }

    expect(await attempt("nobody.again", "x", ip)).toBe(429);
  });

  it("does not refuse a shop where ten people sign in from one address with a few typing mistakes (TC-AUTH-26)", async () => {
    const ip = newAddress();
    const people = await Promise.all(Array.from({ length: 10 }, () => user()));
    for (const person of people.slice(0, 6)) {
      await attempt(person.login, "typo", ip);
    }

    const statuses = await Promise.all(people.map((person) => attempt(person.login, PASSWORD, ip)));

    expect(statuses).toEqual(Array.from({ length: 10 }, () => 200));
  });

  it("is free again after fifteen minutes", async () => {
    const ip = newAddress();
    for (let count = 0; count < 20; count += 1) {
      await attempt(`nobody.${String(count)}`, "x", ip);
    }
    clock.advance(16 * MINUTE);

    expect(await attempt("nobody.again", "x", ip)).toBe(401);
  });
});

describe("per account, across addresses: thirty failures (TC-AUTH-15)", () => {
  const failFromManyAddresses = async (login: string, times: number): Promise<void> => {
    // Four from each address, so the per-address rule for this account is never the one that fires.
    for (let count = 0; count < times; count += 4) {
      await fail(login, newAddress(), Math.min(4, times - count));
    }
  };

  it("pauses a staff account for fifteen minutes and says so once", async () => {
    const account = await user("staff");
    await failFromManyAddresses(account.login, 30);

    const paused = await database.query<{ paused_until: Date | null }>(
      "select paused_until from users where id = $1",
      [account.id],
    );
    expect(paused.rows[0]?.paused_until).toBeInstanceOf(Date);
    expect(
      Math.abs(
        (paused.rows[0]?.paused_until?.getTime() ?? 0) - clock.now().getTime() - 15 * MINUTE,
      ),
    ).toBeLessThan(1000);
    expect(await attempt(account.login, PASSWORD, newAddress())).toBe(401);
    await fail(account.login, newAddress(), 3);
    expect((await eventKinds(account.id)).filter((kind) => kind === "account_paused")).toHaveLength(
      1,
    );

    clock.advance(16 * MINUTE);
    expect(await attempt(account.login, PASSWORD, newAddress())).toBe(200);
  });

  it("never refuses an Owner: after thirty failures each attempt is delayed, and the right password signs in", async () => {
    const account = await user("owner");
    await failFromManyAddresses(account.login, 30);
    delays.length = 0;

    const response = await signIn(server, {
      login: account.login,
      password: PASSWORD,
      ip: newAddress(),
    });

    expect(response.status).toBe(200);
    expect(delays).toEqual([3000]);
    const row = await database.query<{ paused_until: Date | null }>(
      "select paused_until from users where id = $1",
      [account.id],
    );
    expect(row.rows[0]?.paused_until).toBeNull();
    expect(await eventKinds(account.id)).toContain("owner_delayed");
  });

  it("does not delay an Owner who has not been attacked", async () => {
    const account = await user("owner");
    delays.length = 0;

    await attempt(account.login, PASSWORD, newAddress());

    expect(delays).toEqual([]);
  });
});

describe("what does not reset or weaken the limits", () => {
  it("keeps the counters across a restart of the application", async () => {
    const account = await user();
    const ip = newAddress();
    await fail(account.login, ip, 5);
    const restarted = await startApp({
      overrides: [
        [CLOCK, clock],
        [PASSWORD_HASHER, fakeHasher()],
      ],
    });

    const response = await signIn(restarted, { login: account.login, password: PASSWORD, ip });

    expect(response.status).toBe(401);
  });

  it("counts the address the proxy reports, not one the client claims in front of it", async () => {
    const account = await user();
    const real = newAddress();
    for (let count = 0; count < 5; count += 1) {
      await server
        .http()
        .post("/api/v1/auth/login")
        .set("X-Forwarded-For", `10.9.8.${String(count)}, ${real}`)
        .send({ login: account.login, password: "wrong" });
    }

    expect(await attempt(account.login, PASSWORD, real)).toBe(401);
  });

  it("holds when the failures arrive at the same moment", async () => {
    const account = await user();
    const ip = newAddress();

    await Promise.all(Array.from({ length: 12 }, () => attempt(account.login, "wrong", ip)));

    expect(await attempt(account.login, PASSWORD, ip)).toBe(401);
  });
});
