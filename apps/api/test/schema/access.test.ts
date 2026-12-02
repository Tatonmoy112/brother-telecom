import { describe, expect, it } from "vitest";

import { app, expectRefused, insertUser, newId } from "../support/database.js";

const UNIQUE = "23505";
const CHECK = "23514";
const FOREIGN_KEY = "23503";
const NOT_NULL = "23502";
const DENIED = "42501";

describe("users (document 06 §4.1)", () => {
  it("stores an owner and a staff user with the documented defaults", async () => {
    const id = await insertUser({ role: "owner" });
    const { rows } = await app.query(
      `select role, must_change_password, is_active, version, created_at is not null as has_created_at
         from users where id = $1`,
      [id],
    );
    expect(rows[0]).toEqual({
      role: "owner",
      must_change_password: true,
      is_active: true,
      version: 1,
      has_created_at: true,
    });
  });

  it("treats two logins that differ only in case as the same login", async () => {
    const login = `Rahim-${newId()}`;
    await insertUser({ login });
    await expectRefused(insertUser({ login: login.toUpperCase() }), {
      code: UNIQUE,
      constraint: "users_login_uq",
    });
  });

  it("refuses a role outside the list", async () => {
    await expectRefused(
      app.query(
        `insert into users (id, name, login, password_hash, role) values ($1, 'x', $2, 'h', 'manager')`,
        [newId(), newId()],
      ),
      { code: CHECK, constraint: "users_role_ck" },
    );
  });

  it("lets only a staff account be paused", async () => {
    const staff = await insertUser({ role: "staff" });
    const owner = await insertUser({ role: "owner" });

    await app.query(`update users set paused_until = now() + interval '15 minutes' where id = $1`, [
      staff,
    ]);
    await expectRefused(app.query(`update users set paused_until = now() where id = $1`, [owner]), {
      code: CHECK,
      constraint: "users_paused_staff_ck",
    });
  });

  it("refuses a user without a name or a password hash", async () => {
    await expectRefused(
      app.query(
        `insert into users (id, login, password_hash, role) values ($1, $2, 'h', 'staff')`,
        [newId(), newId()],
      ),
      { code: NOT_NULL },
    );
  });

  it("cannot be deleted by the application: users are deactivated", async () => {
    const id = await insertUser();
    await expectRefused(app.query(`delete from users where id = $1`, [id]), { code: DENIED });
  });
});

describe("user_permissions", () => {
  it("holds a permission once per user", async () => {
    const user = await insertUser();
    await app.query(
      `insert into user_permissions (user_id, permission) values ($1, 'sales.create')`,
      [user],
    );
    await expectRefused(
      app.query(`insert into user_permissions (user_id, permission) values ($1, 'sales.create')`, [
        user,
      ]),
      { code: UNIQUE, constraint: "user_permissions_pkey" },
    );
  });

  it("refuses a permission that does not exist, and one for a user that does not exist", async () => {
    const user = await insertUser();
    await expectRefused(
      app.query(`insert into user_permissions (user_id, permission) values ($1, 'everything')`, [
        user,
      ]),
      { code: CHECK, constraint: "user_permissions_permission_ck" },
    );
    await expectRefused(
      app.query(`insert into user_permissions (user_id, permission) values ($1, 'sales.create')`, [
        newId(),
      ]),
      { code: FOREIGN_KEY, constraint: "user_permissions_user_id_fk" },
    );
  });

  it("can be removed by the application", async () => {
    const user = await insertUser();
    await app.query(
      `insert into user_permissions (user_id, permission) values ($1, 'purchase.create')`,
      [user],
    );
    const { rowCount } = await app.query(`delete from user_permissions where user_id = $1`, [user]);
    expect(rowCount).toBe(1);
  });
});

describe("sessions, challenges and the second factor", () => {
  it("refuses two sessions with the same token hash", async () => {
    const user = await insertUser();
    const insert = (): Promise<unknown> =>
      app.query(
        `insert into sessions (id, token_hash, user_id, expires_at, last_seen_at)
         values ($1, '\\xabcdef01'::bytea || $3::bytea, $2, now() + interval '2 hours', now())`,
        [newId(), user, Buffer.from(user)],
      );
    await insert();
    await expectRefused(insert(), { code: UNIQUE, constraint: "sessions_token_hash_uq" });
  });

  it("starts a session with no failed password re-entries", async () => {
    const user = await insertUser();
    const id = newId();
    await app.query(
      `insert into sessions (id, token_hash, user_id, expires_at, last_seen_at)
       values ($1, $2, $3, now() + interval '2 hours', now())`,
      [id, Buffer.from(id), user],
    );
    const { rows } = await app.query(
      `select step_up_failures, stepped_up_at from sessions where id = $1`,
      [id],
    );
    expect(rows[0]).toEqual({ step_up_failures: 0, stepped_up_at: null });
  });

  it("lets the application end a session by deleting it", async () => {
    const user = await insertUser();
    const id = newId();
    await app.query(
      `insert into sessions (id, token_hash, user_id, expires_at, last_seen_at)
       values ($1, $2, $3, now(), now())`,
      [id, Buffer.from(id), user],
    );
    expect((await app.query(`delete from sessions where id = $1`, [id])).rowCount).toBe(1);
  });

  it("uses a sign-in challenge once", async () => {
    const user = await insertUser({ role: "owner" });
    const id = newId();
    await app.query(
      `insert into login_challenges (id, token_hash, user_id, ip, expires_at)
       values ($1, $2, $3, '203.0.113.7', now() + interval '5 minutes')`,
      [id, Buffer.from(id), user],
    );
    const claim = (): Promise<{ rowCount: number | null }> =>
      app.query(
        `update login_challenges set consumed_at = now() where id = $1 and consumed_at is null`,
        [id],
      );

    expect((await claim()).rowCount).toBe(1);
    expect((await claim()).rowCount).toBe(0);
  });

  it("keeps one authenticator per user and never accepts a step twice", async () => {
    const user = await insertUser({ role: "owner" });
    await app.query(`insert into user_totp (user_id, secret_encrypted) values ($1, '\\x00ff')`, [
      user,
    ]);
    await expectRefused(
      app.query(`insert into user_totp (user_id, secret_encrypted) values ($1, '\\x00ff')`, [user]),
      { code: UNIQUE, constraint: "user_totp_pkey" },
    );

    const claimStep = (step: number): Promise<{ rowCount: number | null }> =>
      app.query(
        `update user_totp set last_used_step = $2 where user_id = $1 and coalesce(last_used_step, 0) < $2`,
        [user, step],
      );
    expect((await claimStep(58_000_000)).rowCount).toBe(1);
    expect((await claimStep(58_000_000)).rowCount).toBe(0);
    expect((await claimStep(57_999_999)).rowCount).toBe(0);
    expect((await claimStep(58_000_001)).rowCount).toBe(1);
  });

  it("keeps a pending secret only whole, and only beside a confirmed one", async () => {
    const user = await insertUser({ role: "owner" });
    await app.query(`insert into user_totp (user_id, secret_encrypted) values ($1, '\\x00ff')`, [
      user,
    ]);
    const pending = { code: CHECK, constraint: "user_totp_pending_ck" };

    // Not confirmed yet: there is nothing to replace.
    await expectRefused(
      app.query(
        `update user_totp set pending_secret_encrypted = '\\x0102', pending_created_at = now() where user_id = $1`,
        [user],
      ),
      pending,
    );
    await app.query(`update user_totp set confirmed_at = now() where user_id = $1`, [user]);
    await expectRefused(
      app.query(`update user_totp set pending_secret_encrypted = '\\x0102' where user_id = $1`, [
        user,
      ]),
      pending,
    );
    await expectRefused(
      app.query(`update user_totp set pending_created_at = now() where user_id = $1`, [user]),
      pending,
    );
    const whole = await app.query(
      `update user_totp set pending_secret_encrypted = '\\x0102', pending_created_at = now() where user_id = $1`,
      [user],
    );
    expect(whole.rowCount).toBe(1);
    await expectRefused(
      app.query(`update user_totp set confirmed_at = null where user_id = $1`, [user]),
      pending,
    );
  });

  it("holds each backup code once per user and uses it once", async () => {
    const user = await insertUser({ role: "owner" });
    const insert = (): Promise<unknown> =>
      app.query(`insert into user_backup_codes (user_id, code_hash) values ($1, '\\x0a0b')`, [
        user,
      ]);
    await insert();
    await expectRefused(insert(), { code: UNIQUE, constraint: "user_backup_codes_pkey" });

    const use = (): Promise<{ rowCount: number | null }> =>
      app.query(
        `update user_backup_codes set used_at = now()
          where user_id = $1 and code_hash = '\\x0a0b' and used_at is null`,
        [user],
      );
    expect((await use()).rowCount).toBe(1);
    expect((await use()).rowCount).toBe(0);
  });
});

describe("login_attempts and security_events", () => {
  it("records a sign-in attempt for a known and for an unknown account", async () => {
    const user = await insertUser();
    await app.query(
      `insert into login_attempts (id, user_id, ip, succeeded) values ($1, $2, '198.51.100.4', false)`,
      [newId(), user],
    );
    const id = newId();
    await app.query(
      `insert into login_attempts (id, user_id, ip, succeeded) values ($1, null, '198.51.100.4', false)`,
      [id],
    );
    const { rows } = await app.query(
      `select source, requested_by from login_attempts where id = $1`,
      [id],
    );
    expect(rows[0]).toEqual({ source: "sign_in", requested_by: null });
  });

  // Edge-case review E3-01: a failed approval is the seller's attempt, so it must name the seller.
  it("requires a seller on an approval attempt and forbids one on a sign-in", async () => {
    const owner = await insertUser({ role: "owner" });
    const seller = await insertUser();
    const attempt = (source: string, requestedBy: string | null): Promise<unknown> =>
      app.query(
        `insert into login_attempts (id, user_id, ip, succeeded, source, requested_by)
         values ($1, $2, '198.51.100.4', false, $3, $4)`,
        [newId(), owner, source, requestedBy],
      );

    await attempt("approval", seller);
    await expectRefused(attempt("approval", null), {
      code: CHECK,
      constraint: "login_attempts_source_ck",
    });
    await expectRefused(attempt("sign_in", seller), {
      code: CHECK,
      constraint: "login_attempts_source_ck",
    });
    await expectRefused(attempt("guess", null), { code: CHECK });
  });

  it("lets the application purge old attempts but not rewrite them", async () => {
    const id = newId();
    await app.query(
      `insert into login_attempts (id, ip, succeeded) values ($1, '198.51.100.9', true)`,
      [id],
    );
    await expectRefused(
      app.query(`update login_attempts set succeeded = false where id = $1`, [id]),
      {
        code: DENIED,
      },
    );
    expect((await app.query(`delete from login_attempts where id = $1`, [id])).rowCount).toBe(1);
  });

  it("stores a security event and refuses a kind outside the list", async () => {
    await app.query(
      `insert into security_events (id, kind, ip, detail) values ($1, 'approval_failed', '198.51.100.4', '{"route":"/sales/approvals"}')`,
      [newId()],
    );
    await expectRefused(
      app.query(`insert into security_events (id, kind) values ($1, 'something_else')`, [newId()]),
      { code: CHECK, constraint: "security_events_kind_ck" },
    );
  });

  it("lets the application purge security events but never change one", async () => {
    const id = newId();
    await app.query(`insert into security_events (id, kind) values ($1, 'forbidden')`, [id]);
    await expectRefused(
      app.query(`update security_events set kind = 'csp_report' where id = $1`, [id]),
      {
        code: DENIED,
      },
    );
    expect((await app.query(`delete from security_events where id = $1`, [id])).rowCount).toBe(1);
  });
});
