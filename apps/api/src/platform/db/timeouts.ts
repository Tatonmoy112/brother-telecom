// The exceptions to the session limits (docs/06-database-design.md §7.1). An exception holds for one
// transaction and never reaches the next user of the connection. The ordinary limits are in
// session-settings.ts.
//
// The two kinds of limit are changed in two different ways, because PostgreSQL treats them
// differently (seen on PostgreSQL 17):
// - a statement limit can be changed inside the transaction with SET LOCAL, and ends with it;
// - the limit on the whole transaction is fixed when the transaction begins. Changing it inside
//   has no effect, so it is set on the session before BEGIN and put back after the transaction.

type LocalSettings = Readonly<Record<string, string>>;

type TimeoutProfileLimits = {
  /** The limit on the whole transaction: set before BEGIN. */
  readonly transactionTimeout: string;
  /** Set inside the transaction with SET LOCAL. */
  readonly local: LocalSettings;
};

/** Work that is allowed to run longer than a command, by name. */
export const TIMEOUT_PROFILES = {
  /** An opening-stock import: thousands of rows in one transaction. */
  import: { transactionTimeout: "300s", local: { statement_timeout: "60s" } },
  /** A scheduled job of the worker. */
  job: { transactionTimeout: "600s", local: { statement_timeout: "300s" } },
} as const satisfies Record<string, TimeoutProfileLimits>;

export type TimeoutProfile = keyof typeof TIMEOUT_PROFILES;

/** Reports, exports and the Dashboard: one statement may take longer. */
export const SNAPSHOT_SETTINGS: LocalSettings = { statement_timeout: "120s" };

/**
 * Writes whose loss costs nothing (`sessions.last_seen_at`, `login_attempts`, `security_events`)
 * do not wait for a standby, so a slow standby cannot slow every request.
 */
export const RELAXED_DURABILITY: LocalSettings = { synchronous_commit: "off" };
