import { describe, expect, it } from "vitest";

import { app, expectRefused, migrator } from "../support/database.js";

const show = async (pool: typeof app, setting: string): Promise<string> => {
  const result = await pool.query<Record<string, string>>(`show ${setting}`);
  return Object.values(result.rows[0] ?? {})[0] ?? "";
};

describe("the application role (document 06 §8.1)", () => {
  it("connects as bt_app, which is not privileged and owns nothing", async () => {
    const { rows } = await app.query<{
      name: string;
      privileged: boolean;
      owned: bigint;
    }>(
      `select current_user as name,
              (rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls) as privileged,
              (select count(*) from pg_class where relowner = r.oid) as owned
         from pg_roles r where rolname = current_user`,
    );
    expect(rows[0]).toEqual({ name: "bt_app", privileged: false, owned: 0n });
  });

  it("is not a member of the migration role", async () => {
    const { rows } = await app.query<{ member: boolean }>(
      `select pg_has_role('bt_app', 'bt_migrator', 'member') as member`,
    );
    expect(rows[0]?.member).toBe(false);
  });

  it.each([
    ["create a table", "create table intruder (id int)"],
    ["alter a table", "alter table users add column backdoor text"],
    ["drop a table", "drop table audit_log"],
    ["truncate a table", "truncate table sessions"],
    [
      "create a trigger",
      "create trigger t before insert on users for each row execute function now()",
    ],
    ["create a schema", "create schema private"],
  ])("cannot %s", async (_name, sql) => {
    await expectRefused(app.query(sql), { code: "42501" });
  });
});

describe("session settings (document 06 §7.1)", () => {
  it.each([
    ["lock_timeout", "5s"],
    ["statement_timeout", "15s"],
    ["idle_in_transaction_session_timeout", "15s"],
    ["transaction_timeout", "1min"],
    ["TimeZone", "UTC"],
  ])("%s is %s on the application's connections", async (setting, value) => {
    expect(await show(app, setting)).toBe(value);
  });

  // bt_migrator has no statement timeout as a role default, so this proves the value comes from
  // the connection options the pool sends, not from the role.
  it("come from the connection itself, not only from the role's defaults", async () => {
    expect(await show(migrator, "statement_timeout")).toBe("15s");
    expect(await show(migrator, "transaction_timeout")).toBe("1min");
  });

  it("the database orders text by code point, the same in every environment", async () => {
    const { rows } = await app.query<{ provider: string; locale: string; encoding: string }>(
      `select datlocprovider as provider, datlocale as locale, pg_encoding_to_char(encoding) as encoding
         from pg_database where datname = current_database()`,
    );
    expect(rows[0]).toEqual({ provider: "b", locale: "C.UTF-8", encoding: "UTF8" });
  });

  it("has the two extensions the design uses", async () => {
    const { rows } = await app.query<{ name: string }>(
      `select extname as name from pg_extension where extname in ('citext', 'pg_trgm') order by 1`,
    );
    expect(rows.map((row) => row.name)).toEqual(["citext", "pg_trgm"]);
  });
});
