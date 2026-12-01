CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"email" "citext",
	"address" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"redacted_at" timestamp with time zone,
	"redaction_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "customers_code_uq" UNIQUE("code"),
	CONSTRAINT "customers_phone_uq" UNIQUE("phone"),
	CONSTRAINT "customers_phone_ck" CHECK ("customers"."phone" ~ '^01[3-9][0-9]{8}$'),
	CONSTRAINT "customers_address_ck" CHECK (btrim("customers"."address") <> '' or "customers"."redacted_at" is not null),
	CONSTRAINT "customers_redaction_ck" CHECK ("customers"."redacted_at" is null or (not "customers"."is_active" and "customers"."email" is null and "customers"."notes" = '' and btrim(coalesce("customers"."redaction_reason", '')) <> ''))
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"contact_person" text DEFAULT '' NOT NULL,
	"phone" text NOT NULL,
	"address" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "suppliers_code_uq" UNIQUE("code"),
	CONSTRAINT "suppliers_phone_uq" UNIQUE("phone"),
	CONSTRAINT "suppliers_phone_ck" CHECK ("suppliers"."phone" ~ '^01[3-9][0-9]{8}$'),
	CONSTRAINT "suppliers_address_ck" CHECK (btrim("suppliers"."address") <> '')
);
--> statement-breakpoint
CREATE TABLE "brands" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "models" (
	"id" uuid PRIMARY KEY NOT NULL,
	"brand_id" uuid NOT NULL,
	"name" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"image_file_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "variants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"model_id" uuid NOT NULL,
	"storage" text NOT NULL,
	"ram" text NOT NULL,
	"color" text NOT NULL,
	"region" text DEFAULT '' NOT NULL,
	"code" text,
	"suggested_price_minor" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "variants_trimmed_ck" CHECK ("variants"."storage" = btrim("variants"."storage") and "variants"."ram" = btrim("variants"."ram") and "variants"."color" = btrim("variants"."color") and "variants"."region" = btrim("variants"."region")),
	CONSTRAINT "variants_suggested_price_ck" CHECK ("variants"."suggested_price_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "import_batches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"batch_no" text NOT NULL,
	"opening_no" text,
	"kind" text NOT NULL,
	"file_name" text NOT NULL,
	"file_sha256" "bytea" NOT NULL,
	"file_id" uuid,
	"error_report_file_id" uuid,
	"status" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"row_count" integer NOT NULL,
	"success_count" integer DEFAULT 0 NOT NULL,
	"error_count" integer DEFAULT 0 NOT NULL,
	"warning_count" integer DEFAULT 0 NOT NULL,
	"counted_on" date,
	"total_cost_minor" bigint,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "import_batches_batch_no_uq" UNIQUE("batch_no"),
	CONSTRAINT "import_batches_opening_no_uq" UNIQUE("opening_no"),
	CONSTRAINT "import_batches_kind_ck" CHECK ("import_batches"."kind" in ('suppliers', 'catalog', 'customers', 'opening_stock')),
	CONSTRAINT "import_batches_status_ck" CHECK ("import_batches"."status" in ('validated', 'imported', 'failed', 'voided')),
	CONSTRAINT "import_batches_opening_no_ck" CHECK ("import_batches"."opening_no" is null or ("import_batches"."kind" = 'opening_stock' and "import_batches"."status" in ('imported', 'voided'))),
	CONSTRAINT "import_batches_void_ck" CHECK (("import_batches"."status" = 'voided') = ("import_batches"."voided_at" is not null) and ("import_batches"."status" <> 'voided' or "import_batches"."kind" = 'opening_stock') and ("import_batches"."voided_at" is null) = ("import_batches"."voided_by" is null) and ("import_batches"."voided_at" is null) = ("import_batches"."void_reason" is null) and ("import_batches"."void_reason" is null or btrim("import_batches"."void_reason") <> ''))
);
--> statement-breakpoint
CREATE TABLE "purchases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"purchase_no" text NOT NULL,
	"supplier_id" uuid NOT NULL,
	"purchased_on" date NOT NULL,
	"bill_no" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"subtotal_minor" bigint NOT NULL,
	"discount_minor" bigint DEFAULT 0 NOT NULL,
	"incidental_minor" bigint DEFAULT 0 NOT NULL,
	"total_minor" bigint NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "purchases_purchase_no_uq" UNIQUE("purchase_no"),
	CONSTRAINT "purchases_id_supplier_uq" UNIQUE("id","supplier_id"),
	CONSTRAINT "purchases_subtotal_ck" CHECK ("purchases"."subtotal_minor" > 0),
	CONSTRAINT "purchases_discount_ck" CHECK ("purchases"."discount_minor" = 0),
	CONSTRAINT "purchases_incidental_ck" CHECK ("purchases"."incidental_minor" = 0),
	CONSTRAINT "purchases_total_ck" CHECK ("purchases"."total_minor" = "purchases"."subtotal_minor" - "purchases"."discount_minor" + "purchases"."incidental_minor"),
	CONSTRAINT "purchases_void_ck" CHECK (("purchases"."voided_at" is null) = ("purchases"."voided_by" is null) and ("purchases"."voided_at" is null) = ("purchases"."void_reason" is null) and ("purchases"."void_reason" is null or btrim("purchases"."void_reason") <> ''))
);
--> statement-breakpoint
CREATE TABLE "device_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"device_id" uuid NOT NULL,
	"device_version" integer NOT NULL,
	"event_on" date NOT NULL,
	"type" text NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"ref_type" text NOT NULL,
	"ref_id" uuid NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "device_events_device_version_uq" UNIQUE("device_id","device_version"),
	CONSTRAINT "device_events_move_ck" CHECK ((
        ("device_events"."type" in ('purchased', 'opening_stock') and "device_events"."from_status" is null and "device_events"."to_status" = 'in_stock')
        or ("device_events"."type" = 'sold' and "device_events"."from_status" = 'in_stock' and "device_events"."to_status" = 'sold')
        or ("device_events"."type" = 'sale_cancelled' and "device_events"."from_status" = 'sold' and "device_events"."to_status" = 'in_stock')
        or ("device_events"."type" = 'customer_return' and "device_events"."from_status" = 'sold' and "device_events"."to_status" in ('quarantined', 'in_stock'))
        or ("device_events"."type" = 'quarantined' and "device_events"."from_status" = 'in_stock' and "device_events"."to_status" = 'quarantined')
        or ("device_events"."type" = 'released' and "device_events"."from_status" = 'quarantined' and "device_events"."to_status" = 'in_stock')
        or ("device_events"."type" = 'written_off' and "device_events"."from_status" in ('in_stock', 'quarantined') and "device_events"."to_status" = 'written_off')
        or ("device_events"."type" = 'recovered' and "device_events"."from_status" = 'written_off' and "device_events"."to_status" = 'quarantined')
        or ("device_events"."type" = 'returned_to_supplier' and "device_events"."from_status" in ('in_stock', 'quarantined') and "device_events"."to_status" = 'returned_to_supplier')
        or ("device_events"."type" = 'return_voided' and "device_events"."from_status" in ('quarantined', 'in_stock') and "device_events"."to_status" = 'sold')
        or ("device_events"."type" in ('purchase_voided', 'opening_stock_voided') and "device_events"."from_status" = 'in_stock' and "device_events"."to_status" = 'voided')
        or ("device_events"."type" = 'supplier_return_voided' and "device_events"."from_status" = 'returned_to_supplier' and "device_events"."to_status" in ('in_stock', 'quarantined'))
        or ("device_events"."type" = 'corrected' and "device_events"."from_status" in ('in_stock', 'quarantined') and "device_events"."to_status" = "device_events"."from_status")
      ) is true),
	CONSTRAINT "device_events_ref_type_ck" CHECK ("device_events"."ref_type" in ('purchase', 'import_batch', 'sale', 'customer_return', 'supplier_return', 'adjustment', 'sale_cancellation', 'correction'))
);
--> statement-breakpoint
CREATE TABLE "device_imeis" (
	"id" uuid PRIMARY KEY NOT NULL,
	"device_id" uuid NOT NULL,
	"slot" smallint NOT NULL,
	"imei" text NOT NULL,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_imeis_slot_ck" CHECK ("device_imeis"."slot" in (1, 2)),
	CONSTRAINT "device_imeis_imei_ck" CHECK ("device_imeis"."imei" ~ '^[0-9]{15}$')
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"variant_id" uuid NOT NULL,
	"source" text NOT NULL,
	"supplier_id" uuid,
	"purchase_id" uuid,
	"opening_batch_id" uuid,
	"cost_minor" bigint NOT NULL,
	"target_price_minor" bigint NOT NULL,
	"acquired_on" date NOT NULL,
	"status" text NOT NULL,
	"condition" text DEFAULT 'new' NOT NULL,
	"serial" text,
	"notes" text DEFAULT '' NOT NULL,
	"last_event_on" date NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "devices_code_uq" UNIQUE("code"),
	CONSTRAINT "devices_id_purchase_uq" UNIQUE("id","purchase_id"),
	CONSTRAINT "devices_source_ck" CHECK ((("devices"."source" = 'purchase' and "devices"."purchase_id" is not null and "devices"."opening_batch_id" is null and "devices"."supplier_id" is not null) or ("devices"."source" = 'opening_stock' and "devices"."opening_batch_id" is not null and "devices"."purchase_id" is null)) is true),
	CONSTRAINT "devices_cost_ck" CHECK ("devices"."cost_minor" > 0 and "devices"."cost_minor" <= 1000000000),
	CONSTRAINT "devices_target_price_ck" CHECK ("devices"."target_price_minor" > 0 and "devices"."target_price_minor" <= 1000000000),
	CONSTRAINT "devices_status_ck" CHECK ("devices"."status" in ('in_stock', 'sold', 'quarantined', 'written_off', 'returned_to_supplier', 'voided')),
	CONSTRAINT "devices_condition_ck" CHECK ("devices"."condition" = 'new')
);
--> statement-breakpoint
CREATE TABLE "stock_adjustments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"adjustment_no" text NOT NULL,
	"device_id" uuid NOT NULL,
	"adjusted_on" date NOT NULL,
	"action" text NOT NULL,
	"from_status" text NOT NULL,
	"to_status" text NOT NULL,
	"reason" text NOT NULL,
	"loss_minor" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "stock_adjustments_adjustment_no_uq" UNIQUE("adjustment_no"),
	CONSTRAINT "stock_adjustments_action_ck" CHECK (("stock_adjustments"."action" = 'quarantine' and "stock_adjustments"."from_status" = 'in_stock' and "stock_adjustments"."to_status" = 'quarantined' and "stock_adjustments"."loss_minor" = 0)
        or ("stock_adjustments"."action" = 'release' and "stock_adjustments"."from_status" = 'quarantined' and "stock_adjustments"."to_status" = 'in_stock' and "stock_adjustments"."loss_minor" = 0)
        or ("stock_adjustments"."action" = 'write_off' and "stock_adjustments"."from_status" in ('in_stock', 'quarantined') and "stock_adjustments"."to_status" = 'written_off' and "stock_adjustments"."loss_minor" > 0)
        or ("stock_adjustments"."action" = 'recover' and "stock_adjustments"."from_status" = 'written_off' and "stock_adjustments"."to_status" = 'quarantined' and "stock_adjustments"."loss_minor" < 0)),
	CONSTRAINT "stock_adjustments_reason_ck" CHECK (btrim("stock_adjustments"."reason") <> '')
);
--> statement-breakpoint
CREATE TABLE "stock_verification_scans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"verification_id" uuid NOT NULL,
	"imei" text NOT NULL,
	"device_id" uuid,
	"result" text NOT NULL,
	"device_status" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_verification_scans_verification_imei_uq" UNIQUE("verification_id","imei"),
	CONSTRAINT "stock_verification_scans_result_ck" CHECK ("stock_verification_scans"."result" in ('matched', 'unexpected', 'not_registered', 'changed', 'missing'))
);
--> statement-breakpoint
CREATE TABLE "stock_verifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"verification_no" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"expected_count" integer,
	"matched_count" integer,
	"missing_count" integer,
	"unexpected_count" integer,
	"changed_count" integer,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "stock_verifications_verification_no_uq" UNIQUE("verification_no"),
	CONSTRAINT "stock_verifications_counts_ck" CHECK (num_nulls("stock_verifications"."expected_count", "stock_verifications"."matched_count", "stock_verifications"."missing_count", "stock_verifications"."unexpected_count", "stock_verifications"."changed_count") = case when "stock_verifications"."closed_at" is null then 5 else 0 end)
);
--> statement-breakpoint
CREATE TABLE "purchase_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"purchase_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"device_id" uuid NOT NULL,
	"rate_minor" bigint NOT NULL,
	"target_price_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_lines_purchase_line_uq" UNIQUE("purchase_id","line_no"),
	CONSTRAINT "purchase_lines_device_uq" UNIQUE("device_id"),
	CONSTRAINT "purchase_lines_rate_ck" CHECK ("purchase_lines"."rate_minor" > 0 and "purchase_lines"."rate_minor" <= 1000000000),
	CONSTRAINT "purchase_lines_target_price_ck" CHECK ("purchase_lines"."target_price_minor" > 0 and "purchase_lines"."target_price_minor" <= 1000000000)
);
--> statement-breakpoint
CREATE TABLE "supplier_returns" (
	"id" uuid PRIMARY KEY NOT NULL,
	"return_no" text NOT NULL,
	"device_id" uuid NOT NULL,
	"purchase_id" uuid,
	"supplier_id" uuid NOT NULL,
	"returned_on" date NOT NULL,
	"amount_minor" bigint NOT NULL,
	"cost_minor" bigint NOT NULL,
	"loss_minor" bigint GENERATED ALWAYS AS (cost_minor - amount_minor) STORED NOT NULL,
	"settlement" text NOT NULL,
	"reason" text NOT NULL,
	"from_status" text NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "supplier_returns_return_no_uq" UNIQUE("return_no"),
	CONSTRAINT "supplier_returns_amount_ck" CHECK ("supplier_returns"."amount_minor" > 0 and "supplier_returns"."amount_minor" <= "supplier_returns"."cost_minor"),
	CONSTRAINT "supplier_returns_cost_ck" CHECK ("supplier_returns"."cost_minor" > 0),
	CONSTRAINT "supplier_returns_settlement_ck" CHECK ("supplier_returns"."settlement" = 'refund'),
	CONSTRAINT "supplier_returns_reason_ck" CHECK (btrim("supplier_returns"."reason") <> ''),
	CONSTRAINT "supplier_returns_from_status_ck" CHECK ("supplier_returns"."from_status" in ('in_stock', 'quarantined')),
	CONSTRAINT "supplier_returns_void_ck" CHECK (("supplier_returns"."voided_at" is null) = ("supplier_returns"."voided_by" is null) and ("supplier_returns"."voided_at" is null) = ("supplier_returns"."void_reason" is null) and ("supplier_returns"."void_reason" is null or btrim("supplier_returns"."void_reason") <> ''))
);
--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_updated_by_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_updated_by_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brands" ADD CONSTRAINT "brands_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brands" ADD CONSTRAINT "brands_updated_by_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "models_brand_id_fk" FOREIGN KEY ("brand_id") REFERENCES "public"."brands"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "models_image_file_id_fk" FOREIGN KEY ("image_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "models_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "models" ADD CONSTRAINT "models_updated_by_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_model_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_updated_by_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_file_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_error_report_file_id_fk" FOREIGN KEY ("error_report_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_voided_by_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_voided_by_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_events" ADD CONSTRAINT "device_events_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_events" ADD CONSTRAINT "device_events_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_imeis" ADD CONSTRAINT "device_imeis_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_variant_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_purchase_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_opening_batch_id_fk" FOREIGN KEY ("opening_batch_id") REFERENCES "public"."import_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_purchase_supplier_fk" FOREIGN KEY ("purchase_id","supplier_id") REFERENCES "public"."purchases"("id","supplier_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_verification_scans" ADD CONSTRAINT "stock_verification_scans_verification_id_fk" FOREIGN KEY ("verification_id") REFERENCES "public"."stock_verifications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_verification_scans" ADD CONSTRAINT "stock_verification_scans_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_verifications" ADD CONSTRAINT "stock_verifications_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_purchase_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_device_purchase_fk" FOREIGN KEY ("device_id","purchase_id") REFERENCES "public"."devices"("id","purchase_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_returns" ADD CONSTRAINT "supplier_returns_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_returns" ADD CONSTRAINT "supplier_returns_purchase_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_returns" ADD CONSTRAINT "supplier_returns_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_returns" ADD CONSTRAINT "supplier_returns_purchase_supplier_fk" FOREIGN KEY ("purchase_id","supplier_id") REFERENCES "public"."purchases"("id","supplier_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_returns" ADD CONSTRAINT "supplier_returns_voided_by_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_returns" ADD CONSTRAINT "supplier_returns_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_name_uq" ON "suppliers" USING btree (lower(btrim("name")));--> statement-breakpoint
CREATE UNIQUE INDEX "brands_name_uq" ON "brands" USING btree (lower(btrim("name")));--> statement-breakpoint
CREATE UNIQUE INDEX "models_brand_name_uq" ON "models" USING btree ("brand_id",lower(btrim("name")));--> statement-breakpoint
CREATE UNIQUE INDEX "variants_combination_uq" ON "variants" USING btree ("model_id",lower("storage"),lower("ram"),lower("color"),lower("region"));--> statement-breakpoint
CREATE UNIQUE INDEX "variants_code_uq" ON "variants" USING btree (lower("code")) WHERE "variants"."code" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "import_batches_imported_file_uq" ON "import_batches" USING btree ("kind","file_sha256") WHERE "import_batches"."status" = 'imported';--> statement-breakpoint
CREATE UNIQUE INDEX "purchases_supplier_bill_uq" ON "purchases" USING btree ("supplier_id",lower(btrim("bill_no"))) WHERE "purchases"."voided_at" is null;--> statement-breakpoint
CREATE INDEX "purchases_purchased_on_idx" ON "purchases" USING btree ("purchased_on");--> statement-breakpoint
CREATE INDEX "purchases_supplier_purchased_idx" ON "purchases" USING btree ("supplier_id","purchased_on");--> statement-breakpoint
CREATE INDEX "purchases_created_by_purchased_idx" ON "purchases" USING btree ("created_by","purchased_on");--> statement-breakpoint
CREATE INDEX "device_events_ref_idx" ON "device_events" USING btree ("ref_type","ref_id");--> statement-breakpoint
CREATE INDEX "device_events_event_on_idx" ON "device_events" USING btree ("event_on");--> statement-breakpoint
CREATE UNIQUE INDEX "device_imeis_imei_uq" ON "device_imeis" USING btree ("imei") WHERE "device_imeis"."released_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "device_imeis_device_slot_uq" ON "device_imeis" USING btree ("device_id","slot") WHERE "device_imeis"."released_at" is null;--> statement-breakpoint
CREATE INDEX "devices_status_variant_idx" ON "devices" USING btree ("status","variant_id");--> statement-breakpoint
CREATE INDEX "devices_variant_id_idx" ON "devices" USING btree ("variant_id");--> statement-breakpoint
CREATE INDEX "devices_supplier_status_idx" ON "devices" USING btree ("supplier_id","status");--> statement-breakpoint
CREATE INDEX "devices_acquired_in_stock_idx" ON "devices" USING btree ("acquired_on") WHERE "devices"."status" = 'in_stock';--> statement-breakpoint
CREATE INDEX "devices_purchase_id_idx" ON "devices" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "devices_opening_batch_id_idx" ON "devices" USING btree ("opening_batch_id");--> statement-breakpoint
CREATE INDEX "stock_adjustments_device_id_idx" ON "stock_adjustments" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "stock_adjustments_adjusted_on_idx" ON "stock_adjustments" USING btree ("adjusted_on");--> statement-breakpoint
CREATE INDEX "stock_verification_scans_device_id_idx" ON "stock_verification_scans" USING btree ("device_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_returns_device_uq" ON "supplier_returns" USING btree ("device_id") WHERE "supplier_returns"."voided_at" is null;--> statement-breakpoint
CREATE INDEX "supplier_returns_supplier_id_idx" ON "supplier_returns" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "supplier_returns_purchase_id_idx" ON "supplier_returns" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "supplier_returns_returned_on_idx" ON "supplier_returns" USING btree ("returned_on");