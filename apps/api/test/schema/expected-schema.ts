// What the database must contain after the migrations, written from docs/06-database-design.md.
// The catalog test compares the real database with this list in both directions: an object that
// is here but not in the database fails, and so does one that is in the database but not here.
//
// Part 3a covers the access, settings and system tables. Parts 3b and 3c extend the list.

export type ExpectedTable = {
  /** Columns as `name type` with ` not null` where required, in any order. */
  readonly columns: readonly string[];
  /** Named constraints: primary key, unique, foreign key and check. */
  readonly constraints: readonly string[];
  /** Indexes that are not behind a constraint. */
  readonly indexes: readonly string[];
  readonly triggers: readonly string[];
  /** What bt_app may do, as PostgreSQL privilege names; column lists in brackets. */
  readonly grants: readonly string[];
};

const MASTER = [
  "created_at timestamp with time zone not null",
  "created_by uuid",
  "updated_at timestamp with time zone not null",
  "updated_by uuid",
  "version integer not null",
  "is_active boolean not null",
];

export const EXPECTED_TABLES: Readonly<Record<string, ExpectedTable>> = {
  users: {
    columns: [
      "id uuid not null",
      "name text not null",
      "login citext not null",
      "password_hash text not null",
      "role text not null",
      "must_change_password boolean not null",
      "password_changed_at timestamp with time zone",
      "temp_password_expires_at timestamp with time zone",
      "paused_until timestamp with time zone",
      "notices_acknowledged_at timestamp with time zone",
      "last_login_at timestamp with time zone",
      ...MASTER,
    ],
    constraints: [
      "users_pkey",
      "users_login_uq",
      "users_role_ck",
      "users_paused_staff_ck",
      "users_created_by_fk",
      "users_updated_by_fk",
    ],
    indexes: [],
    triggers: [],
    grants: ["SELECT", "INSERT", "UPDATE"],
  },
  user_permissions: {
    columns: [
      "user_id uuid not null",
      "permission text not null",
      "created_at timestamp with time zone not null",
    ],
    constraints: [
      "user_permissions_pkey",
      "user_permissions_user_id_fk",
      "user_permissions_permission_ck",
    ],
    indexes: [],
    triggers: [],
    grants: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  },
  sessions: {
    columns: [
      "id uuid not null",
      "token_hash bytea not null",
      "user_id uuid not null",
      "expires_at timestamp with time zone not null",
      "last_seen_at timestamp with time zone not null",
      "step_up_failures smallint not null",
      "stepped_up_at timestamp with time zone",
      "ip inet",
      "user_agent text",
      "created_at timestamp with time zone not null",
    ],
    constraints: ["sessions_pkey", "sessions_token_hash_uq", "sessions_user_id_fk"],
    indexes: ["sessions_user_id_idx", "sessions_expires_at_idx"],
    triggers: [],
    grants: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  },
  login_attempts: {
    columns: [
      "id uuid not null",
      "user_id uuid",
      "ip inet not null",
      "attempted_at timestamp with time zone not null",
      "succeeded boolean not null",
      "source text not null",
      "requested_by uuid",
    ],
    constraints: [
      "login_attempts_pkey",
      "login_attempts_user_id_fk",
      "login_attempts_requested_by_fk",
      "login_attempts_source_ck",
    ],
    indexes: [
      "login_attempts_user_ip_attempted_idx",
      "login_attempts_ip_attempted_idx",
      "login_attempts_user_attempted_idx",
      "login_attempts_requested_by_idx",
      "login_attempts_attempted_at_idx",
    ],
    triggers: [],
    grants: ["SELECT", "INSERT", "DELETE"],
  },
  login_challenges: {
    columns: [
      "id uuid not null",
      "token_hash bytea not null",
      "user_id uuid not null",
      "ip inet not null",
      "expires_at timestamp with time zone not null",
      "consumed_at timestamp with time zone",
      "created_at timestamp with time zone not null",
    ],
    constraints: [
      "login_challenges_pkey",
      "login_challenges_token_hash_uq",
      "login_challenges_user_id_fk",
    ],
    indexes: ["login_challenges_expires_at_idx"],
    triggers: [],
    grants: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  },
  user_totp: {
    columns: [
      "user_id uuid not null",
      "secret_encrypted bytea not null",
      "confirmed_at timestamp with time zone",
      "last_used_step bigint",
      "created_at timestamp with time zone not null",
    ],
    constraints: ["user_totp_pkey", "user_totp_user_id_fk"],
    indexes: [],
    triggers: [],
    grants: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  },
  user_backup_codes: {
    columns: [
      "user_id uuid not null",
      "code_hash bytea not null",
      "used_at timestamp with time zone",
      "created_at timestamp with time zone not null",
    ],
    constraints: ["user_backup_codes_pkey", "user_backup_codes_user_id_fk"],
    indexes: [],
    triggers: [],
    grants: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  },
  security_events: {
    columns: [
      "id uuid not null",
      "occurred_at timestamp with time zone not null",
      "kind text not null",
      "user_id uuid",
      "ip inet",
      "detail jsonb",
    ],
    constraints: ["security_events_pkey", "security_events_user_id_fk", "security_events_kind_ck"],
    indexes: ["security_events_occurred_at_idx", "security_events_user_occurred_idx"],
    triggers: [],
    grants: ["SELECT", "INSERT", "DELETE"],
  },
  business_settings: {
    columns: [
      "id boolean not null",
      "name text not null",
      "address text not null",
      "phone text not null",
      "logo_file_id uuid",
      "currency text not null",
      "timezone text not null",
      "warranty_text text not null",
      "terms_text text not null",
      "low_stock_threshold integer not null",
      "staff_price_limit_percent integer not null",
      "aging_days_1 integer not null",
      "aging_days_2 integer not null",
      "aging_days_3 integer not null",
      "version integer not null",
      "updated_at timestamp with time zone not null",
      "updated_by uuid",
    ],
    constraints: [
      "business_settings_pkey",
      "business_settings_single_row_ck",
      "business_settings_logo_file_id_fk",
      "business_settings_updated_by_fk",
      "business_settings_currency_ck",
      "business_settings_timezone_ck",
      "business_settings_low_stock_ck",
      "business_settings_price_limit_ck",
      "business_settings_aging_ck",
    ],
    indexes: [],
    triggers: [],
    grants: ["SELECT", "UPDATE"],
  },
  document_counters: {
    columns: [
      "key text not null",
      "prefix text not null",
      "next_value bigint not null",
      "pad_width integer not null",
    ],
    constraints: [
      "document_counters_pkey",
      "document_counters_key_ck",
      "document_counters_prefix_ck",
      "document_counters_next_value_ck",
    ],
    indexes: [],
    triggers: [],
    grants: ["SELECT", "UPDATE(prefix,next_value)"],
  },
  attribute_values: {
    columns: [
      "id uuid not null",
      "list text not null",
      "value text not null",
      "sort_order integer not null",
      "created_at timestamp with time zone not null",
    ],
    constraints: ["attribute_values_pkey", "attribute_values_list_ck", "attribute_values_value_ck"],
    indexes: ["attribute_values_list_value_uq"],
    triggers: [],
    grants: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  },
  files: {
    columns: [
      "id uuid not null",
      "sha256 bytea not null",
      "purpose text not null",
      "mime text not null",
      "deleted_at timestamp with time zone",
      "bytes integer not null",
      "storage_key text not null",
      "created_at timestamp with time zone not null",
      "created_by uuid",
    ],
    constraints: [
      "files_pkey",
      "files_storage_key_uq",
      "files_created_by_fk",
      "files_purpose_ck",
      "files_mime_ck",
      "files_deleted_ck",
      "files_bytes_ck",
    ],
    indexes: ["files_image_sha_uq"],
    triggers: [],
    grants: ["SELECT", "INSERT", "UPDATE(deleted_at)"],
  },
  idempotency_keys: {
    columns: [
      "user_id uuid not null",
      "key uuid not null",
      "route text not null",
      "request_hash bytea not null",
      "status_code integer",
      "response jsonb",
      "created_at timestamp with time zone not null",
    ],
    constraints: ["idempotency_keys_pkey", "idempotency_keys_user_id_fk"],
    indexes: ["idempotency_keys_created_at_idx"],
    triggers: [],
    grants: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  },
  audit_log: {
    columns: [
      "id uuid not null",
      "occurred_at timestamp with time zone not null",
      "actor_id uuid",
      "action text not null",
      "entity_type text not null",
      "entity_id uuid",
      "reference text not null",
      "reason text not null",
      "before jsonb",
      "after jsonb",
      "request_id text not null",
      "ip inet",
    ],
    constraints: ["audit_log_pkey", "audit_log_actor_id_fk"],
    indexes: [
      "audit_log_occurred_at_idx",
      "audit_log_entity_idx",
      "audit_log_actor_occurred_idx",
      "audit_log_action_occurred_idx",
    ],
    triggers: ["audit_log_set_time", "audit_log_immutable", "audit_log_no_truncate"],
    grants: ["SELECT", "INSERT"],
  },
  job_runs: {
    columns: [
      "id uuid not null",
      "job text not null",
      "started_at timestamp with time zone not null",
      "finished_at timestamp with time zone",
      "status text not null",
      "detail jsonb",
    ],
    constraints: ["job_runs_pkey", "job_runs_job_ck", "job_runs_status_ck"],
    indexes: ["job_runs_job_started_idx"],
    triggers: [],
    grants: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  },
};

export const EXPECTED_SEQUENCES: readonly string[] = [
  "adjustment_no_seq",
  "customer_code_seq",
  "customer_return_no_seq",
  "device_code_seq",
  "import_no_seq",
  "opening_no_seq",
  "payment_no_seq",
  "purchase_no_seq",
  "supplier_code_seq",
  "supplier_return_no_seq",
  "verification_no_seq",
];

/** Drizzle's own journal of applied migrations. The application reads it for the readiness check. */
export const MIGRATION_JOURNAL = "__drizzle_migrations";
