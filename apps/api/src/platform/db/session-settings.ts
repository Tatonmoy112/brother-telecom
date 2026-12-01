/**
 * The settings every database connection of the application carries (docs/06-database-design.md §7.1).
 *
 * They are sent as connection options, so they hold for each connection however the pool opens it,
 * and they live in code where they are reviewed. A migration cannot set them, and the role defaults
 * the operator sets are only the second line.
 */
const SESSION_SETTINGS = {
  /** A command that cannot get a row lock fails instead of queueing behind a stuck transaction. */
  lock_timeout: "5s",
  /** No single statement may run away. */
  statement_timeout: "15s",
  /** A transaction that has stopped talking is ended and releases its locks. */
  idle_in_transaction_session_timeout: "15s",
  /** The upper bound on any command. */
  transaction_timeout: "60s",
  /** Timestamps read the same everywhere; business dates never come from the session clock. */
  TimeZone: "UTC",
} as const;

/** The settings as the `options` parameter of a PostgreSQL connection: `-c name=value …`. */
export const sessionOptions = (): string =>
  Object.entries(SESSION_SETTINGS)
    .map(([name, value]) => `-c ${name}=${value}`)
    .join(" ");
