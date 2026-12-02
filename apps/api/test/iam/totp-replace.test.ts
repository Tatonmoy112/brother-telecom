import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { openSecret } from "../../src/modules/iam/services/secret-box.js";
import { fromBase32, stepAt } from "../../src/modules/iam/services/totp.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { startApp, testEnv } from "../support/app.js";
import { app as database } from "../support/database.js";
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
import type { EnrolledOwner } from "../support/iam.js";
import { codeOf, fieldsOf, PASSWORD, userRoutes } from "../support/users.js";

// Replacing one's own authenticator: a new phone (SRS FR-AUTH-024; document 08 §6.2b, document 09
// §2.3; TC-AUTH-30). The password alone is never enough, the old authenticator works until the new
// one is confirmed, and confirming it issues a new set of backup codes.

const ENROL = "/api/v1/auth/totp/enrol";
const CONFIRM = "/api/v1/auth/totp/confirm";
const ME = "/api/v1/auth/me";
const STEP_MS = 30_000;

const clock = movableClock(new Date().toISOString());
const server = await startApp({
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, fakeHasher()],
  ],
});
const passwordHash = `fake$${PASSWORD}`;
const currentPassword = PASSWORD;

/** The code the app shows half a minute later: one that has not been used yet. */
const nextCode = (secret: Buffer): string => {
  clock.advance(STEP_MS);
  return codeFor(secret, clock.now());
};

type Signed = { readonly owner: EnrolledOwner; readonly cookie: string };

const signedIn = async (): Promise<Signed> => {
  const owner = await createEnrolledOwner({ passwordHash });
  const cookie = await signInOwner(server, owner, { password: PASSWORD, now: clock.now() });
  return { owner, cookie };
};

const post = (path: string, cookie: string, body: object = {}) =>
  server.http().post(path).set("Cookie", cookie).send(body);

/** Starts a replacement with the password and a fresh code of the old app; gives the new secret. */
const start = async ({ owner, cookie }: Signed): Promise<Buffer> => {
  const response = await post(ENROL, cookie, { currentPassword, code: nextCode(owner.secret) });
  expect(response.status).toBe(200);
  return fromBase32((response.body as { secret: string }).secret);
};

type Row = Record<string, unknown>;

const totpRow = async (userId: string): Promise<Row | undefined> => {
  const result = await database.query<Row>("select * from user_totp where user_id = $1", [userId]);
  return result.rows[0];
};

const failuresOf = async (userId: string): Promise<unknown[]> => {
  const result = await database.query<{ step_up_failures: number }>(
    "select step_up_failures from sessions where user_id = $1",
    [userId],
  );
  return result.rows.map((row) => row.step_up_failures);
};

const backupCount = async (userId: string): Promise<number> => {
  const result = await database.query("select 1 from user_backup_codes where user_id = $1", [
    userId,
  ]);
  return result.rowCount ?? 0;
};

/** The status of a whole sign-in of this Owner with the code given at the second step. */
const signInWith = async (owner: EnrolledOwner, code: string): Promise<number> => {
  const ip = newAddress();
  const pendingToken = await pendingTokenOf(server, { login: owner.login, password: PASSWORD, ip });
  return (await verifyCode(server, { pendingToken, code, ip })).status;
};

const me = async (cookie: string): Promise<number> =>
  (await server.http().get(ME).set("Cookie", cookie)).status;

const key = testEnv()["TOTP_ENCRYPTION_KEY"] ?? "";

describe("starting a replacement: POST /auth/totp/enrol with a confirmed authenticator (TC-AUTH-30)", () => {
  it("gives a new secret for the password and a current code, and keeps the old one in force", async () => {
    const signed = await signedIn();
    const before = await totpRow(signed.owner.id);

    const response = await post(ENROL, signed.cookie, {
      currentPassword,
      code: nextCode(signed.owner.secret),
    });

    expect(response.status).toBe(200);
    const body = response.body as { secret: string; otpauthUri: string };
    const fresh = fromBase32(body.secret);
    expect(fresh.equals(signed.owner.secret)).toBe(false);
    expect(body.otpauthUri).toContain(body.secret);
    const row = await totpRow(signed.owner.id);
    expect(row).toMatchObject({
      secret_encrypted: before?.["secret_encrypted"],
      confirmed_at: before?.["confirmed_at"],
    });
    expect(
      openSecret(key, signed.owner.id, row?.["pending_secret_encrypted"] as Buffer).equals(fresh),
    ).toBe(true);
    expect((row?.["pending_created_at"] as Date).getTime()).toBe(clock.now().getTime());
  });

  it.each([
    ["the password alone", { currentPassword }, ["code"]],
    ["a code alone", { code: "CODE" }, ["currentPassword"]],
    ["nothing", {}, ["currentPassword", "code"]],
  ])("is refused with %s", async (_name, given, fields) => {
    const signed = await signedIn();
    const body = "code" in given ? { ...given, code: nextCode(signed.owner.secret) } : { ...given };

    const response = await post(ENROL, signed.cookie, body);

    expect(response.status).toBe(422);
    expect(fieldsOf(response).sort()).toEqual([...fields].sort());
    expect((await totpRow(signed.owner.id))?.["pending_secret_encrypted"]).toBeNull();
  });

  it("refuses a wrong password on its field and counts it", async () => {
    const signed = await signedIn();

    const response = await post(ENROL, signed.cookie, {
      currentPassword: "not the password",
      code: nextCode(signed.owner.secret),
    });

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual(["currentPassword"]);
    expect(await failuresOf(signed.owner.id)).toEqual([1]);
    expect((await totpRow(signed.owner.id))?.["pending_secret_encrypted"]).toBeNull();
  });

  it("refuses a wrong code on its field and counts it", async () => {
    const signed = await signedIn();

    const response = await post(ENROL, signed.cookie, { currentPassword, code: "000000" });

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual(["code"]);
    expect(await failuresOf(signed.owner.id)).toEqual([1]);
    expect((await totpRow(signed.owner.id))?.["pending_secret_encrypted"]).toBeNull();
  });

  it("does not take a wrong code's price off the right password that came with it", async () => {
    const signed = await signedIn();
    const wrong = () => post(ENROL, signed.cookie, { currentPassword, code: "000000" });

    await wrong();
    await wrong();
    await wrong();

    expect(await failuresOf(signed.owner.id)).toEqual([3]);
    await start(signed);
    expect(await failuresOf(signed.owner.id)).toEqual([0]);
  });

  it("ends the session at the fifth wrong code, however right the password", async () => {
    const signed = await signedIn();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await post(ENROL, signed.cookie, { currentPassword, code: "000000" });
      statuses.push(response.status);
    }

    expect(statuses).toEqual([422, 422, 422, 422, 401]);
    expect(await me(signed.cookie)).toBe(401);
    expect((await totpRow(signed.owner.id))?.["pending_secret_encrypted"]).toBeNull();
  });

  it("counts wrong passwords and wrong codes together", async () => {
    const signed = await signedIn();
    const attempt = (body: object) => post(ENROL, signed.cookie, body);

    await attempt({ currentPassword: "wrong", code: "000000" });
    await attempt({ currentPassword, code: "000000" });
    await attempt({ currentPassword: "wrong", code: nextCode(signed.owner.secret) });
    await attempt({ currentPassword, code: "NOT-A-BACKUP-CODE" });
    const fifth = await attempt({ currentPassword, code: "000000" });

    expect(fifth.status).toBe(401);
    expect(codeOf(fifth)).toBe("AUTH_REQUIRED");
  });

  it("accepts a code once: the same code cannot start a second replacement", async () => {
    const signed = await signedIn();
    const code = nextCode(signed.owner.secret);

    const first = await post(ENROL, signed.cookie, { currentPassword, code });
    const second = await post(ENROL, signed.cookie, { currentPassword, code });

    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(codeOf(second)).toBe("CODE_ALREADY_USED");
    expect(await failuresOf(signed.owner.id)).toEqual([0]);
  });

  it("accepts the code of the step before and after, and none further away", async () => {
    const tried: [number, number][] = [];
    for (const stepsAway of [-1, 1, -2, 2]) {
      const signed = await signedIn();
      // Two steps on, so that neither neighbour is the step the sign-in used.
      clock.advance(2 * STEP_MS);
      const response = await post(ENROL, signed.cookie, {
        currentPassword,
        code: codeFor(signed.owner.secret, clock.now(), stepsAway),
      });
      tried.push([stepsAway, response.status]);
    }

    expect(tried).toEqual([
      [-1, 200],
      [1, 200],
      [-2, 422],
      [2, 422],
    ]);
  });

  it("accepts a backup code in place of the app's code, and spends it", async () => {
    const signed = await signedIn();
    const backupCode = signed.owner.backupCodes[0] ?? "";

    const response = await post(ENROL, signed.cookie, {
      currentPassword,
      code: backupCode.toLowerCase(),
    });
    const again = await post(ENROL, signed.cookie, { currentPassword, code: backupCode });

    expect(response.status).toBe(200);
    expect(again.status).toBe(422);
    expect(fieldsOf(again)).toEqual(["code"]);
    expect(await signInWith(signed.owner, backupCode)).toBe(401);
    expect(await signInWith(signed.owner, signed.owner.backupCodes[1] ?? "")).toBe(200);
  });

  it("is refused to staff", async () => {
    const staff = await createUser({ passwordHash });
    const cookie = cookieOf(await signIn(server, { login: staff.login, password: PASSWORD }));

    const response = await post(ENROL, cookie, { currentPassword, code: "123456" });

    expect(response.status).toBe(403);
  });

  it("writes the new secret to no log and no audit entry", async () => {
    const signed = await signedIn();
    const audited = async (): Promise<number> =>
      (await database.query("select 1 from audit_log where entity_id = $1", [signed.owner.id]))
        .rowCount ?? 0;
    const before = await audited();

    const response = await post(ENROL, signed.cookie, {
      currentPassword,
      code: nextCode(signed.owner.secret),
    });

    expect(server.logText()).not.toContain((response.body as { secret: string }).secret);
    expect(server.logText()).not.toContain(PASSWORD);
    expect(await audited()).toBe(before);
  });
});

describe("while a replacement is under way", () => {
  it("the old authenticator and the old backup codes still sign in, the new app does not", async () => {
    const signed = await signedIn();
    const fresh = await start(signed);

    expect(await signInWith(signed.owner, nextCode(fresh))).toBe(401);
    expect(await signInWith(signed.owner, nextCode(signed.owner.secret))).toBe(200);
    expect(await signInWith(signed.owner, signed.owner.backupCodes[3] ?? "")).toBe(200);
  });

  it("the Owner still counts as having an authenticator", async () => {
    const signed = await signedIn();
    await start(signed);

    const sessions = await server.http().get("/api/v1/auth/sessions").set("Cookie", signed.cookie);

    expect(sessions.status).toBe(200);
  });

  it("starting again replaces the pending secret: only the last one can be confirmed", async () => {
    const signed = await signedIn();
    const first = await start(signed);
    const second = await start(signed);

    const withFirst = await post(CONFIRM, signed.cookie, { code: nextCode(first) });
    const withSecond = await post(CONFIRM, signed.cookie, { code: codeFor(second, clock.now()) });

    expect(withFirst.status).toBe(422);
    expect(withSecond.status).toBe(200);
  });

  it("backup codes can still be regenerated, and the replacement goes on", async () => {
    const signed = await signedIn();
    const fresh = await start(signed);

    const regenerated = await post("/api/v1/auth/totp/backup-codes", signed.cookie);

    expect(regenerated.status).toBe(200);
    expect((await post(CONFIRM, signed.cookie, { code: nextCode(fresh) })).status).toBe(200);
  });

  it("a reset by another Owner clears both secrets", async () => {
    const signed = await signedIn();
    await start(signed);
    const other = await signedIn();

    const reset = await userRoutes(server, other.cookie).resetTotp(signed.owner.id, {
      currentPassword,
    });

    expect(reset.status).toBe(204);
    expect(await totpRow(signed.owner.id)).toBeUndefined();
  });
});

describe("finishing a replacement: POST /auth/totp/confirm (TC-AUTH-30)", () => {
  it("makes the new app the authenticator and issues ten new backup codes", async () => {
    const signed = await signedIn();
    const fresh = await start(signed);
    const code = nextCode(fresh);

    const response = await post(CONFIRM, signed.cookie, { code });

    expect(response.status).toBe(200);
    const backupCodes = (response.body as { backupCodes: string[] }).backupCodes;
    expect(new Set(backupCodes).size).toBe(10);
    const row = await totpRow(signed.owner.id);
    expect(
      openSecret(key, signed.owner.id, row?.["secret_encrypted"] as Buffer).equals(fresh),
    ).toBe(true);
    expect(row).toMatchObject({
      pending_secret_encrypted: null,
      pending_created_at: null,
      last_used_step: stepAt(clock.now()),
    });
    expect((row?.["confirmed_at"] as Date).getTime()).toBe(clock.now().getTime());
    expect(await backupCount(signed.owner.id)).toBe(10);
  });

  it("from then on the new app signs in and the old one does not", async () => {
    const signed = await signedIn();
    const fresh = await start(signed);
    await post(CONFIRM, signed.cookie, { code: nextCode(fresh) });

    expect(await signInWith(signed.owner, nextCode(signed.owner.secret))).toBe(401);
    expect(await signInWith(signed.owner, nextCode(fresh))).toBe(200);
  });

  it("cancels the old backup codes; a new one signs in", async () => {
    const signed = await signedIn();
    const fresh = await start(signed);
    const response = await post(CONFIRM, signed.cookie, { code: nextCode(fresh) });
    const backupCodes = (response.body as { backupCodes: string[] }).backupCodes;

    expect(await signInWith(signed.owner, signed.owner.backupCodes[5] ?? "")).toBe(401);
    expect(await signInWith(signed.owner, backupCodes[0] ?? "")).toBe(200);
  });

  it("is not done by a code of the old app", async () => {
    const signed = await signedIn();
    await start(signed);
    const before = await totpRow(signed.owner.id);

    const response = await post(CONFIRM, signed.cookie, { code: nextCode(signed.owner.secret) });

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual(["code"]);
    expect(await totpRow(signed.owner.id)).toEqual(before);
    expect(await signInWith(signed.owner, nextCode(signed.owner.secret))).toBe(200);
  });

  it("uses up the confirming code: it cannot then sign in", async () => {
    const signed = await signedIn();
    const fresh = await start(signed);
    const code = nextCode(fresh);
    await post(CONFIRM, signed.cookie, { code });
    const ip = newAddress();
    const pendingToken = await pendingTokenOf(server, {
      login: signed.owner.login,
      password: PASSWORD,
      ip,
    });

    const verify = await verifyCode(server, { pendingToken, code, ip });

    expect(verify.status).toBe(409);
    expect(codeOf(verify)).toBe("CODE_ALREADY_USED");
  });

  it("sent twice at once confirms once and leaves one set of backup codes", async () => {
    const signed = await signedIn();
    const fresh = await start(signed);
    const code = nextCode(fresh);

    const responses = await Promise.all([
      post(CONFIRM, signed.cookie, { code }),
      post(CONFIRM, signed.cookie, { code }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 422]);
    expect(await backupCount(signed.owner.id)).toBe(10);
  });

  it("ends the Owner's other sessions and keeps this one", async () => {
    const signed = await signedIn();
    clock.advance(STEP_MS);
    const elsewhere = await signInOwner(server, signed.owner, {
      password: PASSWORD,
      now: clock.now(),
    });
    const fresh = await start(signed);

    await post(CONFIRM, signed.cookie, { code: nextCode(fresh) });

    expect(await me(elsewhere)).toBe(401);
    expect(await me(signed.cookie)).toBe(200);
  });

  it("is refused when no replacement was started", async () => {
    const signed = await signedIn();
    const before = await totpRow(signed.owner.id);

    const response = await post(CONFIRM, signed.cookie, { code: nextCode(signed.owner.secret) });

    expect(response.status).toBe(422);
    expect(await totpRow(signed.owner.id)).toEqual(before);
    expect(await backupCount(signed.owner.id)).toBe(10);
  });

  it("is audited as a replacement, with no secret and no code", async () => {
    const signed = await signedIn();
    const fresh = await start(signed);
    const response = await post(CONFIRM, signed.cookie, { code: nextCode(fresh) });

    const audit = await database.query<Row>(
      "select actor_id, action, reference, before, after from audit_log where entity_id = $1 and action like 'auth.totp%'",
      [signed.owner.id],
    );

    expect(audit.rows).toEqual([
      {
        actor_id: signed.owner.id,
        action: "auth.totp_replaced",
        reference: signed.owner.login,
        before: null,
        after: null,
      },
    ]);
    for (const backupCode of (response.body as { backupCodes: string[] }).backupCodes) {
      expect(server.logText()).not.toContain(backupCode);
    }
  });
});
