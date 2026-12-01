import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./access.js";
import { bytea, createdAt, id, inet, instant } from "./columns.js";

// System tables (docs/06-database-design.md §4.9).

/** Stored files. A file is immutable: replacing a logo creates a new row. */
export const files = pgTable(
  "files",
  {
    id: id(),
    sha256: bytea("sha256").notNull(),
    // Decides who may read the file and how it is cached (docs/09-security.md §3.2).
    purpose: text("purpose").notNull(),
    mime: text("mime").notNull(),
    // Import files only: set when the stored object is removed after 30 days. The row stays.
    deletedAt: instant("deleted_at"),
    bytes: integer("bytes").notNull(),
    storageKey: text("storage_key").notNull(),
    createdAt: createdAt(),
    createdBy: uuid("created_by"),
  },
  (table) => [
    unique("files_storage_key_uq").on(table.storageKey),
    foreignKey({
      name: "files_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    check(
      "files_purpose_ck",
      sql`${table.purpose} in ('logo', 'product_image', 'import_source', 'import_error_report')`,
    ),
    check(
      "files_mime_ck",
      sql`(${table.purpose} in ('logo', 'product_image') and ${table.mime} in ('image/png', 'image/jpeg', 'image/webp')) or (${table.purpose} in ('import_source', 'import_error_report') and ${table.mime} in ('text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))`,
    ),
    check(
      "files_deleted_ck",
      sql`${table.deletedAt} is null or ${table.purpose} in ('import_source', 'import_error_report')`,
    ),
    check("files_bytes_ck", sql`${table.bytes} > 0`),
    // An image is stored once per purpose. Import files are never de-duplicated.
    uniqueIndex("files_image_sha_uq")
      .on(table.purpose, table.sha256)
      .where(sql`${table.purpose} in ('logo', 'product_image')`),
  ],
);

/** One row per idempotency key, reserved by the first statement of the command's transaction. */
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    userId: uuid("user_id").notNull(),
    key: uuid("key").notNull(),
    route: text("route").notNull(),
    requestHash: bytea("request_hash").notNull(),
    // Null only inside the transaction that is still running, which no other session can see.
    statusCode: integer("status_code"),
    response: jsonb("response"),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ name: "idempotency_keys_pkey", columns: [table.userId, table.key] }),
    foreignKey({
      name: "idempotency_keys_user_id_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }),
    index("idempotency_keys_created_at_idx").on(table.createdAt),
  ],
);

/** The audit history. Append-only: triggers in the hand-written migration refuse every change. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    // Overwritten by a trigger with the database clock, so the application cannot backdate.
    occurredAt: instant("occurred_at").notNull().defaultNow(),
    actorId: uuid("actor_id"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    reference: text("reference").notNull(),
    reason: text("reason").notNull().default(""),
    before: jsonb("before"),
    after: jsonb("after"),
    requestId: text("request_id").notNull(),
    ip: inet("ip"),
  },
  (table) => [
    foreignKey({
      name: "audit_log_actor_id_fk",
      columns: [table.actorId],
      foreignColumns: [users.id],
    }),
    index("audit_log_occurred_at_idx").on(table.occurredAt),
    index("audit_log_entity_idx").on(table.entityType, table.entityId),
    index("audit_log_actor_occurred_idx").on(table.actorId, table.occurredAt),
    index("audit_log_action_occurred_idx").on(table.action, table.occurredAt),
  ],
);

/** The outcome of each scheduled job (docs/08-lld.md §9). */
export const jobRuns = pgTable(
  "job_runs",
  {
    id: id(),
    job: text("job").notNull(),
    startedAt: instant("started_at").notNull(),
    finishedAt: instant("finished_at"),
    status: text("status").notNull(),
    // For reconciliation: the IDs of failing assertions and a count each. Never row contents.
    detail: jsonb("detail"),
  },
  (table) => [
    check(
      "job_runs_job_ck",
      sql`${table.job} in ('reconciliation', 'audit_digest', 'backup_dump', 'purge_sessions', 'purge_security_events', 'purge_idempotency', 'import_file_removal', 'clock_check')`,
    ),
    check("job_runs_status_ck", sql`${table.status} in ('running', 'succeeded', 'failed')`),
    index("job_runs_job_started_idx").on(table.job, table.startedAt),
  ],
);
