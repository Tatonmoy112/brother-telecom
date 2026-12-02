import { describe, expect, it } from "vitest";

import { AuditService } from "../../src/modules/audit/services/audit.service.js";
import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { recoverOwner, RecoveryRefused } from "../../src/modules/iam/recover-owner.js";
import { isCommonPassword } from "../../src/modules/iam/services/common-passwords.js";
import { createPasswordHasher } from "../../src/modules/iam/services/password-hasher.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { createDatabase } from "../../src/platform/db/database.js";
import { createIdGenerator } from "../../src/platform/db/id-generator.js";
import { startApp } from "../support/app.js";
import { app as database } from "../support/database.js";
import {
  cookieOf,
  createEnrolledOwner,
  createUser,
  fakeHasher,
  movableClock,
  newAddress,
  pendingTokenOf,
  signIn,
  signInOwner,
} from "../support/iam.js";
import type { EnrolledOwner } from "../support/iam.js";
import { openPool } from "../support/platform.js";
import { codeOf, PASSWORD } from "../support/users.js";

// The Owner recovery tool, `owner:recover` (SRS FR-AUTH-013; document 08 §6.2c, document 09 §2.1,
// SEC-11; TC-AUTH-23): for when no Owner can sign in. An operator runs it on the server. It gives
// one Owner a temporary password and clears the authenticator; it has no route in the application.

const HOUR = 3_600_000;
const clock = movableClock(new Date().toISOString());
const hasher = fakeHasher();
const server = await startApp({
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, hasher],
  ],
});
const newId = createIdGenerator(clock);
const parts = {
  database: createDatabase(openPool({ max: 3 })),
  clock,
  newId,
  hasher,
  audit: new AuditService(newId),
};
const passwordHash = `fake$${PASSWORD}`;
const OPERATOR = "Invented Operator";

type Row = Record<string, unknown>;

const userRow = async (id: string): Promise<Row> => {
  const result = await database.query<Row>("select * from users where id = $1", [id]);
  return result.rows[0] ?? {};
};

const count = async (table: string, userId: string): Promise<number> => {
  const result = await database.query(`select 1 from ${table} where user_id = $1`, [userId]);
  return result.rowCount ?? 0;
};

const auditOf = async (userId: string): Promise<Row[]> => {
  const result = await database.query<Row>(
    "select actor_id, action, entity_type, reference, reason, before, after, request_id from audit_log where entity_id = $1 and action = 'auth.owner_recovered'",
    [userId],
  );
  return result.rows;
};

const refusalOf = async (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => "recovered",
    (error: unknown) =>
      error instanceof RecoveryRefused ? error.reason : `other: ${String(error)}`,
  );

/** Everything the tool must leave alone when it refuses. */
const stateOf = async (owner: EnrolledOwner): Promise<unknown> => ({
  user: await userRow(owner.id),
  totp: await count("user_totp", owner.id),
  backupCodes: await count("user_backup_codes", owner.id),
  sessions: await count("sessions", owner.id),
});

describe("recoverOwner (TC-AUTH-23)", () => {
  it("gives the Owner a temporary password that signs in and must be changed", async () => {
    const owner = await createEnrolledOwner({ passwordHash });

    const recovered = await recoverOwner(parts, { login: owner.login, operator: OPERATOR });

    expect(recovered.userId).toBe(owner.id);
    const row = await userRow(owner.id);
    expect(row).toMatchObject({
      password_hash: `fake$${recovered.temporaryPassword}`,
      must_change_password: true,
      is_active: true,
      role: "owner",
      updated_by: null,
    });
    expect((row["temp_password_expires_at"] as Date).getTime()).toBe(
      clock.now().getTime() + 72 * HOUR,
    );
    const first = await signIn(server, {
      login: owner.login,
      password: recovered.temporaryPassword,
    });
    expect(first.status).toBe(200);
    expect((first.body as { user: Row }).user["mustChangePassword"]).toBe(true);
    expect((await signIn(server, { login: owner.login, password: PASSWORD })).status).toBe(401);
  });

  it("clears the authenticator, a pending one, the backup codes, waiting sign-ins and sessions", async () => {
    const owner = await createEnrolledOwner({ passwordHash });
    const cookie = await signInOwner(server, owner, { password: PASSWORD, now: clock.now() });
    await database.query(
      "update user_totp set pending_secret_encrypted = secret_encrypted, pending_created_at = now() where user_id = $1",
      [owner.id],
    );
    await pendingTokenOf(server, { login: owner.login, password: PASSWORD, ip: newAddress() });

    await recoverOwner(parts, { login: owner.login, operator: OPERATOR });

    for (const table of ["user_totp", "user_backup_codes", "login_challenges", "sessions"]) {
      expect(await count(table, owner.id), table).toBe(0);
    }
    expect((await server.http().get("/api/v1/auth/me").set("Cookie", cookie)).status).toBe(401);
  });

  it("makes the Owner set up an authenticator again after the password change", async () => {
    const owner = await createEnrolledOwner({ passwordHash });
    const { temporaryPassword } = await recoverOwner(parts, {
      login: owner.login,
      operator: OPERATOR,
    });
    const first = await signIn(server, { login: owner.login, password: temporaryPassword });

    const changed = await server
      .http()
      .post("/api/v1/auth/password")
      .set("Cookie", cookieOf(first))
      .send({ currentPassword: temporaryPassword, newPassword: "my-own-new-Password-7" });
    const sessions = await server
      .http()
      .get("/api/v1/auth/sessions")
      .set("Cookie", cookieOf(changed));

    expect(first.body).not.toHaveProperty("codeRequired");
    expect(changed.status).toBe(200);
    expect(codeOf(sessions)).toBe("SECOND_FACTOR_REQUIRED");
  });

  it("stops working after 72 hours", async () => {
    const early = await createEnrolledOwner({ passwordHash });
    const late = await createEnrolledOwner({ passwordHash });
    const first = await recoverOwner(parts, { login: early.login, operator: OPERATOR });
    const second = await recoverOwner(parts, { login: late.login, operator: OPERATOR });

    clock.advance(72 * HOUR - 1000);
    const inTime = await signIn(server, { login: early.login, password: first.temporaryPassword });
    clock.advance(1000);
    const tooLate = await signIn(server, { login: late.login, password: second.temporaryPassword });

    expect(inTime.status).toBe(200);
    expect(tooLate.status).toBe(401);
  });

  it("finds the Owner whatever the letter case of the login name", async () => {
    const owner = await createEnrolledOwner({ passwordHash });

    const recovered = await recoverOwner(parts, {
      login: `  ${owner.login.toUpperCase()} `,
      operator: OPERATOR,
    });

    expect(recovered.userId).toBe(owner.id);
  });

  it("recovers an Owner who never set up an authenticator", async () => {
    const owner = await createUser({ passwordHash, role: "owner" });

    const recovered = await recoverOwner(parts, { login: owner.login, operator: OPERATOR });

    expect((await userRow(owner.id))["password_hash"]).toBe(`fake$${recovered.temporaryPassword}`);
  });
});

describe("recoverOwner: the audit entry", () => {
  it("has no actor and names the operator as the reason", async () => {
    const owner = await createEnrolledOwner({ passwordHash });

    await recoverOwner(parts, { login: owner.login, operator: `  ${OPERATOR} ` });

    const audit = await auditOf(owner.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actor_id: null,
      action: "auth.owner_recovered",
      entity_type: "user",
      reference: owner.login,
      reason: OPERATOR,
      before: null,
      after: null,
    });
    expect(String(audit[0]?.["request_id"])).toMatch(/^recover-/);
  });

  it("holds the password nowhere", async () => {
    const owner = await createEnrolledOwner({ passwordHash });

    const { temporaryPassword } = await recoverOwner(parts, {
      login: owner.login,
      operator: OPERATOR,
    });

    expect(JSON.stringify(await auditOf(owner.id))).not.toContain(temporaryPassword);
    expect(server.logText()).not.toContain(temporaryPassword);
  });

  it("changes nothing when the audit entry cannot be written", async () => {
    const owner = await createEnrolledOwner({ passwordHash });
    const before = await stateOf(owner);
    const broken = {
      ...parts,
      audit: {
        record: () => Promise.reject(new Error("the audit log is not reachable")),
      } as unknown as AuditService,
    };

    const outcome = await refusalOf(
      recoverOwner(broken, { login: owner.login, operator: OPERATOR }),
    );

    expect(outcome).toContain("the audit log is not reachable");
    expect(await stateOf(owner)).toEqual(before);
  });
});

describe("recoverOwner: what it refuses", () => {
  it.each([
    ["a staff account", { role: "staff" as const }],
    ["an Owner who is switched off", { role: "owner" as const, isActive: false }],
  ])("refuses %s and changes nothing", async (_name, kind) => {
    const user = await createUser({ passwordHash, ...kind });
    const before = await userRow(user.id);

    const outcome = await refusalOf(recoverOwner(parts, { login: user.login, operator: OPERATOR }));

    expect(outcome).toBe("not_an_active_owner");
    expect(await userRow(user.id)).toEqual(before);
    expect(await auditOf(user.id)).toEqual([]);
  });

  it.each(["no.such.login.anywhere", "", "   ", "two words", "x".repeat(300)])(
    "refuses the login name %j the same way",
    async (login) => {
      expect(await refusalOf(recoverOwner(parts, { login, operator: OPERATOR }))).toBe(
        "not_an_active_owner",
      );
    },
  );

  it.each(["", "   ", "o".repeat(81)])("refuses the operator name %j", async (operator) => {
    const owner = await createEnrolledOwner({ passwordHash });
    const before = await stateOf(owner);

    const outcome = await refusalOf(recoverOwner(parts, { login: owner.login, operator }));

    expect(outcome).toBe("operator_required");
    expect(await stateOf(owner)).toEqual(before);
  });
});

describe("recoverOwner: the password it makes", () => {
  it("is 20 characters a person can read off a terminal, and passes the password rule", async () => {
    const owner = await createEnrolledOwner({ passwordHash });

    const { temporaryPassword } = await recoverOwner(parts, {
      login: owner.login,
      operator: OPERATOR,
    });

    expect(temporaryPassword).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{20}$/);
    expect(isCommonPassword(temporaryPassword)).toBe(false);
  });

  it("is different on every run", async () => {
    const owner = await createEnrolledOwner({ passwordHash });
    const made = new Set<string>();
    for (let run = 0; run < 5; run += 1) {
      made.add(
        (await recoverOwner(parts, { login: owner.login, operator: OPERATOR })).temporaryPassword,
      );
    }

    expect(made.size).toBe(5);
    expect(await auditOf(owner.id)).toHaveLength(5);
  });

  it("is stored only as an argon2id hash with the real hasher", async () => {
    const real = createPasswordHasher();
    const owner = await createEnrolledOwner({ passwordHash });

    const { temporaryPassword } = await recoverOwner(
      { ...parts, hasher: real },
      { login: owner.login, operator: OPERATOR },
    );

    const stored = String((await userRow(owner.id))["password_hash"]);
    expect(stored).toMatch(/^\$argon2id\$/);
    expect(stored).not.toContain(temporaryPassword);
    expect(await real.verify(stored, temporaryPassword)).toBe(true);
  });

  it("run twice at once succeeds twice, and exactly one of the two passwords is the one in force", async () => {
    const owner = await createEnrolledOwner({ passwordHash });

    const [first, second] = await Promise.all([
      recoverOwner(parts, { login: owner.login, operator: OPERATOR }),
      recoverOwner(parts, { login: owner.login, operator: OPERATOR }),
    ]);

    const stored = (await userRow(owner.id))["password_hash"];
    expect([`fake$${first.temporaryPassword}`, `fake$${second.temporaryPassword}`]).toContain(
      stored,
    );
    expect(first.temporaryPassword).not.toBe(second.temporaryPassword);
  });
});
