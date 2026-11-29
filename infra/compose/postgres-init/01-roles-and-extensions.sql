-- Local development only. Creates the database roles and extensions described in
-- docs/06-database-design.md, section 8. Production roles are created by the operator.

CREATE ROLE bt_migrator LOGIN PASSWORD 'bt_migrator_local';
CREATE ROLE bt_app LOGIN PASSWORD 'bt_app_local';
CREATE ROLE bt_readonly LOGIN PASSWORD 'bt_readonly_local';

GRANT ALL PRIVILEGES ON DATABASE brother_telecom TO bt_migrator;
GRANT CONNECT ON DATABASE brother_telecom TO bt_app, bt_readonly;
ALTER SCHEMA public OWNER TO bt_migrator;

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
