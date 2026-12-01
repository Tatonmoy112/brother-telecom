CREATE TABLE "login_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"ip" "inet" NOT NULL,
	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"succeeded" boolean NOT NULL,
	"source" text DEFAULT 'sign_in' NOT NULL,
	"requested_by" uuid,
	CONSTRAINT "login_attempts_source_ck" CHECK ("login_attempts"."source" in ('sign_in', 'approval') and ("login_attempts"."source" = 'approval') = ("login_attempts"."requested_by" is not null))
);
--> statement-breakpoint
CREATE TABLE "login_challenges" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"user_id" uuid NOT NULL,
	"ip" "inet" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "login_challenges_token_hash_uq" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "security_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"user_id" uuid,
	"ip" "inet",
	"detail" jsonb,
	CONSTRAINT "security_events_kind_ck" CHECK ("security_events"."kind" in ('login_failed', 'login_refused', 'account_paused', 'owner_delayed', 'forbidden', 'csp_report', 'new_address', 'approval_failed', 'clock_drift'))
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"step_up_failures" smallint DEFAULT 0 NOT NULL,
	"stepped_up_at" timestamp with time zone,
	"ip" "inet",
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_hash_uq" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "user_backup_codes" (
	"user_id" uuid NOT NULL,
	"code_hash" "bytea" NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_backup_codes_pkey" PRIMARY KEY("user_id","code_hash")
);
--> statement-breakpoint
CREATE TABLE "user_permissions" (
	"user_id" uuid NOT NULL,
	"permission" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_permissions_pkey" PRIMARY KEY("user_id","permission"),
	CONSTRAINT "user_permissions_permission_ck" CHECK ("user_permissions"."permission" in ('sales.create', 'purchase.create', 'catalog.manage', 'inventory.adjust', 'sales.refund', 'cost.view', 'reports.view', 'settings.manage', 'users.manage'))
);
--> statement-breakpoint
CREATE TABLE "user_totp" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"secret_encrypted" "bytea" NOT NULL,
	"confirmed_at" timestamp with time zone,
	"last_used_step" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"login" "citext" NOT NULL,
	"password_hash" text NOT NULL,
	"role" text NOT NULL,
	"must_change_password" boolean DEFAULT true NOT NULL,
	"password_changed_at" timestamp with time zone,
	"temp_password_expires_at" timestamp with time zone,
	"paused_until" timestamp with time zone,
	"notices_acknowledged_at" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "users_login_uq" UNIQUE("login"),
	CONSTRAINT "users_role_ck" CHECK ("users"."role" in ('owner', 'staff')),
	CONSTRAINT "users_paused_staff_ck" CHECK ("users"."paused_until" is null or "users"."role" = 'staff')
);
--> statement-breakpoint
CREATE TABLE "attribute_values" (
	"id" uuid PRIMARY KEY NOT NULL,
	"list" text NOT NULL,
	"value" text NOT NULL,
	"sort_order" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attribute_values_list_ck" CHECK ("attribute_values"."list" in ('storage', 'ram', 'color', 'region')),
	CONSTRAINT "attribute_values_value_ck" CHECK ("attribute_values"."value" = btrim("attribute_values"."value") and "attribute_values"."value" <> '')
);
--> statement-breakpoint
CREATE TABLE "business_settings" (
	"id" boolean PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"logo_file_id" uuid,
	"currency" text NOT NULL,
	"timezone" text NOT NULL,
	"warranty_text" text NOT NULL,
	"terms_text" text NOT NULL,
	"low_stock_threshold" integer DEFAULT 3 NOT NULL,
	"staff_price_limit_percent" integer DEFAULT 0 NOT NULL,
	"aging_days_1" integer DEFAULT 30 NOT NULL,
	"aging_days_2" integer DEFAULT 60 NOT NULL,
	"aging_days_3" integer DEFAULT 90 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "business_settings_single_row_ck" CHECK ("business_settings"."id"),
	CONSTRAINT "business_settings_currency_ck" CHECK ("business_settings"."currency" = 'BDT'),
	CONSTRAINT "business_settings_timezone_ck" CHECK ("business_settings"."timezone" = 'Asia/Dhaka'),
	CONSTRAINT "business_settings_low_stock_ck" CHECK ("business_settings"."low_stock_threshold" >= 0),
	CONSTRAINT "business_settings_price_limit_ck" CHECK ("business_settings"."staff_price_limit_percent" between 0 and 100),
	CONSTRAINT "business_settings_aging_ck" CHECK (0 < "business_settings"."aging_days_1" and "business_settings"."aging_days_1" < "business_settings"."aging_days_2" and "business_settings"."aging_days_2" < "business_settings"."aging_days_3")
);
--> statement-breakpoint
CREATE TABLE "document_counters" (
	"key" text PRIMARY KEY NOT NULL,
	"prefix" text NOT NULL,
	"next_value" bigint NOT NULL,
	"pad_width" integer NOT NULL,
	CONSTRAINT "document_counters_key_ck" CHECK ("document_counters"."key" = 'invoice'),
	CONSTRAINT "document_counters_prefix_ck" CHECK ("document_counters"."prefix" ~ '^[A-Z0-9-]{1,10}$'),
	CONSTRAINT "document_counters_next_value_ck" CHECK ("document_counters"."next_value" > 0)
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"reference" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"request_id" text NOT NULL,
	"ip" "inet"
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY NOT NULL,
	"sha256" "bytea" NOT NULL,
	"purpose" text NOT NULL,
	"mime" text NOT NULL,
	"deleted_at" timestamp with time zone,
	"bytes" integer NOT NULL,
	"storage_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	CONSTRAINT "files_storage_key_uq" UNIQUE("storage_key"),
	CONSTRAINT "files_purpose_ck" CHECK ("files"."purpose" in ('logo', 'product_image', 'import_source', 'import_error_report')),
	CONSTRAINT "files_mime_ck" CHECK (("files"."purpose" in ('logo', 'product_image') and "files"."mime" in ('image/png', 'image/jpeg', 'image/webp')) or ("files"."purpose" in ('import_source', 'import_error_report') and "files"."mime" in ('text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))),
	CONSTRAINT "files_deleted_ck" CHECK ("files"."deleted_at" is null or "files"."purpose" in ('import_source', 'import_error_report')),
	CONSTRAINT "files_bytes_ck" CHECK ("files"."bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"user_id" uuid NOT NULL,
	"key" uuid NOT NULL,
	"route" text NOT NULL,
	"request_hash" "bytea" NOT NULL,
	"status_code" integer,
	"response" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"job" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text NOT NULL,
	"detail" jsonb,
	CONSTRAINT "job_runs_job_ck" CHECK ("job_runs"."job" in ('reconciliation', 'audit_digest', 'backup_dump', 'purge_sessions', 'purge_security_events', 'purge_idempotency', 'import_file_removal', 'clock_check')),
	CONSTRAINT "job_runs_status_ck" CHECK ("job_runs"."status" in ('running', 'succeeded', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "login_attempts" ADD CONSTRAINT "login_attempts_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_attempts" ADD CONSTRAINT "login_attempts_requested_by_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "login_challenges" ADD CONSTRAINT "login_challenges_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_backup_codes" ADD CONSTRAINT "user_backup_codes_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_totp" ADD CONSTRAINT "user_totp_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_updated_by_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_settings" ADD CONSTRAINT "business_settings_logo_file_id_fk" FOREIGN KEY ("logo_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_settings" ADD CONSTRAINT "business_settings_updated_by_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "login_attempts_user_ip_attempted_idx" ON "login_attempts" USING btree ("user_id","ip","attempted_at");--> statement-breakpoint
CREATE INDEX "login_attempts_ip_attempted_idx" ON "login_attempts" USING btree ("ip","attempted_at");--> statement-breakpoint
CREATE INDEX "login_attempts_user_attempted_idx" ON "login_attempts" USING btree ("user_id","attempted_at");--> statement-breakpoint
CREATE INDEX "login_attempts_requested_by_idx" ON "login_attempts" USING btree ("requested_by","attempted_at") WHERE "login_attempts"."source" = 'approval';--> statement-breakpoint
CREATE INDEX "login_attempts_attempted_at_idx" ON "login_attempts" USING btree ("attempted_at");--> statement-breakpoint
CREATE INDEX "login_challenges_expires_at_idx" ON "login_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "security_events_occurred_at_idx" ON "security_events" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "security_events_user_occurred_idx" ON "security_events" USING btree ("user_id","occurred_at");--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "attribute_values_list_value_uq" ON "attribute_values" USING btree ("list",lower("value"));--> statement-breakpoint
CREATE INDEX "audit_log_occurred_at_idx" ON "audit_log" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "audit_log_actor_occurred_idx" ON "audit_log" USING btree ("actor_id","occurred_at");--> statement-breakpoint
CREATE INDEX "audit_log_action_occurred_idx" ON "audit_log" USING btree ("action","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "files_image_sha_uq" ON "files" USING btree ("purpose","sha256") WHERE "files"."purpose" in ('logo', 'product_image');--> statement-breakpoint
CREATE INDEX "idempotency_keys_created_at_idx" ON "idempotency_keys" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "job_runs_job_started_idx" ON "job_runs" USING btree ("job","started_at");