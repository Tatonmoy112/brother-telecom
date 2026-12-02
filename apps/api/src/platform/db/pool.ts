import pg from "pg";

import { sessionOptions } from "./session-settings.js";

// The connection pool of the API and of the worker (docs/06-database-design.md §7.1, rule 2).

// How values arrive from the database, for every query of this process.
// Money is `bigint` end to end: the driver's default would hand `int8` over as text.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => BigInt(value));
// A business date is a calendar day, not an instant: the driver's default would turn it into
// midnight in the server's own time zone, which is a different day for part of every night.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export type PoolSettings = {
  /** The application role's address (`DATABASE_URL`). */
  readonly connectionString: string;
  /** The most connections this process may hold (`DATABASE_POOL_MAX`). */
  readonly max: number;
  /** Shown in `pg_stat_activity`, so the API's and the worker's connections can be told apart. */
  readonly applicationName: string;
  /** How long a request waits for a connection. Shortened only by tests. */
  readonly connectionTimeoutMs?: number;
};

const CONNECTION_TIMEOUT_MS = 5000;
/** A connection is replaced after 30 minutes, so none outlives a change of the cluster for long. */
const MAX_LIFETIME_SECONDS = 1800;

/**
 * Opens the pool. Every connection carries the session limits of session-settings.ts.
 *
 * `onIdleError` is told when the server ends a connection nobody is using (a restart, a
 * switch-over). The pool has already dropped that connection; without a listener the error would
 * stop the process.
 */
export const createPool = (
  settings: PoolSettings,
  onIdleError: (error: Error) => void = () => undefined,
): pg.Pool => {
  const pool = new pg.Pool({
    connectionString: settings.connectionString,
    options: sessionOptions(),
    max: settings.max,
    application_name: settings.applicationName,
    connectionTimeoutMillis: settings.connectionTimeoutMs ?? CONNECTION_TIMEOUT_MS,
    keepAlive: true,
    maxLifetimeSeconds: MAX_LIFETIME_SECONDS,
  });
  pool.on("error", onIdleError);
  return pool;
};
