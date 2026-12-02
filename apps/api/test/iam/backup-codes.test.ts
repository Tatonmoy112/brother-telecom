import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { startApp } from "../support/app.js";
import { app as database } from "../support/database.js";
import {
  cookieOf,
  createEnrolledOwner,
  createUser,
  fakeHasher,
  newAddress,
  pendingTokenOf,
  signIn,
  signInOwner,
  verifyCode,
} from "../support/iam.js";
import type { EnrolledOwner } from "../support/iam.js";

// API-AUTH-16 (document 08 §6.2b; FR-AUTH-015): an Owner gets a new set of backup codes, which
// cancels the old set. The password is asked for again first.

const PASSWORD = "the green rickshaw waits";
const REGENERATE = "/api/v1/auth/totp/backup-codes";
const server = await startApp({ overrides: [[PASSWORD_HASHER, fakeHasher()]] });

const owner = async (): Promise<{ account: EnrolledOwner; cookie: string }> => {
  const account = await createEnrolledOwner({ passwordHash: `fake$${PASSWORD}` });
  const cookie = await signInOwner(server, account, { password: PASSWORD, now: new Date() });
  return { account, cookie };
};

const post = (path: string, cookie: string, body: object = {}) =>
  server.http().post(path).set("Cookie", cookie).send(body);

const reenter = (cookie: string) => post("/api/v1/auth/step-up", cookie, { password: PASSWORD });

const signsInWith = async (account: EnrolledOwner, code: string): Promise<number> => {
  const ip = newAddress();
  const pendingToken = await pendingTokenOf(server, {
    login: account.login,
    password: PASSWORD,
    ip,
  });
  return (await verifyCode(server, { pendingToken, code, ip })).status;
};

const stored = async (account: EnrolledOwner): Promise<string[]> => {
  const result = await database.query<{ code_hash: Buffer }>(
    "select code_hash from user_backup_codes where user_id = $1",
    [account.id],
  );
  return result.rows.map((row) => row.code_hash.toString("hex")).sort();
};

describe("POST /auth/totp/backup-codes (API-AUTH-16)", () => {
  it("asks for the password again first, and changes nothing until then", async () => {
    const { account, cookie } = await owner();
    const before = await stored(account);

    const response = await post(REGENERATE, cookie);

    expect(response.status).toBe(403);
    expect((response.body as { code: string }).code).toBe("STEP_UP_REQUIRED");
    expect(await stored(account)).toEqual(before);
  });

  it("returns ten new codes once: an old one no longer signs in, a new one does", async () => {
    const { account, cookie } = await owner();
    const before = await stored(account);
    await reenter(cookie);

    const response = await post(REGENERATE, cookie);
    const { backupCodes } = response.body as { backupCodes: string[] };

    expect(response.status).toBe(200);
    expect(backupCodes).toHaveLength(10);
    expect(new Set(backupCodes).size).toBe(10);
    expect(backupCodes.some((code) => account.backupCodes.includes(code))).toBe(false);
    const after = await stored(account);
    expect(after).toHaveLength(10);
    expect(after.some((hash) => before.includes(hash))).toBe(false);
    expect(await signsInWith(account, account.backupCodes[0] ?? "")).toBe(401);
    expect(await signsInWith(account, backupCodes[0] ?? "")).toBe(200);
  });

  it("gives a full set again after some were used", async () => {
    const { account, cookie } = await owner();
    await signsInWith(account, account.backupCodes[0] ?? "");
    await signsInWith(account, account.backupCodes[1] ?? "");
    await reenter(cookie);

    await post(REGENERATE, cookie);

    const unused = await database.query(
      "select 1 from user_backup_codes where user_id = $1 and used_at is null",
      [account.id],
    );
    expect(unused.rowCount).toBe(10);
  });

  it("writes an audit entry and keeps the codes out of it and out of the log", async () => {
    const { account, cookie } = await owner();
    await reenter(cookie);

    const response = await post(REGENERATE, cookie);
    const { backupCodes } = response.body as { backupCodes: string[] };

    const audit = await database.query<Record<string, unknown>>(
      "select * from audit_log where entity_id = $1 and action = 'auth.backup_codes_regenerated'",
      [account.id],
    );
    expect(audit.rows).toHaveLength(1);
    for (const code of backupCodes) {
      expect(JSON.stringify(audit.rows)).not.toContain(code);
      expect(server.logText()).not.toContain(code);
    }
  });

  it("is refused for staff, whatever they re-entered", async () => {
    const staff = await createUser({ passwordHash: `fake$${PASSWORD}` });
    const cookie = cookieOf(await signIn(server, { login: staff.login, password: PASSWORD }));
    await reenter(cookie);

    const response = await post(REGENERATE, cookie);

    expect(response.status).toBe(403);
    expect((response.body as { code: string }).code).toBe("FORBIDDEN");
  });

  it("is refused for an Owner who has not finished enrolment", async () => {
    const account = await createUser({ role: "owner", passwordHash: `fake$${PASSWORD}` });
    const cookie = cookieOf(await signIn(server, { login: account.login, password: PASSWORD }));

    const response = await post(REGENERATE, cookie);

    expect(response.status).toBe(403);
    expect((response.body as { code: string }).code).toBe("SECOND_FACTOR_REQUIRED");
  });

  it("sent twice at once leaves exactly one set of ten", async () => {
    const { account, cookie } = await owner();
    await reenter(cookie);

    const responses = await Promise.all([post(REGENERATE, cookie), post(REGENERATE, cookie)]);

    expect(responses.some((response) => response.status === 200)).toBe(true);
    expect(await stored(account)).toHaveLength(10);
  });

  it("is refused without a session", async () => {
    expect((await server.http().post(REGENERATE).send({})).status).toBe(401);
  });
});
