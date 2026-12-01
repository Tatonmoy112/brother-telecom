CREATE TABLE "customer_returns" (
	"id" uuid PRIMARY KEY NOT NULL,
	"return_no" text NOT NULL,
	"sale_id" uuid NOT NULL,
	"sale_line_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"returned_on" date NOT NULL,
	"verified_imei_slot" smallint NOT NULL,
	"value_minor" bigint NOT NULL,
	"settlement" text NOT NULL,
	"condition" text NOT NULL,
	"restocked" boolean NOT NULL,
	"line_amount_minor" bigint NOT NULL,
	"fee_retained_minor" bigint GENERATED ALWAYS AS (line_amount_minor - value_minor) STORED NOT NULL,
	"reason" text NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "customer_returns_return_no_uq" UNIQUE("return_no"),
	CONSTRAINT "customer_returns_verified_imei_slot_ck" CHECK ("customer_returns"."verified_imei_slot" in (1, 2)),
	CONSTRAINT "customer_returns_value_ck" CHECK ("customer_returns"."value_minor" >= 0 and "customer_returns"."value_minor" <= "customer_returns"."line_amount_minor"),
	CONSTRAINT "customer_returns_settlement_ck" CHECK ("customer_returns"."settlement" in ('refund', 'exchange')),
	CONSTRAINT "customer_returns_condition_ck" CHECK ("customer_returns"."condition" in ('good', 'faulty', 'damaged')),
	CONSTRAINT "customer_returns_restocked_ck" CHECK (not "customer_returns"."restocked" or "customer_returns"."condition" = 'good'),
	CONSTRAINT "customer_returns_reason_ck" CHECK (btrim("customer_returns"."reason") <> ''),
	CONSTRAINT "customer_returns_void_ck" CHECK (("customer_returns"."voided_at" is null) = ("customer_returns"."voided_by" is null) and ("customer_returns"."voided_at" is null) = ("customer_returns"."void_reason" is null) and ("customer_returns"."void_reason" is null or btrim("customer_returns"."void_reason") <> ''))
);
--> statement-breakpoint
CREATE TABLE "sale_approvals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"approved_by" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"request_hash" "bytea" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_cancellations" (
	"sale_id" uuid PRIMARY KEY NOT NULL,
	"cancelled_on" date NOT NULL,
	"reason" text NOT NULL,
	"refunded_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "sale_cancellations_reason_ck" CHECK (btrim("sale_cancellations"."reason") <> ''),
	CONSTRAINT "sale_cancellations_refunded_ck" CHECK ("sale_cancellations"."refunded_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sale_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"sale_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"device_id" uuid NOT NULL,
	"price_minor" bigint NOT NULL,
	"discount_minor" bigint NOT NULL,
	"amount_minor" bigint GENERATED ALWAYS AS (price_minor - discount_minor) STORED NOT NULL,
	"cost_minor" bigint NOT NULL,
	"target_price_minor" bigint NOT NULL,
	"description" text NOT NULL,
	"imei1" text NOT NULL,
	"warranty_text" text NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_lines_sale_line_uq" UNIQUE("sale_id","line_no"),
	CONSTRAINT "sale_lines_sale_device_uq" UNIQUE("sale_id","device_id"),
	CONSTRAINT "sale_lines_return_target_uq" UNIQUE("id","sale_id","device_id","amount_minor"),
	CONSTRAINT "sale_lines_price_ck" CHECK ("sale_lines"."price_minor" > 0 and "sale_lines"."price_minor" <= 1000000000),
	CONSTRAINT "sale_lines_discount_ck" CHECK ("sale_lines"."discount_minor" >= 0 and "sale_lines"."discount_minor" <= "sale_lines"."price_minor"),
	CONSTRAINT "sale_lines_cost_ck" CHECK ("sale_lines"."cost_minor" > 0 and "sale_lines"."cost_minor" <= 1000000000),
	CONSTRAINT "sale_lines_target_price_ck" CHECK ("sale_lines"."target_price_minor" > 0 and "sale_lines"."target_price_minor" <= 1000000000),
	CONSTRAINT "sale_lines_imei1_ck" CHECK ("sale_lines"."imei1" ~ '^[0-9]{15}$'),
	CONSTRAINT "sale_lines_closed_ck" CHECK (("sale_lines"."closed_at" is null) = ("sale_lines"."closed_reason" is null) and ("sale_lines"."closed_reason" is null or "sale_lines"."closed_reason" in ('returned', 'cancelled')))
);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY NOT NULL,
	"invoice_prefix" text NOT NULL,
	"invoice_seq" bigint NOT NULL,
	"invoice_no" text NOT NULL,
	"sold_on" date NOT NULL,
	"sold_by" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"customer_name" text NOT NULL,
	"customer_phone" text NOT NULL,
	"customer_address" text NOT NULL,
	"customer_email" text,
	"business_snapshot" jsonb NOT NULL,
	"logo_file_id" uuid,
	"subtotal_minor" bigint NOT NULL,
	"discount_minor" bigint NOT NULL,
	"total_minor" bigint NOT NULL,
	"status" text NOT NULL,
	"exchange_of_return_id" uuid,
	"exchange_credit_minor" bigint DEFAULT 0 NOT NULL,
	"staff_limit_percent" smallint,
	"approval_id" uuid,
	"paper_invoice_no" text,
	"outage_reason" text,
	"paper_date" date,
	"due_date" date,
	"tax_minor" bigint DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "sales_invoice_seq_uq" UNIQUE("invoice_prefix","invoice_seq"),
	CONSTRAINT "sales_invoice_no_uq" UNIQUE("invoice_no"),
	CONSTRAINT "sales_invoice_no_ck" CHECK ("sales"."invoice_no" = "sales"."invoice_prefix" || '-' || lpad("sales"."invoice_seq"::text, greatest(5, length("sales"."invoice_seq"::text)), '0')),
	CONSTRAINT "sales_subtotal_ck" CHECK ("sales"."subtotal_minor" > 0),
	CONSTRAINT "sales_discount_ck" CHECK ("sales"."discount_minor" >= 0 and "sales"."discount_minor" < "sales"."subtotal_minor"),
	CONSTRAINT "sales_total_ck" CHECK ("sales"."total_minor" = "sales"."subtotal_minor" - "sales"."discount_minor"),
	CONSTRAINT "sales_status_ck" CHECK ("sales"."status" in ('completed', 'partially_returned', 'returned', 'cancelled')),
	CONSTRAINT "sales_exchange_credit_ck" CHECK ("sales"."exchange_credit_minor" >= 0 and "sales"."exchange_credit_minor" <= "sales"."total_minor"),
	CONSTRAINT "sales_exchange_return_ck" CHECK ("sales"."exchange_credit_minor" = 0 or "sales"."exchange_of_return_id" is not null),
	CONSTRAINT "sales_staff_limit_ck" CHECK ("sales"."staff_limit_percent" is null or "sales"."staff_limit_percent" between 0 and 100),
	CONSTRAINT "sales_outage_ck" CHECK (("sales"."paper_invoice_no" is null) = ("sales"."outage_reason" is null) and ("sales"."paper_invoice_no" is null) = ("sales"."paper_date" is null)),
	CONSTRAINT "sales_paper_date_ck" CHECK ("sales"."paper_date" is null or "sales"."paper_date" <= "sales"."sold_on"),
	CONSTRAINT "sales_due_date_ck" CHECK ("sales"."due_date" is null),
	CONSTRAINT "sales_tax_ck" CHECK ("sales"."tax_minor" = 0)
);
--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"payment_id" uuid NOT NULL,
	"payment_kind" text NOT NULL,
	"sale_id" uuid,
	"purchase_id" uuid,
	"customer_return_id" uuid,
	"supplier_return_id" uuid,
	"sale_cancellation_id" uuid,
	"amount_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_allocations_payment_uq" UNIQUE("payment_id"),
	CONSTRAINT "payment_allocations_one_target_ck" CHECK (num_nonnulls("payment_allocations"."sale_id", "payment_allocations"."purchase_id", "payment_allocations"."customer_return_id", "payment_allocations"."supplier_return_id", "payment_allocations"."sale_cancellation_id") = 1),
	CONSTRAINT "payment_allocations_target_kind_ck" CHECK (("payment_allocations"."payment_kind" = 'sale_receipt' and "payment_allocations"."sale_id" is not null)
        or ("payment_allocations"."payment_kind" = 'customer_refund' and ("payment_allocations"."customer_return_id" is not null or "payment_allocations"."sale_cancellation_id" is not null))
        or ("payment_allocations"."payment_kind" = 'customer_refund_reversal' and "payment_allocations"."customer_return_id" is not null)
        or ("payment_allocations"."payment_kind" in ('purchase_payment', 'purchase_payment_reversal') and "payment_allocations"."purchase_id" is not null)
        or ("payment_allocations"."payment_kind" in ('supplier_refund', 'supplier_refund_reversal') and "payment_allocations"."supplier_return_id" is not null)),
	CONSTRAINT "payment_allocations_amount_ck" CHECK ("payment_allocations"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"payment_no" text NOT NULL,
	"paid_on" date NOT NULL,
	"direction" text NOT NULL,
	"kind" text NOT NULL,
	"customer_id" uuid,
	"supplier_id" uuid,
	"method" text DEFAULT 'cash' NOT NULL,
	"amount_minor" bigint NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "payments_payment_no_uq" UNIQUE("payment_no"),
	CONSTRAINT "payments_id_kind_amount_uq" UNIQUE("id","kind","amount_minor"),
	CONSTRAINT "payments_party_ck" CHECK (num_nonnulls("payments"."customer_id", "payments"."supplier_id") = 1),
	CONSTRAINT "payments_kind_direction_ck" CHECK (("payments"."direction" = 'in' and "payments"."kind" in ('sale_receipt', 'supplier_refund', 'customer_refund_reversal', 'purchase_payment_reversal'))
        or ("payments"."direction" = 'out' and "payments"."kind" in ('customer_refund', 'purchase_payment', 'supplier_refund_reversal'))),
	CONSTRAINT "payments_kind_party_ck" CHECK (("payments"."kind" in ('sale_receipt', 'customer_refund', 'customer_refund_reversal') and "payments"."customer_id" is not null)
        or ("payments"."kind" in ('purchase_payment', 'purchase_payment_reversal', 'supplier_refund', 'supplier_refund_reversal') and "payments"."supplier_id" is not null)),
	CONSTRAINT "payments_method_ck" CHECK ("payments"."method" = 'cash'),
	CONSTRAINT "payments_amount_ck" CHECK ("payments"."amount_minor" > 0)
);
--> statement-breakpoint
ALTER TABLE "customer_returns" ADD CONSTRAINT "customer_returns_sale_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_returns" ADD CONSTRAINT "customer_returns_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_returns" ADD CONSTRAINT "customer_returns_line_fk" FOREIGN KEY ("sale_line_id","sale_id","device_id","line_amount_minor") REFERENCES "public"."sale_lines"("id","sale_id","device_id","amount_minor") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_returns" ADD CONSTRAINT "customer_returns_voided_by_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_returns" ADD CONSTRAINT "customer_returns_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_approvals" ADD CONSTRAINT "sale_approvals_approved_by_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_approvals" ADD CONSTRAINT "sale_approvals_requested_by_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_cancellations" ADD CONSTRAINT "sale_cancellations_sale_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_cancellations" ADD CONSTRAINT "sale_cancellations_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_sale_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_lines" ADD CONSTRAINT "sale_lines_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_sold_by_fk" FOREIGN KEY ("sold_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_logo_file_id_fk" FOREIGN KEY ("logo_file_id") REFERENCES "public"."files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_exchange_of_return_id_fk" FOREIGN KEY ("exchange_of_return_id") REFERENCES "public"."customer_returns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_approval_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."sale_approvals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_fk" FOREIGN KEY ("payment_id","payment_kind","amount_minor") REFERENCES "public"."payments"("id","kind","amount_minor") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_sale_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_purchase_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_customer_return_id_fk" FOREIGN KEY ("customer_return_id") REFERENCES "public"."customer_returns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_supplier_return_id_fk" FOREIGN KEY ("supplier_return_id") REFERENCES "public"."supplier_returns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_sale_cancellation_id_fk" FOREIGN KEY ("sale_cancellation_id") REFERENCES "public"."sale_cancellations"("sale_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_created_by_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_returns_sale_line_uq" ON "customer_returns" USING btree ("sale_line_id") WHERE "customer_returns"."voided_at" is null;--> statement-breakpoint
CREATE INDEX "customer_returns_sale_id_idx" ON "customer_returns" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "customer_returns_device_id_idx" ON "customer_returns" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "customer_returns_returned_on_idx" ON "customer_returns" USING btree ("returned_on");--> statement-breakpoint
CREATE INDEX "sale_approvals_expires_at_idx" ON "sale_approvals" USING btree ("expires_at") WHERE "sale_approvals"."used_at" is null;--> statement-breakpoint
CREATE INDEX "sale_cancellations_cancelled_on_idx" ON "sale_cancellations" USING btree ("cancelled_on");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_lines_open_device_uq" ON "sale_lines" USING btree ("device_id") WHERE "sale_lines"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "sale_lines_device_id_idx" ON "sale_lines" USING btree ("device_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sales_exchange_of_return_uq" ON "sales" USING btree ("exchange_of_return_id") WHERE "sales"."exchange_of_return_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_approval_uq" ON "sales" USING btree ("approval_id") WHERE "sales"."approval_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_paper_invoice_uq" ON "sales" USING btree (lower(btrim("paper_invoice_no"))) WHERE "sales"."paper_invoice_no" is not null;--> statement-breakpoint
CREATE INDEX "sales_sold_on_idx" ON "sales" USING btree ("sold_on");--> statement-breakpoint
CREATE INDEX "sales_sold_by_sold_on_idx" ON "sales" USING btree ("sold_by","sold_on");--> statement-breakpoint
CREATE INDEX "sales_customer_sold_on_idx" ON "sales" USING btree ("customer_id","sold_on");--> statement-breakpoint
CREATE INDEX "sales_status_sold_on_idx" ON "sales" USING btree ("status","sold_on");--> statement-breakpoint
CREATE INDEX "payment_allocations_sale_id_idx" ON "payment_allocations" USING btree ("sale_id") WHERE "payment_allocations"."sale_id" is not null;--> statement-breakpoint
CREATE INDEX "payment_allocations_purchase_id_idx" ON "payment_allocations" USING btree ("purchase_id") WHERE "payment_allocations"."purchase_id" is not null;--> statement-breakpoint
CREATE INDEX "payment_allocations_customer_return_id_idx" ON "payment_allocations" USING btree ("customer_return_id") WHERE "payment_allocations"."customer_return_id" is not null;--> statement-breakpoint
CREATE INDEX "payment_allocations_supplier_return_id_idx" ON "payment_allocations" USING btree ("supplier_return_id") WHERE "payment_allocations"."supplier_return_id" is not null;--> statement-breakpoint
CREATE INDEX "payment_allocations_sale_cancellation_id_idx" ON "payment_allocations" USING btree ("sale_cancellation_id") WHERE "payment_allocations"."sale_cancellation_id" is not null;--> statement-breakpoint
CREATE INDEX "payments_paid_on_direction_idx" ON "payments" USING btree ("paid_on","direction");--> statement-breakpoint
CREATE INDEX "payments_customer_paid_on_idx" ON "payments" USING btree ("customer_id","paid_on");--> statement-breakpoint
CREATE INDEX "payments_supplier_paid_on_idx" ON "payments" USING btree ("supplier_id","paid_on");