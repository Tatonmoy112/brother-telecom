import { randomBytes } from "node:crypto";

import { PERMISSIONS } from "@bt/contracts";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER, SIGN_IN_DELAY } from "../../src/modules/iam/iam.tokens.js";
import { hashToken } from "../../src/modules/iam/services/session-token.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { startApp, testEnv } from "../support/app.js";
import type { TestApp } from "../support/app.js";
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
  SESSION_COOKIE,
  setCookieLine,
  signIn,
  verifyCode,
} from "../support/iam.js";
import type { EnrolledOwner, MovableClock } from "../support/iam.js";

// API-AUTH-10 (document 08 §6.1 step 9, document 09 §2.3; TC-AUTH-21, 27, 28, TC-DB-05): the
// second step of an Owner's sign-in. The password was right; now the code from the phone, or a
// backup code from paper. Until then there is no session.

const PASSWORD = "the green rickshaw waits";
const VERIFY = "/api/v1/auth/login/verify";
const MINUTE = 60_000;
const STEP_MS = 30_000;

type Harness = { server: TestApp; clock: MovableClock; delays: number[] };

const start = async (
  options: { env?: Record<string, string>; aheadMs?: number } = {},
): Promise<Harness> => {
  const clock = movableClock(new Date(Date.now() + (options.aheadMs ?? 0)).toISOString());
  const delays: number[] = [];
  const server = await startApp({
    ...(options.env === undefined ? {} : { env: options.env }),
    overrides: [
      [CLOCK, clock],
      [PASSWORD_HASHER, fakeHasher()],
      [
        SIGN_IN_DELAY,
        (ms: number) => {
          delays.push(ms);
          return Promise.resolve();
        },
      ],
    ],
  });
  return { server, clock, delays };
};

const { server, clock, delays } = await start();

const owner = (): Promise<EnrolledOwner> =>
  createEnrolledOwner({ passwordHash: `fake$${PASSWORD}`, name: "Karim Owner" });

/** The first step, done: an Owner, the address they sign in from, and their pending token. */
const begun = async (
  account?: EnrolledOwner,
): Promise<{ account: EnrolledOwner; ip: string; pendingToken: string }> => {
  const who = account ?? (await owner());
  const ip = newAddress();
  const pendingToken = await pendingTokenOf(server, { login: who.login, password: PASSWORD, ip });
  return { account: who, ip, pendingToken };
};

const wrongCodeFor = (account: EnrolledOwner): string => {
  const near = new Set([-1, 0, 1].map((away) => codeFor(account.secret, clock.now(), away)));
  return ["000000", "111111", "222222", "333333"].find((code) => !near.has(code)) ?? "444444";
};

const count = async (sql: string, values: unknown[]): Promise<number> => {
  const result = await database.query<{ n: number }>(
    `select count(*)::int as n from ${sql}`,
    values,
  );
  return result.rows[0]?.n ?? -1;
};

const sessionsOf = (userId: string): Promise<number> =>
  count("sessions where user_id = $1", [userId]);

const failuresOf = (userId: string): Promise<number> =>
  count("login_attempts where user_id = $1 and not succeeded", [userId]);

const reasonsAt = async (ip: string): Promise<unknown[]> => {
  const result = await database.query<{ kind: string; detail: { reason?: string } | null }>(
    "select kind, detail from security_events where ip = $1::inet order by occurred_at, id",
    [ip],
  );
  return result.rows.map((row) => `${row.kind}:${row.detail?.reason ?? ""}`);
};

/** The stored challenge of a pending token, found as the application finds it: by the keyed hash. */
const challengeOf = async (pendingToken: string): Promise<Record<string, unknown> | undefined> => {
  const result = await database.query<Record<string, unknown>>(
    "select * from login_challenges where token_hash = $1",
    [hashToken(testEnv()["SESSION_TOKEN_PEPPER"] ?? "", pendingToken)],
  );
  return result.rows[0];
};

/** An error body without the one part that differs every time. */
const comparable = (body: unknown): string =>
  JSON.stringify({ ...(body as object), requestId: "" });

describe("POST /auth/login/verify (TC-AUTH-21)", () => {
  it("signs the Owner in with the password and then the code", async () => {
    const { account, ip, pendingToken } = await begun();

    const response = await verifyCode(server, {
      pendingToken,
      code: codeFor(account.secret, clock.now()),
      ip,
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      user: {
        id: account.id,
        name: "Karim Owner",
        login: account.login,
        role: "owner",
        permissions: [...PERMISSIONS].sort(),
        mustChangePassword: false,
      },
    });
    const me = await server.http().get("/api/v1/auth/me").set("Cookie", cookieOf(response));
    expect(me.status).toBe(200);
    expect((me.body as { id: string }).id).toBe(account.id);
  });

  it("sets the same cookie as sign-in, with its fixed attributes (TC-AUTH-14)", async () => {
    const { account, ip, pendingToken } = await begun();

    const line = setCookieLine(
      await verifyCode(server, { pendingToken, code: codeFor(account.secret, clock.now()), ip }),
    );
    const attributes = line.split(";").map((part) => part.trim().toLowerCase());

    expect(line.startsWith(`${SESSION_COOKIE}=`)).toBe(true);
    expect(attributes).toEqual(
      expect.arrayContaining(["httponly", "secure", "samesite=strict", "path=/"]),
    );
    expect(attributes.some((attribute) => attribute.startsWith("domain"))).toBe(false);
  });

  it("creates the session only now: an Owner's twelve hours, the attempt, the audit entry", async () => {
    const { account, ip, pendingToken } = await begun();
    expect(await sessionsOf(account.id)).toBe(0);
    expect(await count("login_attempts where user_id = $1 and succeeded", [account.id])).toBe(0);

    await verifyCode(server, { pendingToken, code: codeFor(account.secret, clock.now()), ip });

    const session = await database.query<{ created_at: Date; expires_at: Date; address: string }>(
      "select created_at, expires_at, host(ip) as address from sessions where user_id = $1",
      [account.id],
    );
    expect(session.rows).toHaveLength(1);
    expect(session.rows[0]?.address).toBe(ip);
    expect(
      (session.rows[0]?.expires_at.getTime() ?? 0) - (session.rows[0]?.created_at.getTime() ?? 0),
    ).toBe(12 * 60 * MINUTE);
    expect(await count("login_attempts where user_id = $1 and succeeded", [account.id])).toBe(1);
    const audit = await database.query<{ after: unknown; actor_id: string }>(
      "select after, actor_id from audit_log where entity_id = $1 and action = 'auth.login'",
      [account.id],
    );
    expect(audit.rows).toEqual([
      { after: { signedInWith: "authenticator" }, actor_id: account.id },
    ]);
  });

  it("uses the challenge up", async () => {
    const { account, ip, pendingToken } = await begun();
    await verifyCode(server, { pendingToken, code: codeFor(account.secret, clock.now()), ip });
    expect((await challengeOf(pendingToken))?.["consumed_at"]).toBeInstanceOf(Date);
    clock.advance(STEP_MS);

    const again = await verifyCode(server, {
      pendingToken,
      code: codeFor(account.secret, clock.now()),
      ip,
    });

    expect(again.status).toBe(401);
    expect(await sessionsOf(account.id)).toBe(1);
    expect(await reasonsAt(ip)).toContain("login_failed:challenge_invalid");
  });

  it("keeps the pending token out of the database and the log, and it is no session", async () => {
    const { pendingToken } = await begun();
    const challenge = await challengeOf(pendingToken);

    const me = await server
      .http()
      .get("/api/v1/auth/me")
      .set("Cookie", `${SESSION_COOKIE}=${pendingToken}`);

    expect(pendingToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(me.status).toBe(401);
    expect(JSON.stringify(challenge)).not.toContain(pendingToken);
    expect((challenge?.["token_hash"] as Buffer).toString("base64url")).not.toBe(pendingToken);
    expect(server.logText()).not.toContain(pendingToken);
  });

  it("raises a notice when the Owner signs in from an address never used before", async () => {
    const account = await owner();
    const first = await begun(account);
    await verifyCode(server, { ...first, code: codeFor(account.secret, clock.now()) });
    clock.advance(STEP_MS);
    const second = await begun(account);

    await verifyCode(server, { ...second, code: codeFor(account.secret, clock.now()) });

    expect(await reasonsAt(first.ip)).toEqual([]);
    expect(await reasonsAt(second.ip)).toEqual(["new_address:"]);
  });
});

describe("a code is accepted once (FR-AUTH-016)", () => {
  it("answers CODE_ALREADY_USED for a used code, counts no failure, and takes the next code", async () => {
    const account = await owner();
    const first = await begun(account);
    const code = codeFor(account.secret, clock.now());
    await verifyCode(server, { ...first, code });
    const second = await begun(account);

    const reused = await verifyCode(server, { ...second, code });

    expect(reused.status).toBe(409);
    expect((reused.body as { code: string }).code).toBe("CODE_ALREADY_USED");
    expect(cookieOf(reused)).toBe("");
    expect(await failuresOf(account.id)).toBe(0);
    expect(await sessionsOf(account.id)).toBe(1);
    expect((await challengeOf(second.pendingToken))?.["consumed_at"]).toBeNull();

    clock.advance(STEP_MS);
    const next = await verifyCode(server, {
      ...second,
      code: codeFor(account.secret, clock.now()),
    });
    expect(next.status).toBe(200);
  });

  it("refuses an older code once a newer one was accepted", async () => {
    const account = await owner();
    const first = await begun(account);
    const older = codeFor(account.secret, clock.now(), -1);
    await verifyCode(server, { ...first, code: codeFor(account.secret, clock.now()) });
    const second = await begun(account);

    const response = await verifyCode(server, { ...second, code: older });

    expect(response.status).toBe(409);
    expect(await sessionsOf(account.id)).toBe(1);
  });
});

describe("one answer for every refusal (TC-AUTH-13, FR-AUTH-002)", () => {
  it("answers a wrong code exactly as sign-in answers a wrong password, and counts it", async () => {
    const { account, ip, pendingToken } = await begun();
    const wrongPassword = await signIn(server, { login: account.login, password: "not it" });

    const response = await verifyCode(server, { pendingToken, code: wrongCodeFor(account), ip });

    expect(response.status).toBe(401);
    expect(comparable(response.body)).toBe(comparable(wrongPassword.body));
    expect(cookieOf(response)).toBe("");
    expect(await sessionsOf(account.id)).toBe(0);
    expect(await reasonsAt(ip)).toEqual(["login_failed:wrong_code"]);
    expect(await count("login_attempts where ip = $1::inet and not succeeded", [ip])).toBe(1);
  });

  it("lets the Owner try again with the same pending token after a wrong code", async () => {
    const { account, ip, pendingToken } = await begun();
    await verifyCode(server, { pendingToken, code: wrongCodeFor(account), ip });

    const response = await verifyCode(server, {
      pendingToken,
      code: codeFor(account.secret, clock.now()),
      ip,
    });

    expect(response.status).toBe(200);
  });

  it.each([
    ["a token nobody was given", (): string => randomBytes(32).toString("base64url")],
    ["a token of the wrong shape", (): string => "not-a-token"],
    ["script text", (): string => "<script>alert(1)</script>"],
    ["a very long token", (): string => "t".repeat(150)],
  ])("refuses %s", async (_name, token) => {
    const { account, ip } = await begun();

    const response = await verifyCode(server, {
      pendingToken: token(),
      code: codeFor(account.secret, clock.now()),
      ip,
    });

    expect(response.status).toBe(401);
    expect((response.body as { code: string }).code).toBe("AUTH_INVALID");
    expect(await sessionsOf(account.id)).toBe(0);
    expect(await reasonsAt(ip)).toEqual(["login_failed:challenge_invalid"]);
  });

  it("refuses a pending token after five minutes, and accepts it just before", async () => {
    const early = await begun();
    const late = await begun();
    clock.advance(5 * MINUTE - 1);

    const justInTime = await verifyCode(server, {
      ...early,
      code: codeFor(early.account.secret, clock.now()),
    });
    clock.advance(1);
    const tooLate = await verifyCode(server, {
      ...late,
      code: codeFor(late.account.secret, clock.now()),
    });

    expect(justInTime.status).toBe(200);
    expect(tooLate.status).toBe(401);
    expect(await sessionsOf(late.account.id)).toBe(0);
  });

  it("refuses the second step from another address than the first", async () => {
    const { account, ip, pendingToken } = await begun();
    const elsewhere = newAddress();

    const response = await verifyCode(server, {
      pendingToken,
      code: codeFor(account.secret, clock.now()),
      ip: elsewhere,
    });

    expect(response.status).toBe(401);
    expect(await sessionsOf(account.id)).toBe(0);
    expect(await reasonsAt(elsewhere)).toEqual(["login_failed:challenge_invalid"]);
    // The right address still works: someone else's guess did not use the challenge up.
    const own = await verifyCode(server, {
      pendingToken,
      code: codeFor(account.secret, clock.now()),
      ip,
    });
    expect(own.status).toBe(200);
  });

  it.each([
    ["deactivated", "update users set is_active = false where id = $1"],
    ["made staff", "update users set role = 'staff' where id = $1"],
    ["left without an authenticator", "delete from user_totp where user_id = $1"],
  ])("refuses an Owner who was %s between the two steps", async (_name, change) => {
    const { account, ip, pendingToken } = await begun();
    const code = codeFor(account.secret, clock.now());
    await database.query(change, [account.id]);

    const response = await verifyCode(server, { pendingToken, code, ip });

    expect(response.status).toBe(401);
    expect((response.body as { code: string }).code).toBe("AUTH_INVALID");
    expect(await sessionsOf(account.id)).toBe(0);
  });

  it("cannot be used to get a staff session", async () => {
    const staff = await createUser({ passwordHash: `fake$${PASSWORD}` });
    const ip = newAddress();
    const token = randomBytes(32).toString("base64url");
    await database.query(
      "insert into login_challenges (id, token_hash, user_id, ip, expires_at) values ($1, $2, $3, $4, now() + interval '5 minutes')",
      [newId(), hashToken(testEnv()["SESSION_TOKEN_PEPPER"] ?? "", token), staff.id, ip],
    );

    const response = await verifyCode(server, { pendingToken: token, code: "123456", ip });

    expect(response.status).toBe(401);
    expect(await sessionsOf(staff.id)).toBe(0);
  });

  it.each([
    ["no code", (pendingToken: string): object => ({ pendingToken })],
    ["no token", (): object => ({ code: "123456" })],
    ["an empty code", (pendingToken: string): object => ({ pendingToken, code: "" })],
    ["a number as code", (pendingToken: string): object => ({ pendingToken, code: 123456 })],
    [
      "an extra field",
      (pendingToken: string): object => ({ pendingToken, code: "123456", role: "owner" }),
    ],
  ])("answers 422 for a body with %s", async (_name, body) => {
    const { ip, pendingToken } = await begun();

    const response = await server
      .http()
      .post(VERIFY)
      .set("X-Forwarded-For", ip)
      .send(body(pendingToken));

    expect(response.status).toBe(422);
  });

  it("needs the application's own origin", async () => {
    const { account, ip, pendingToken } = await begun();

    const response = await server
      .rawHttp()
      .post(VERIFY)
      .set("X-Forwarded-For", ip)
      .set("Origin", "https://elsewhere.example")
      .send({ pendingToken, code: codeFor(account.secret, clock.now()) });

    expect(response.status).toBe(403);
    expect(await sessionsOf(account.id)).toBe(0);
  });
});

describe("throttling at the second step (document 09 §2.5)", () => {
  it("refuses the address after five wrong codes, even with the right one; another address works", async () => {
    const { account, ip, pendingToken } = await begun();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await verifyCode(server, { pendingToken, code: wrongCodeFor(account), ip });
    }

    const refused = await verifyCode(server, {
      pendingToken,
      code: codeFor(account.secret, clock.now()),
      ip,
    });
    const elsewhere = await begun(account);
    const admitted = await verifyCode(server, {
      ...elsewhere,
      code: codeFor(account.secret, clock.now()),
    });

    expect(refused.status).toBe(401);
    expect(await reasonsAt(ip)).toEqual([
      ...Array.from({ length: 5 }, () => "login_failed:wrong_code"),
      "login_refused:too_many_failures",
    ]);
    expect(admitted.status).toBe(200);
  });

  it("answers 429 to an address with twenty failures, and writes nothing more", async () => {
    const ip = newAddress();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await verifyCode(server, {
        pendingToken: randomBytes(32).toString("base64url"),
        code: "123456",
        ip,
      });
    }
    const written = await count("login_attempts where ip = $1::inet", [ip]);

    const response = await verifyCode(server, {
      pendingToken: randomBytes(32).toString("base64url"),
      code: "123456",
      ip,
    });

    expect(written).toBe(20);
    expect(response.status).toBe(429);
    expect(await count("login_attempts where ip = $1::inet", [ip])).toBe(20);
  });

  it("slows an Owner under attack at the second step too, and never refuses them", async () => {
    const account = await owner();
    for (let address = 0; address < 8; address += 1) {
      const ip = newAddress();
      for (let attempt = 0; attempt < 4; attempt += 1) {
        await signIn(server, { login: account.login, password: "wrong", ip });
      }
    }
    expect(await failuresOf(account.id)).toBe(32);
    const { ip, pendingToken } = await begun(account);
    const asked = delays.length;

    const response = await verifyCode(server, {
      pendingToken,
      code: codeFor(account.secret, clock.now()),
      ip,
    });

    expect(response.status).toBe(200);
    expect(delays.slice(asked)).toEqual([3000]);
  });
});

describe("a backup code at sign-in (FR-AUTH-015)", () => {
  it("signs in once, typed in small letters with a hyphen", async () => {
    const account = await owner();
    const code = account.backupCodes[3] ?? "";
    const typed = `${code.slice(0, 5)}-${code.slice(5)}`.toLowerCase();
    const first = await begun(account);

    const response = await verifyCode(server, { ...first, code: typed });
    const second = await begun(account);
    const again = await verifyCode(server, { ...second, code });

    expect(response.status).toBe(200);
    expect(again.status).toBe(401);
    expect(await reasonsAt(second.ip)).toContain("login_failed:wrong_code");
    expect(await sessionsOf(account.id)).toBe(1);
    expect(
      await count("user_backup_codes where user_id = $1 and used_at is not null", [account.id]),
    ).toBe(1);
  });

  it("is named in the audit entry, without the code", async () => {
    const account = await owner();
    const code = account.backupCodes[0] ?? "";

    await verifyCode(server, { ...(await begun(account)), code });

    const audit = await database.query<{ after: unknown }>(
      "select after from audit_log where entity_id = $1 and action = 'auth.login'",
      [account.id],
    );
    expect(audit.rows).toEqual([{ after: { signedInWith: "backup_code" } }]);
    expect(server.logText()).not.toContain(code);
  });

  it("does not use up the authenticator's step", async () => {
    const account = await owner();
    await verifyCode(server, { ...(await begun(account)), code: account.backupCodes[1] ?? "" });

    const response = await verifyCode(server, {
      ...(await begun(account)),
      code: codeFor(account.secret, clock.now()),
    });

    expect(response.status).toBe(200);
  });

  it("refuses the backup code of another Owner", async () => {
    const account = await owner();
    const other = await owner();
    const first = await begun(account);

    const response = await verifyCode(server, { ...first, code: other.backupCodes[0] ?? "" });

    expect(response.status).toBe(401);
    expect(
      await count("user_backup_codes where user_id = $1 and used_at is not null", [other.id]),
    ).toBe(0);
  });

  it("still works after the session secret was changed (TC-AUTH-27)", async () => {
    const account = await owner();
    const rotated = await start({ env: { SESSION_TOKEN_PEPPER: "12".repeat(32) } });
    const ip = newAddress();
    const pendingToken = await pendingTokenOf(rotated.server, {
      login: account.login,
      password: PASSWORD,
      ip,
    });

    const response = await verifyCode(rotated.server, {
      pendingToken,
      code: account.backupCodes[5] ?? "",
      ip,
    });

    expect(response.status).toBe(200);
  });

  it("signs in when the server clock is two minutes fast, while every code fails (TC-AUTH-28)", async () => {
    const account = await owner();
    const fast = await start({ aheadMs: 2 * MINUTE });
    const ip = newAddress();
    const credentials = { login: account.login, password: PASSWORD, ip };
    const pendingToken = await pendingTokenOf(fast.server, credentials);

    // The phone shows the code of the real time, two minutes behind the server's.
    const realTime = new Date(fast.clock.now().getTime() - 2 * MINUTE);
    const withCode = await verifyCode(fast.server, {
      pendingToken,
      code: codeFor(account.secret, realTime),
      ip,
    });
    const withBackupCode = await verifyCode(fast.server, {
      pendingToken,
      code: account.backupCodes[7] ?? "",
      ip,
    });

    expect(withCode.status).toBe(401);
    expect(withBackupCode.status).toBe(200);
  });
});

describe("when the authenticator key is not the one the secrets were stored under", () => {
  it("refuses codes and backup codes alike, and records why", async () => {
    const account = await owner();
    const rekeyed = await start({ env: { TOTP_ENCRYPTION_KEY: "9a".repeat(32) } });
    const ip = newAddress();
    const pendingToken = await pendingTokenOf(rekeyed.server, {
      login: account.login,
      password: PASSWORD,
      ip,
    });

    const withCode = await verifyCode(rekeyed.server, {
      pendingToken,
      code: codeFor(account.secret, rekeyed.clock.now()),
      ip,
    });
    const withBackupCode = await verifyCode(rekeyed.server, {
      pendingToken,
      code: account.backupCodes[0] ?? "",
      ip,
    });

    expect(withCode.status).toBe(401);
    expect(withBackupCode.status).toBe(401);
    expect(await reasonsAt(ip)).toEqual([
      "login_failed:secret_unreadable",
      "login_failed:wrong_code",
    ]);
  });
});

describe("used once, even at the same moment (TC-DB-05)", () => {
  const statuses = (responses: { status: number }[]): number[] =>
    responses.map((response) => response.status).sort();

  it("gives one session for one authenticator code sent with two pending tokens", async () => {
    const account = await owner();
    const first = await begun(account);
    const second = await begun(account);
    const code = codeFor(account.secret, clock.now());

    const responses = await Promise.all([
      verifyCode(server, { ...first, code }),
      verifyCode(server, { ...second, code }),
    ]);

    expect(statuses(responses)).toEqual([200, 409]);
    expect(await sessionsOf(account.id)).toBe(1);
  });

  it("gives one session for one backup code sent with two pending tokens", async () => {
    const account = await owner();
    const first = await begun(account);
    const second = await begun(account);
    const code = account.backupCodes[2] ?? "";

    const responses = await Promise.all([
      verifyCode(server, { ...first, code }),
      verifyCode(server, { ...second, code }),
    ]);

    expect(statuses(responses)).toEqual([200, 401]);
    expect(await sessionsOf(account.id)).toBe(1);
  });

  it("gives one session for one pending token sent with two backup codes, and spends one code", async () => {
    const account = await owner();
    const first = await begun(account);

    const responses = await Promise.all([
      verifyCode(server, { ...first, code: account.backupCodes[0] ?? "" }),
      verifyCode(server, { ...first, code: account.backupCodes[1] ?? "" }),
    ]);

    expect(statuses(responses)).toEqual([200, 401]);
    expect(await sessionsOf(account.id)).toBe(1);
    expect(
      await count("user_backup_codes where user_id = $1 and used_at is not null", [account.id]),
    ).toBe(1);
  });

  it("gives one session for one pending token and one code sent ten times at once", async () => {
    const account = await owner();
    const first = await begun(account);
    const code = codeFor(account.secret, clock.now());

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => verifyCode(server, { ...first, code })),
    );

    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
    expect(await sessionsOf(account.id)).toBe(1);
  });
});
