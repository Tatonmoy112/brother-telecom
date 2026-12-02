-- A place for the secret of an authenticator replacement that is under way (docs/06-database-design.md
-- §4.1, TBL-user_totp; SRS FR-AUTH-024). Both columns may be empty, so the previous release keeps
-- working. No grant changes: `bt_app` already holds UPDATE on the table.

SET lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "user_totp" ADD COLUMN "pending_secret_encrypted" "bytea";--> statement-breakpoint
ALTER TABLE "user_totp" ADD COLUMN "pending_created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_totp" ADD CONSTRAINT "user_totp_pending_ck" CHECK (("user_totp"."pending_secret_encrypted" is null) = ("user_totp"."pending_created_at" is null) and ("user_totp"."pending_secret_encrypted" is null or "user_totp"."confirmed_at" is not null));
