-- Local development and CI only. Creates the database roles described in
-- docs/06-database-design.md, section 8. Production roles are created by the operator with real passwords.
-- The passwords below are throwaway values for a database that listens on localhost only.
--
-- This file is about the server as a whole: roles and their defaults. What must be done inside each
-- database (ownership, access, extensions) is in 02-database.sql, which the integration tests also run
-- for the throwaway database they create.

-- Schema owner: used only by the migration (release) step.
CREATE ROLE bt_migrator LOGIN PASSWORD 'bt_migrator_local' NOSUPERUSER NOCREATEDB NOCREATEROLE;
-- Application role: the API and the worker. It owns nothing and is granted nothing by default.
CREATE ROLE bt_app LOGIN PASSWORD 'bt_app_local' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
-- Support role: read-only; issued to nobody in v1.
CREATE ROLE bt_readonly LOGIN PASSWORD 'bt_readonly_local' NOSUPERUSER NOCREATEDB NOCREATEROLE;

-- Session settings of the application role (docs/06-database-design.md, section 7.1).
-- These are the role defaults the operator sets in production (docs/11, section 3.1). A migration
-- cannot set them: bt_migrator may not change another role. The API and the worker also set the
-- same values on their own connections, so the application never depends on this file.
ALTER ROLE bt_app SET lock_timeout = '5s';
ALTER ROLE bt_app SET statement_timeout = '15s';
ALTER ROLE bt_app SET idle_in_transaction_session_timeout = '15s';
ALTER ROLE bt_app SET transaction_timeout = '60s';
ALTER ROLE bt_app SET timezone = 'UTC';
ALTER ROLE bt_migrator SET lock_timeout = '5s';
ALTER ROLE bt_migrator SET timezone = 'UTC';
