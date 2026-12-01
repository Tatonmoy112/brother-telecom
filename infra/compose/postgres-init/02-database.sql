-- Local development and CI only. What must be done inside one database before the first migration
-- (docs/11-deployment-operations.md, section 3.1): who owns the schema, who may connect, and the
-- two extensions. It names no database: it applies to whichever one it is run in, so the
-- integration tests run this same file for the throwaway database they create.

-- No default privileges are set on purpose. Every grant to bt_app is written out in a migration,
-- table by table and column by column, as listed in docs/06-database-design.md section 8.1,
-- and a test connected as bt_app asserts that it holds exactly those and no more.
DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format('GRANT CONNECT, CREATE, TEMPORARY ON DATABASE %I TO bt_migrator', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO bt_app, bt_readonly', current_database());
END
$$;

ALTER SCHEMA public OWNER TO bt_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO bt_app, bt_readonly;

-- Extensions are created here, once per database, and not by a migration.
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
