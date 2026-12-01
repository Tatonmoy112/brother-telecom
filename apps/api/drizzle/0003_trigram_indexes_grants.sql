-- Hand-written. What drizzle-kit does not generate for the tables of migration 0002
-- (docs/06-database-design.md §8): the trigram search indexes and the grants of the application role.

SET lock_timeout = '5s';
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Search by part of a name, a mobile number, a code or an IMEI (06 §4). These are GIN indexes with
-- the trigram operator class of the pg_trgm extension, which the schema tool has no syntax for.
-- ---------------------------------------------------------------------------------------------
CREATE INDEX suppliers_name_trgm_idx ON suppliers USING gin (name gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX customers_name_trgm_idx ON customers USING gin (name gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX customers_phone_trgm_idx ON customers USING gin (phone gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX models_name_trgm_idx ON models USING gin (name gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX devices_code_trgm_idx ON devices USING gin (code gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX device_imeis_imei_trgm_idx ON device_imeis USING gin (imei gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX purchases_bill_no_trgm_idx ON purchases USING gin (bill_no gin_trgm_ops);
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Grants of the application role (06 §8.1). Each table is named: nothing is granted by pattern.
-- ---------------------------------------------------------------------------------------------
GRANT SELECT ON
  suppliers, customers, brands, models, variants, import_batches, purchases, devices, device_imeis,
  device_events, stock_adjustments, stock_verifications, stock_verification_scans, purchase_lines,
  supplier_returns
TO bt_app;
--> statement-breakpoint

-- Master data: edited with a version check, deactivated, never deleted.
GRANT INSERT, UPDATE ON suppliers, customers, brands, models, variants TO bt_app;
--> statement-breakpoint

-- Append-only.
GRANT INSERT ON device_events, stock_adjustments, purchase_lines TO bt_app;
--> statement-breakpoint

-- Posted documents: inserted once; only the void columns may change.
GRANT INSERT ON purchases, supplier_returns TO bt_app;
--> statement-breakpoint
GRANT UPDATE (voided_at, voided_by, void_reason) ON purchases, supplier_returns TO bt_app;
--> statement-breakpoint

-- A phone: only the columns its own commands change. cost_minor and supplier_id are written only by
-- the correction of an opening-stock phone; the service refuses them for a purchased one.
GRANT INSERT ON devices TO bt_app;
--> statement-breakpoint
GRANT UPDATE (status, last_event_on, version, variant_id, target_price_minor, cost_minor, supplier_id)
  ON devices TO bt_app;
--> statement-breakpoint

-- An IMEI row is never deleted or rewritten, only released.
GRANT INSERT ON device_imeis TO bt_app;
--> statement-breakpoint
GRANT UPDATE (released_at) ON device_imeis TO bt_app;
--> statement-breakpoint

-- An import attempt: what was uploaded never changes, only its outcome.
GRANT INSERT ON import_batches TO bt_app;
--> statement-breakpoint
GRANT UPDATE (status, completed_at, success_count, error_count, warning_count, total_cost_minor,
              opening_no, file_id, error_report_file_id, voided_at, voided_by, void_reason)
  ON import_batches TO bt_app;
--> statement-breakpoint

-- A stock count: its scans are replaced freely while it is open; its start never moves.
GRANT INSERT ON stock_verifications TO bt_app;
--> statement-breakpoint
GRANT UPDATE (closed_at, expected_count, matched_count, missing_count, unexpected_count, changed_count, notes)
  ON stock_verifications TO bt_app;
--> statement-breakpoint
GRANT INSERT, UPDATE, DELETE ON stock_verification_scans TO bt_app;
