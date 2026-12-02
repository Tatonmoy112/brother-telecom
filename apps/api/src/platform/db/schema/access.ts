import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { bytea, citext, createdAt, id, inet, instant } from "./columns.js";

// Access tables (docs/06-database-design.md §4.1). Owned by the `iam` module.
// Every constraint and index is named here: the API maps the names to error codes.

export const users = pgTable(
  "users",
  {
    id: id(),
    name: text("name").notNull(),
    login: citext("login").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull(),
    mustChangePassword: boolean("must_change_password").notNull().default(true),
    passwordChangedAt: instant("password_changed_at"),
    tempPasswordExpiresAt: instant("temp_password_expires_at"),
    pausedUntil: instant("paused_until"),
    noticesAcknowledgedAt: instant("notices_acknowledged_at"),
    lastLoginAt: instant("last_login_at"),
    createdAt: createdAt(),
    // Null for the first Owner, who is created by an operator command.
    createdBy: uuid("created_by"),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    version: integer("version").notNull().default(1),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [
    unique("users_login_uq").on(table.login),
    check("users_role_ck", sql`${table.role} in ('owner', 'staff')`),
    // Only a staff account is ever paused by throttling; an Owner is slowed, never refused.
    check("users_paused_staff_ck", sql`${table.pausedUntil} is null or ${table.role} = 'staff'`),
    foreignKey({
      name: "users_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [table.id as AnyPgColumn],
    }),
    foreignKey({
      name: "users_updated_by_fk",
      columns: [table.updatedBy],
      foreignColumns: [table.id as AnyPgColumn],
    }),
  ],
);

export const userPermissions = pgTable(
  "user_permissions",
  {
    userId: uuid("user_id").notNull(),
    permission: text("permission").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ name: "user_permissions_pkey", columns: [table.userId, table.permission] }),
    foreignKey({
      name: "user_permissions_user_id_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }),
    // The permission list of docs/09-security.md §3.1.
    check(
      "user_permissions_permission_ck",
      sql`${table.permission} in ('sales.create', 'purchase.create', 'catalog.manage', 'inventory.adjust', 'sales.refund', 'cost.view', 'reports.view', 'settings.manage', 'users.manage')`,
    ),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    // HMAC of the cookie token: a copy of the database alone cannot forge or look up a session.
    tokenHash: bytea("token_hash").notNull(),
    userId: uuid("user_id").notNull(),
    expiresAt: instant("expires_at").notNull(),
    lastSeenAt: instant("last_seen_at").notNull(),
    stepUpFailures: smallint("step_up_failures").notNull().default(0),
    steppedUpAt: instant("stepped_up_at"),
    ip: inet("ip"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (table) => [
    unique("sessions_token_hash_uq").on(table.tokenHash),
    foreignKey({
      name: "sessions_user_id_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }),
    index("sessions_user_id_idx").on(table.userId),
    index("sessions_expires_at_idx").on(table.expiresAt),
  ],
);

export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: id(),
    // Null when the typed login matched nobody. The typed login itself is never stored.
    userId: uuid("user_id"),
    ip: inet("ip").notNull(),
    attemptedAt: instant("attempted_at").notNull().defaultNow(),
    succeeded: boolean("succeeded").notNull(),
    source: text("source").notNull().default("sign_in"),
    // The seller who sent a failed approval: it is counted against them, not the named Owner.
    requestedBy: uuid("requested_by"),
  },
  (table) => [
    foreignKey({
      name: "login_attempts_user_id_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "login_attempts_requested_by_fk",
      columns: [table.requestedBy],
      foreignColumns: [users.id],
    }),
    check(
      "login_attempts_source_ck",
      sql`${table.source} in ('sign_in', 'approval') and (${table.source} = 'approval') = (${table.requestedBy} is not null)`,
    ),
    index("login_attempts_user_ip_attempted_idx").on(table.userId, table.ip, table.attemptedAt),
    index("login_attempts_ip_attempted_idx").on(table.ip, table.attemptedAt),
    index("login_attempts_user_attempted_idx").on(table.userId, table.attemptedAt),
    index("login_attempts_requested_by_idx")
      .on(table.requestedBy, table.attemptedAt)
      .where(sql`${table.source} = 'approval'`),
    index("login_attempts_attempted_at_idx").on(table.attemptedAt),
  ],
);

export const loginChallenges = pgTable(
  "login_challenges",
  {
    id: id(),
    tokenHash: bytea("token_hash").notNull(),
    userId: uuid("user_id").notNull(),
    // The second step must come from the same address as the first.
    ip: inet("ip").notNull(),
    expiresAt: instant("expires_at").notNull(),
    consumedAt: instant("consumed_at"),
    createdAt: createdAt(),
  },
  (table) => [
    unique("login_challenges_token_hash_uq").on(table.tokenHash),
    foreignKey({
      name: "login_challenges_user_id_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }),
    index("login_challenges_expires_at_idx").on(table.expiresAt),
  ],
);

export const userTotp = pgTable(
  "user_totp",
  {
    userId: uuid("user_id").primaryKey(),
    secretEncrypted: bytea("secret_encrypted").notNull(),
    confirmedAt: instant("confirmed_at"),
    // The last accepted 30-second step, so a code is never accepted twice.
    lastUsedStep: bigint("last_used_step", { mode: "bigint" }),
    createdAt: createdAt(),
    // The secret of a replacement that is under way (a new phone). Sign-in never reads it: the
    // confirmed secret stays in force until a code from the new app confirms this one.
    pendingSecretEncrypted: bytea("pending_secret_encrypted"),
    pendingCreatedAt: instant("pending_created_at"),
  },
  (table) => [
    foreignKey({
      name: "user_totp_user_id_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }),
    // A pending secret is whole (with its time), and exists only beside a confirmed one.
    check(
      "user_totp_pending_ck",
      sql`(${table.pendingSecretEncrypted} is null) = (${table.pendingCreatedAt} is null) and (${table.pendingSecretEncrypted} is null or ${table.confirmedAt} is not null)`,
    ),
  ],
);

export const userBackupCodes = pgTable(
  "user_backup_codes",
  {
    userId: uuid("user_id").notNull(),
    codeHash: bytea("code_hash").notNull(),
    usedAt: instant("used_at"),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ name: "user_backup_codes_pkey", columns: [table.userId, table.codeHash] }),
    foreignKey({
      name: "user_backup_codes_user_id_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }),
  ],
);

export const securityEvents = pgTable(
  "security_events",
  {
    id: id(),
    occurredAt: instant("occurred_at").notNull().defaultNow(),
    kind: text("kind").notNull(),
    userId: uuid("user_id"),
    ip: inet("ip"),
    // A route pattern or policy directive. Never a typed login, a password or a request body.
    detail: jsonb("detail"),
  },
  (table) => [
    foreignKey({
      name: "security_events_user_id_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }),
    check(
      "security_events_kind_ck",
      sql`${table.kind} in ('login_failed', 'login_refused', 'account_paused', 'owner_delayed', 'forbidden', 'csp_report', 'new_address', 'approval_failed', 'clock_drift')`,
    ),
    index("security_events_occurred_at_idx").on(table.occurredAt),
    index("security_events_user_occurred_idx").on(table.userId, table.occurredAt),
  ],
);
