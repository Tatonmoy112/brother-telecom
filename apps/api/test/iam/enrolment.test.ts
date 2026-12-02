import { Controller, Get } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { fromBase32 } from "../../src/modules/iam/services/totp.js";
import { SignedIn } from "../../src/platform/access/route-access.decorators.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { startApp } from "../support/app.js";
import { app as database } from "../support/database.js";
import {
  codeFor,
  cookieOf,
  createUser,
  fakeHasher,
  movableClock,
  newAddress,
  pendingTokenOf,
  signIn,
  verifyCode,
} from "../support/iam.js";
import type { TestUser } from "../support/iam.js";

// API-AUTH-14 and 15 (document 08 §6.2b, document 09 §2.3, TC-AUTH-21): an Owner sets up the
// authenticator app. Enrolment is forced, and it is complete only when a valid code was entered.

@Controller("shop")
class ShopController {
  @Get("anything")
  @SignedIn()
  anything(): { reached: true } {
    return { reached: true };
  }
}

const PASSWORD = "the green rickshaw waits";
const ENROL = "/api/v1/auth/totp/enrol";
const CONFIRM = "/api/v1/auth/totp/confirm";
const STEP_MS = 30_000;

const clock = movableClock(new Date().toISOString());
const server = await startApp({
  controllers: [ShopController],
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, fakeHasher()],
  ],
});

type Signed = { readonly user: TestUser; readonly cookie: string };

const signedIn = async (
  role: "owner" | "staff",
  overrides: Partial<Parameters<typeof createUser>[0]> = {},
): Promise<Signed> => {
  const user = await createUser({ role, passwordHash: `fake$${PASSWORD}`, ...overrides });
  const cookie = cookieOf(await signIn(server, { login: user.login, password: PASSWORD }));
  return { user, cookie };
};

const post = (path: string, cookie: string, body?: object) =>
  server
    .http()
    .post(path)
    .set("Cookie", cookie)
    .send(body ?? {});

/** Starts enrolment and gives back the secret as the authenticator app would hold it. */
const enrol = async (cookie: string): Promise<Buffer> => {
  const response = await post(ENROL, cookie);
  expect(response.status).toBe(200);
  return fromBase32((response.body as { secret: string }).secret);
};

const totpRow = async (user: TestUser): Promise<Record<string, unknown> | undefined> => {
  const result = await database.query<Record<string, unknown>>(
    "select * from user_totp where user_id = $1",
    [user.id],
  );
  return result.rows[0];
};

const backupRows = async (user: TestUser): Promise<{ code_hash: Buffer; used_at: unknown }[]> => {
  const result = await database.query<{ code_hash: Buffer; used_at: unknown }>(
    "select code_hash, used_at from user_backup_codes where user_id = $1",
    [user.id],
  );
  return result.rows;
};

const reach = async (cookie: string): Promise<{ status: number; code: unknown }> => {
  const response = await server.http().get("/api/v1/shop/anything").set("Cookie", cookie);
  return { status: response.status, code: (response.body as { code?: unknown }).code };
};

describe("enrolment is forced for an Owner (FR-AUTH-014)", () => {
  it("holds an Owner without an authenticator until a valid code was entered", async () => {
    const { user, cookie } = await signedIn("owner");

    expect(await reach(cookie)).toEqual({ status: 403, code: "SECOND_FACTOR_REQUIRED" });

    const secret = await enrol(cookie);
    expect(await reach(cookie)).toEqual({ status: 403, code: "SECOND_FACTOR_REQUIRED" });

    const confirmed = await post(CONFIRM, cookie, { code: codeFor(secret, clock.now()) });

    expect(confirmed.status).toBe(200);
    expect(await reach(cookie)).toEqual({ status: 200, code: undefined });
    expect((await totpRow(user))?.["confirmed_at"]).toBeInstanceOf(Date);
  });

  it("does not ask staff for anything", async () => {
    const { cookie } = await signedIn("staff");

    expect((await reach(cookie)).status).toBe(200);
  });
});

describe("POST /auth/totp/enrol (API-AUTH-14)", () => {
  it("returns the secret and the address for the QR code", async () => {
    const { user, cookie } = await signedIn("owner");

    const response = await post(ENROL, cookie);
    const body = response.body as { secret: string; otpauthUri: string };

    expect(response.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(["otpauthUri", "secret"]);
    expect(body.secret).toMatch(/^[A-Z2-7]{32}$/);
    const uri = new URL(body.otpauthUri);
    expect(uri.protocol).toBe("otpauth:");
    expect(decodeURIComponent(uri.pathname)).toBe(`/Brother Telecom:${user.login}`);
    expect(uri.searchParams.get("secret")).toBe(body.secret);
    expect(uri.searchParams.get("issuer")).toBe("Brother Telecom");
  });

  it("stores the secret encrypted and unconfirmed", async () => {
    const { user, cookie } = await signedIn("owner");

    const secret = await enrol(cookie);
    const row = await totpRow(user);
    const stored = row?.["secret_encrypted"] as Buffer;

    expect(row?.["confirmed_at"]).toBeNull();
    expect(row?.["last_used_step"]).toBeNull();
    expect(stored).toHaveLength(48);
    expect(stored.includes(secret)).toBe(false);
  });

  it("started again replaces the unconfirmed secret: only the newest can be confirmed", async () => {
    const { user, cookie } = await signedIn("owner");

    const first = await enrol(cookie);
    const second = await enrol(cookie);

    expect(first.equals(second)).toBe(false);
    const withOld = await post(CONFIRM, cookie, { code: codeFor(first, clock.now()) });
    expect(withOld.status).toBe(422);
    expect((await totpRow(user))?.["confirmed_at"]).toBeNull();
    const withNew = await post(CONFIRM, cookie, { code: codeFor(second, clock.now()) });
    expect(withNew.status).toBe(200);
  });

  it("is refused for staff, and nothing is stored", async () => {
    const { user, cookie } = await signedIn("staff");

    const response = await post(ENROL, cookie);

    expect(response.status).toBe(403);
    expect((response.body as { code: string }).code).toBe("FORBIDDEN");
    expect(await totpRow(user)).toBeUndefined();
  });

  it("is refused without a session", async () => {
    const response = await server.http().post(ENROL).send({});

    expect(response.status).toBe(401);
    expect((response.body as { code: string }).code).toBe("AUTH_REQUIRED");
  });

  it("comes after the password change, not before", async () => {
    const { user, cookie } = await signedIn("owner", { mustChangePassword: true });

    const response = await post(ENROL, cookie);

    expect(response.status).toBe(403);
    expect((response.body as { code: string }).code).toBe("PASSWORD_CHANGE_REQUIRED");
    expect(await totpRow(user)).toBeUndefined();
  });

  it("asks for the password and a code once an authenticator is confirmed, and leaves it untouched", async () => {
    const { user, cookie } = await signedIn("owner");
    const secret = await enrol(cookie);
    await post(CONFIRM, cookie, { code: codeFor(secret, clock.now()) });
    const before = await totpRow(user);

    const response = await post(ENROL, cookie);

    expect(response.status).toBe(422);
    expect((response.body as { code: string }).code).toBe("VALIDATION_FAILED");
    expect(await totpRow(user)).toEqual(before);
    expect(await backupRows(user)).toHaveLength(10);
  });

  it.each([
    ["an unknown field", { role: "owner" }],
    ["a password of 129 characters", { currentPassword: "x".repeat(129) }],
    ["a number as code", { code: 123456 }],
  ])("refuses a body with %s", async (_name, body) => {
    const { cookie } = await signedIn("owner");

    expect((await post(ENROL, cookie, body)).status).toBe(422);
  });

  it("needs the application's own origin", async () => {
    const { user, cookie } = await signedIn("owner");

    const response = await server.rawHttp().post(ENROL).set("Cookie", cookie).send({});

    expect(response.status).toBe(403);
    expect(await totpRow(user)).toBeUndefined();
  });
});

describe("POST /auth/totp/confirm (API-AUTH-15)", () => {
  it("returns ten backup codes once, and stores only their hashes (FR-AUTH-015)", async () => {
    const { user, cookie } = await signedIn("owner");
    const secret = await enrol(cookie);

    const response = await post(CONFIRM, cookie, { code: codeFor(secret, clock.now()) });
    const { backupCodes } = response.body as { backupCodes: string[] };
    const rows = await backupRows(user);

    expect(Object.keys(response.body as object)).toEqual(["backupCodes"]);
    expect(backupCodes).toHaveLength(10);
    expect(new Set(backupCodes).size).toBe(10);
    for (const code of backupCodes) {
      expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{10}$/);
    }
    expect(rows).toHaveLength(10);
    for (const row of rows) {
      expect(row.code_hash).toHaveLength(32);
      expect(row.used_at).toBeNull();
      expect(backupCodes.some((code) => row.code_hash.toString("latin1").includes(code))).toBe(
        false,
      );
    }
  });

  it("accepts the code of the step before (a slow typist), not of two steps before", async () => {
    const slow = await signedIn("owner");
    const slowSecret = await enrol(slow.cookie);
    const late = await signedIn("owner");
    const lateSecret = await enrol(late.cookie);

    const previous = await post(CONFIRM, slow.cookie, {
      code: codeFor(slowSecret, clock.now(), -1),
    });
    const old = await post(CONFIRM, late.cookie, { code: codeFor(lateSecret, clock.now(), -2) });

    expect(previous.status).toBe(200);
    expect(old.status).toBe(422);
    expect((await totpRow(late.user))?.["confirmed_at"]).toBeNull();
  });

  it("refuses a wrong code, names the field, and stores nothing", async () => {
    const { user, cookie } = await signedIn("owner");
    const secret = await enrol(cookie);
    const right = codeFor(secret, clock.now());
    const wrong = right === "000000" ? "000001" : "000000";

    const response = await post(CONFIRM, cookie, { code: wrong });
    const body = response.body as { code: string; errors: { path: string }[] };

    expect(response.status).toBe(422);
    expect(body.code).toBe("VALIDATION_FAILED");
    expect(body.errors.map((error) => error.path)).toEqual(["code"]);
    expect((await totpRow(user))?.["confirmed_at"]).toBeNull();
    expect(await backupRows(user)).toHaveLength(0);
    expect(await reach(cookie)).toEqual({ status: 403, code: "SECOND_FACTOR_REQUIRED" });
  });

  it("does not count wrong codes: the right one still completes enrolment after many", async () => {
    const { cookie } = await signedIn("owner");
    const secret = await enrol(cookie);
    const right = codeFor(secret, clock.now());

    for (let count = 0; count < 12; count += 1) {
      await post(CONFIRM, cookie, { code: right === "111111" ? "222222" : "111111" });
    }

    expect((await post(CONFIRM, cookie, { code: right })).status).toBe(200);
  });

  it("is refused when no enrolment was started", async () => {
    const { user, cookie } = await signedIn("owner");

    const response = await post(CONFIRM, cookie, { code: "123456" });

    expect(response.status).toBe(422);
    expect(await totpRow(user)).toBeUndefined();
  });

  it("works once: a second confirmation changes nothing and issues no second set", async () => {
    const { user, cookie } = await signedIn("owner");
    const secret = await enrol(cookie);
    const code = codeFor(secret, clock.now());
    await post(CONFIRM, cookie, { code });
    const hashes = (await backupRows(user)).map((row) => row.code_hash.toString("hex")).sort();

    const again = await post(CONFIRM, cookie, { code });

    expect(again.status).toBe(422);
    expect((await backupRows(user)).map((row) => row.code_hash.toString("hex")).sort()).toEqual(
      hashes,
    );
  });

  it("sent twice at the same moment completes once, with one set of codes", async () => {
    const { user, cookie } = await signedIn("owner");
    const secret = await enrol(cookie);
    const code = codeFor(secret, clock.now());

    const responses = await Promise.all([
      post(CONFIRM, cookie, { code }),
      post(CONFIRM, cookie, { code }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 422]);
    expect(await backupRows(user)).toHaveLength(10);
  });

  it("uses up its code: the same code cannot then sign in (FR-AUTH-016)", async () => {
    const { user, cookie } = await signedIn("owner");
    const secret = await enrol(cookie);
    const code = codeFor(secret, clock.now());
    await post(CONFIRM, cookie, { code });
    const ip = newAddress();
    const pendingToken = await pendingTokenOf(server, {
      login: user.login,
      password: PASSWORD,
      ip,
    });

    const reused = await verifyCode(server, { pendingToken, code, ip });
    clock.advance(STEP_MS);
    const next = await verifyCode(server, { pendingToken, code: codeFor(secret, clock.now()), ip });

    expect(reused.status).toBe(409);
    expect((reused.body as { code: string }).code).toBe("CODE_ALREADY_USED");
    expect(next.status).toBe(200);
  });

  it("is refused for staff and without a session", async () => {
    const { cookie } = await signedIn("staff");

    expect((await post(CONFIRM, cookie, { code: "123456" })).status).toBe(403);
    expect((await server.http().post(CONFIRM).send({ code: "123456" })).status).toBe(401);
  });

  it.each([
    ["no code", {}],
    ["five digits", { code: "12345" }],
    ["letters", { code: "abcdef" }],
    ["a number", { code: 123456 }],
    ["an extra field", { code: "123456", confirmedAt: "2026-01-01" }],
  ])("refuses a body with %s", async (_name, body) => {
    const { user, cookie } = await signedIn("owner");
    await enrol(cookie);

    expect((await post(CONFIRM, cookie, body)).status).toBe(422);
    expect((await totpRow(user))?.["confirmed_at"]).toBeNull();
  });

  it("writes an audit entry that holds no secret and no code", async () => {
    const { user, cookie } = await signedIn("owner");
    const secret = await enrol(cookie);
    const code = codeFor(secret, clock.now());
    const response = await post(CONFIRM, cookie, { code });
    const { backupCodes } = response.body as { backupCodes: string[] };

    const audit = await database.query<Record<string, unknown>>(
      "select * from audit_log where entity_id = $1 and action = 'auth.totp_enrolled'",
      [user.id],
    );
    const text = JSON.stringify(audit.rows);

    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]?.["actor_id"]).toBe(user.id);
    expect(text).not.toContain(code);
    for (const backupCode of backupCodes) {
      expect(text).not.toContain(backupCode);
    }
  });
});

describe("what is never written down", () => {
  it("keeps the secret, the codes and the backup codes out of the log", async () => {
    const { cookie } = await signedIn("owner");
    const enrolled = await post(ENROL, cookie);
    const { secret } = enrolled.body as { secret: string };
    const code = codeFor(fromBase32(secret), clock.now());
    const confirmed = await post(CONFIRM, cookie, { code });
    const { backupCodes } = confirmed.body as { backupCodes: string[] };

    const log = server.logText();

    expect(log).not.toContain(secret);
    expect(log).not.toContain(`"${code}"`);
    for (const backupCode of backupCodes) {
      expect(log).not.toContain(backupCode);
    }
  });
});
