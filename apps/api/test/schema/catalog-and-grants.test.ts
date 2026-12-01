import { describe, expect, it } from "vitest";

import { app } from "../support/database.js";

import {
  EXPECTED_SEQUENCES,
  EXPECTED_TABLES,
  EXPECTED_VIEWS,
  MIGRATION_JOURNAL,
} from "./expected-schema.js";

// TC-DB-01 and TC-AUD-06 for the whole database. Everything is read from PostgreSQL's own
// catalog, so an object nobody wrote down is found as surely as one that is missing.

const sorted = (values: readonly string[]): string[] => [...values].sort();

const listOf = async (sql: string, table: string): Promise<string[]> => {
  const { rows } = await app.query<{ item: string }>(sql, [table]);
  return rows.map((row) => row.item).sort();
};

const TABLE_NAMES = Object.keys(EXPECTED_TABLES).sort();
const VIEW_NAMES = Object.keys(EXPECTED_VIEWS).sort();

describe("catalog: the database contains exactly what document 06 says", () => {
  it("has exactly the expected tables", async () => {
    const { rows } = await app.query<{ name: string }>(
      `select tablename as name from pg_tables where schemaname = 'public' and tablename <> $1 order by 1`,
      [MIGRATION_JOURNAL],
    );
    expect(rows.map((row) => row.name)).toEqual(TABLE_NAMES);
  });

  it("has 37 tables, as document 06 counts them", () => {
    expect(TABLE_NAMES).toHaveLength(37);
  });

  it("has exactly the expected views", async () => {
    const { rows } = await app.query<{ name: string }>(
      `select viewname as name from pg_views where schemaname = 'public' order by 1`,
    );
    expect(rows.map((row) => row.name)).toEqual(VIEW_NAMES);
  });

  it("has no materialized view or function that nobody wrote down", async () => {
    const { rows } = await app.query<{ item: string }>(
      `select 'materialized view ' || matviewname as item from pg_matviews where schemaname = 'public'
       union all
       select 'function ' || p.proname from pg_proc p
        where p.pronamespace = 'public'::regnamespace
          and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
       order by 1`,
    );
    expect(rows.map((row) => row.item)).toEqual([
      "function audit_log_refuse_change",
      "function audit_log_set_time",
      "function payment_allocations_party_check",
      "function payments_allocated_check",
    ]);
  });

  it.each(VIEW_NAMES)("%s: columns and types", async (view) => {
    const columns = await listOf(
      `select a.attname || ' ' || format_type(a.atttypid, a.atttypmod) as item
         from pg_attribute a
        where a.attrelid = ('public.' || $1)::regclass and a.attnum > 0 and not a.attisdropped`,
      view,
    );
    expect(columns).toEqual(sorted(EXPECTED_VIEWS[view] ?? []));
  });

  // A view checks the reader's own rights on the tables under it, so it can never show more than
  // the tables themselves would.
  it.each(VIEW_NAMES)("%s: runs with the rights of whoever reads it", async (view) => {
    const { rows } = await app.query<{ options: string[] | null }>(
      `select reloptions as options from pg_class where oid = ('public.' || $1)::regclass`,
      [view],
    );
    expect(rows[0]?.options).toEqual(["security_invoker=true"]);
  });

  it("has exactly the expected sequences", async () => {
    const { rows } = await app.query<{ name: string }>(
      `select sequencename as name from pg_sequences
        where schemaname = 'public' and sequencename <> $1 order by 1`,
      [`${MIGRATION_JOURNAL}_id_seq`],
    );
    expect(rows.map((row) => row.name)).toEqual(sorted(EXPECTED_SEQUENCES));
  });

  it.each(TABLE_NAMES)("%s: columns, types and nullability", async (table) => {
    const columns = await listOf(
      `select a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
              || case when a.attnotnull then ' not null' else '' end as item
         from pg_attribute a
        where a.attrelid = ('public.' || $1)::regclass and a.attnum > 0 and not a.attisdropped`,
      table,
    );
    expect(columns).toEqual(sorted(EXPECTED_TABLES[table]?.columns ?? []));
  });

  it.each(TABLE_NAMES)("%s: named constraints", async (table) => {
    // Not-null constraints are covered by the column test; PostgreSQL names them itself.
    const constraints = await listOf(
      `select conname as item from pg_constraint
        where conrelid = ('public.' || $1)::regclass and contype in ('p', 'u', 'f', 'c')`,
      table,
    );
    expect(constraints).toEqual(sorted(EXPECTED_TABLES[table]?.constraints ?? []));
  });

  it.each(TABLE_NAMES)("%s: indexes", async (table) => {
    const indexes = await listOf(
      `select c.relname as item
         from pg_index i join pg_class c on c.oid = i.indexrelid
        where i.indrelid = ('public.' || $1)::regclass
          and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)`,
      table,
    );
    expect(indexes).toEqual(sorted(EXPECTED_TABLES[table]?.indexes ?? []));
  });

  it.each(TABLE_NAMES)("%s: triggers", async (table) => {
    const triggers = await listOf(
      `select tgname as item from pg_trigger
        where tgrelid = ('public.' || $1)::regclass and not tgisinternal`,
      table,
    );
    expect(triggers).toEqual(sorted(EXPECTED_TABLES[table]?.triggers ?? []));
  });
});

describe("grants: bt_app holds exactly the privileges of document 06 §8.1", () => {
  const PRIVILEGES = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"];

  /** What bt_app really holds on a table: whole-table privileges, and column lists where narrower. */
  const actualGrants = async (table: string): Promise<string[]> => {
    const { rows } = await app.query<{ privilege: string; whole: boolean; columns: string[] }>(
      `select p.privilege,
              has_table_privilege('bt_app', ('public.' || $1)::regclass, p.privilege) as whole,
              coalesce(array(
                select a.attname::text from pg_attribute a
                 where a.attrelid = ('public.' || $1)::regclass and a.attnum > 0 and not a.attisdropped
                   and p.privilege in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
                   and has_column_privilege('bt_app', a.attrelid, a.attnum, p.privilege)
                 order by a.attnum), '{}') as columns
         from unnest($2::text[]) as p(privilege)`,
      [table, PRIVILEGES],
    );
    return rows
      .flatMap(({ privilege, whole, columns }) => {
        if (whole) {
          return [privilege];
        }
        return columns.length > 0 ? [`${privilege}(${columns.join(",")})`] : [];
      })
      .sort();
  };

  it.each(TABLE_NAMES)("%s", async (table) => {
    expect(await actualGrants(table)).toEqual(sorted(EXPECTED_TABLES[table]?.grants ?? []));
  });

  it.each(VIEW_NAMES)("%s: may be read, and nothing more", async (view) => {
    expect(await actualGrants(view)).toEqual(["SELECT"]);
  });

  it.each(EXPECTED_SEQUENCES)("%s: may be used, not reset", async (sequence) => {
    const { rows } = await app.query<{ usage: boolean; update: boolean }>(
      `select has_sequence_privilege('bt_app', $1, 'USAGE') as usage,
              has_sequence_privilege('bt_app', $1, 'UPDATE') as update`,
      [sequence],
    );
    expect(rows[0]).toEqual({ usage: true, update: false });
  });

  it("cannot advance the migration journal's own sequence", async () => {
    const { rows } = await app.query<{ usage: boolean }>(
      `select has_sequence_privilege('bt_app', $1, 'USAGE') as usage`,
      [`public.${MIGRATION_JOURNAL}_id_seq`],
    );
    expect(rows[0]?.usage).toBe(false);
  });

  it("may read the migration journal, for the readiness check, and nothing more", async () => {
    const { rows } = await app.query<{ read: boolean; write: boolean }>(
      `select has_table_privilege('bt_app', $1, 'SELECT') as read,
              has_table_privilege('bt_app', $1, 'INSERT, UPDATE, DELETE') as write`,
      [`public.${MIGRATION_JOURNAL}`],
    );
    expect(rows[0]).toEqual({ read: true, write: false });
  });

  it("holds no privilege granted to everyone", async () => {
    const { rows } = await app.query<{ count: bigint }>(
      `select count(*) as count from information_schema.role_table_grants
        where table_schema = 'public' and grantee = 'PUBLIC'`,
    );
    expect(rows[0]?.count).toBe(0n);
  });
});
