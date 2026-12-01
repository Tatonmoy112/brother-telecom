-- Hand-written. What drizzle-kit does not generate for the tables of migration 0000
-- (docs/06-database-design.md §8): the code sequences, the audit triggers, the seed rows and the
-- grants of the application role. Reviewed as SQL like every migration.

SET lock_timeout = '5s';
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Code sequences (06 §4.2). Only invoice numbers must be gapless, and they use document_counters.
-- Every other display code comes from a sequence: no row lock, and a gap after a failed save is harmless.
-- ---------------------------------------------------------------------------------------------
CREATE SEQUENCE supplier_code_seq AS bigint;
--> statement-breakpoint
CREATE SEQUENCE customer_code_seq AS bigint;
--> statement-breakpoint
CREATE SEQUENCE device_code_seq AS bigint;
--> statement-breakpoint
CREATE SEQUENCE purchase_no_seq AS bigint;
--> statement-breakpoint
CREATE SEQUENCE payment_no_seq AS bigint;
--> statement-breakpoint
CREATE SEQUENCE customer_return_no_seq AS bigint;
--> statement-breakpoint
CREATE SEQUENCE supplier_return_no_seq AS bigint;
--> statement-breakpoint
CREATE SEQUENCE adjustment_no_seq AS bigint;
--> statement-breakpoint
CREATE SEQUENCE verification_no_seq AS bigint;
--> statement-breakpoint
CREATE SEQUENCE import_no_seq AS bigint;
--> statement-breakpoint
CREATE SEQUENCE opening_no_seq AS bigint;
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Audit history is append-only (06 §4.9, 09 §7).
-- The application role has no UPDATE or DELETE grant. These triggers also stop the schema owner,
-- for whom grants mean nothing, and they set the time so that no caller can backdate an entry.
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION audit_log_set_time() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.occurred_at := clock_timestamp();
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION audit_log_refuse_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only: % is not allowed', TG_OP;
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_set_time BEFORE INSERT ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_set_time();
--> statement-breakpoint
CREATE TRIGGER audit_log_immutable BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_refuse_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_refuse_change();
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Seed rows, the same in every environment (06 §8).
-- ---------------------------------------------------------------------------------------------
INSERT INTO business_settings (id, name, currency, timezone, warranty_text, terms_text)
VALUES (true, 'Brother Telecom', 'BDT', 'Asia/Dhaka', '', '');
--> statement-breakpoint
INSERT INTO document_counters (key, prefix, next_value, pad_width)
VALUES ('invoice', 'BT', 1001, 5);
--> statement-breakpoint
INSERT INTO attribute_values (id, list, value, sort_order)
SELECT gen_random_uuid(), list, value, sort_order
FROM (VALUES
  ('storage', '64 GB', 1), ('storage', '128 GB', 2), ('storage', '256 GB', 3), ('storage', '512 GB', 4), ('storage', '1 TB', 5),
  ('color', 'Silver', 1), ('color', 'Black', 2), ('color', 'Blue', 3), ('color', 'White', 4), ('color', 'Titanium', 5),
  ('region', 'Global', 1), ('region', 'Indian', 2), ('region', 'USA', 3), ('region', 'Japanese', 4), ('region', 'Chinese', 5),
  ('ram', '6 GB', 1), ('ram', '8 GB', 2), ('ram', '12 GB', 3), ('ram', '16 GB', 4)
) AS seed (list, value, sort_order);
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Grants of the application role (06 §8.1). Nothing is granted by default; everything bt_app may
-- do is written here, and the grants test compares this with the catalog.
-- ---------------------------------------------------------------------------------------------
GRANT SELECT ON ALL TABLES IN SCHEMA public TO bt_app;
--> statement-breakpoint
-- Named one by one, not ALL SEQUENCES: the migration journal has a sequence of its own, which the
-- application must not be able to advance.
GRANT USAGE ON SEQUENCE
  supplier_code_seq, customer_code_seq, device_code_seq, purchase_no_seq, payment_no_seq,
  customer_return_no_seq, supplier_return_no_seq, adjustment_no_seq, verification_no_seq,
  import_no_seq, opening_no_seq
TO bt_app;
--> statement-breakpoint

-- Master data: edited, never deleted.
GRANT INSERT, UPDATE ON users TO bt_app;
--> statement-breakpoint
GRANT UPDATE ON business_settings TO bt_app;
--> statement-breakpoint

-- Rows the application manages freely.
GRANT INSERT, UPDATE, DELETE ON user_permissions, user_totp, user_backup_codes, attribute_values TO bt_app;
--> statement-breakpoint
GRANT INSERT, UPDATE, DELETE ON sessions, login_challenges, idempotency_keys, job_runs TO bt_app;
--> statement-breakpoint

-- Written and purged, never rewritten.
GRANT INSERT, DELETE ON login_attempts, security_events TO bt_app;
--> statement-breakpoint

-- Append-only.
GRANT INSERT ON audit_log TO bt_app;
--> statement-breakpoint

-- Only named columns may change.
GRANT UPDATE (prefix, next_value) ON document_counters TO bt_app;
--> statement-breakpoint
GRANT INSERT ON files TO bt_app;
--> statement-breakpoint
GRANT UPDATE (deleted_at) ON files TO bt_app;
