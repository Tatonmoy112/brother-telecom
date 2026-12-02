import { randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type pg from "pg";

import { classifyDatabaseError } from "../errors/database-error.js";
import type { DatabaseFaultKind } from "../errors/database-error.js";
import { createLimiter } from "../limiter/limiter.js";

import * as schema from "./schema/index.js";
import { RELAXED_DURABILITY, SNAPSHOT_SETTINGS, TIMEOUT_PROFILES } from "./timeouts.js";
import type { TimeoutProfile } from "./timeouts.js";

// The two ways the application talks to the database (docs/08-lld.md §1.2):
// `transaction` for a command, `snapshot` for reads that must agree with each other.
//
// Neither starts a transaction inside another. Work that calls `transaction` again gets a second,
// separate connection and transaction; nothing in the design needs that, so do not do it.

/** The handle the work receives: every statement made through it runs on the one connection. */
export type Tx = NodePgDatabase<typeof schema>;

type TransactionOptions = {
  /** Longer limits for an import or a worker job (docs/06-database-design.md §7.1). */
  readonly timeouts?: TimeoutProfile;
  /** Do not wait for a standby at commit. Only for writes whose loss costs nothing. */
  readonly relaxedDurability?: boolean;
};

export type Database = {
  /**
   * Runs the work in one `READ COMMITTED` transaction: committed when the work returns, rolled
   * back when it throws, and the error passed on unchanged. A deadlock or a serialisation failure
   * is tried again, so the work must be safe to run more than once. Nothing else is retried.
   */
  readonly transaction: <T>(
    work: (tx: Tx) => Promise<T>,
    options?: TransactionOptions,
  ) => Promise<T>;
  /**
   * Runs the work in one `REPEATABLE READ, READ ONLY` transaction, so all its statements see the
   * same data. For the Dashboard, reports and exports. Only a few run at once; one that waits too
   * long for its turn is refused with `SERVICE_UNAVAILABLE`.
   */
  readonly snapshot: <T>(work: (tx: Tx) => Promise<T>) => Promise<T>;
};

export type DatabaseSettings = {
  /** How many snapshots may run at once. Three of the API's ten connections. */
  readonly snapshotLimit?: number;
  /** How long a snapshot may wait for its turn. */
  readonly snapshotWaitMs?: number;
  /** Told before each retry, so the boundary can log what should never happen. */
  readonly onRetry?: (kind: DatabaseFaultKind, attempt: number) => void;
};

const SNAPSHOT_LIMIT = 3;
const SNAPSHOT_WAIT_MS = 10_000;
/** A deadlock or serialisation failure is retried up to three times: four attempts in all. */
const MAX_RETRIES = 3;
const RETRYABLE: ReadonlySet<DatabaseFaultKind> = new Set(["deadlock", "serialization_failure"]);

const BEGIN_COMMAND = "BEGIN ISOLATION LEVEL READ COMMITTED";
const BEGIN_SNAPSHOT = "BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY";

type Attempt<T> = {
  readonly begin: string;
  /** A limit on the whole transaction other than the session's. Set before BEGIN: see timeouts.ts. */
  readonly transactionTimeout?: string | undefined;
  /** Settings for this transaction only, applied as SET LOCAL. */
  readonly local: Readonly<Record<string, string>>;
  readonly work: (tx: Tx) => Promise<T>;
};

/** Sends ROLLBACK. Says whether the connection answered and can therefore be used again. */
const rollBack = async (client: pg.PoolClient): Promise<boolean> => {
  try {
    await client.query("ROLLBACK");
    return true;
  } catch {
    // The connection is gone, and the server has rolled the transaction back by itself.
    return false;
  }
};

/** Puts the session's own transaction limit back. Says whether the connection is clean again. */
const restoreTransactionTimeout = async (client: pg.PoolClient): Promise<boolean> => {
  try {
    await client.query("RESET transaction_timeout");
    return true;
  } catch {
    return false;
  }
};

/** BEGIN, the settings, the work, COMMIT. */
const runTransaction = async <T>(client: pg.PoolClient, attempt: Attempt<T>): Promise<T> => {
  if (attempt.transactionTimeout !== undefined) {
    await client.query("SELECT set_config('transaction_timeout', $1, false)", [
      attempt.transactionTimeout,
    ]);
  }
  await client.query(attempt.begin);
  for (const [name, value] of Object.entries(attempt.local)) {
    // The same as SET LOCAL, with the value sent as a parameter.
    await client.query("SELECT set_config($1, $2, true)", [name, value]);
  }
  const result = await attempt.work(drizzle(client, { schema }));
  await client.query("COMMIT");
  return result;
};

/**
 * One transaction on one connection, from BEGIN to COMMIT or ROLLBACK.
 * The connection goes back to the pool only when it is known to be clean; otherwise it is closed.
 */
const attemptOnce = async <T>(pool: pg.Pool, attempt: Attempt<T>): Promise<T> => {
  const client = await pool.connect();
  // While a connection is lent out, the pool does not listen to it. The server can end it at any
  // moment (an idle-transaction limit, a restart); without this listener that would stop the process.
  let serverError: Error | undefined;
  const remember = (error: Error): void => {
    serverError ??= error;
  };
  client.on("error", remember);

  let isReusable = false;
  try {
    const result = await runTransaction(client, attempt);
    isReusable = true;
    return result;
  } catch (error) {
    const isLost = classifyDatabaseError(error)?.kind === "connection_lost";
    isReusable = !isLost && (await rollBack(client));
    // When the server said why it ended the connection, that is the cause; what the driver
    // reports afterwards ("connection terminated") is only the consequence.
    throw isLost && serverError !== undefined ? serverError : error;
  } finally {
    if (isReusable && attempt.transactionTimeout !== undefined) {
      isReusable = await restoreTransactionTimeout(client);
    }
    client.off("error", remember);
    client.release(isReusable ? undefined : true);
  }
};

const withRetries = async <T>(
  attempt: () => Promise<T>,
  onRetry: DatabaseSettings["onRetry"],
): Promise<T> => {
  for (let retries = 0; ; retries += 1) {
    try {
      return await attempt();
    } catch (error) {
      const kind = classifyDatabaseError(error)?.kind;
      if (kind === undefined || !RETRYABLE.has(kind) || retries >= MAX_RETRIES) {
        throw error;
      }
      onRetry?.(kind, retries + 1);
      // A short, uneven pause, so two commands that collided do not collide again in step.
      await sleep(randomInt(10, 50) * (retries + 1));
    }
  }
};

export const createDatabase = (pool: pg.Pool, settings: DatabaseSettings = {}): Database => {
  const snapshots = createLimiter({
    limit: settings.snapshotLimit ?? SNAPSHOT_LIMIT,
    waitMs: settings.snapshotWaitMs ?? SNAPSHOT_WAIT_MS,
  });

  return {
    transaction: (work, options = {}) => {
      const profile =
        options.timeouts === undefined ? undefined : TIMEOUT_PROFILES[options.timeouts];
      const attempt = {
        begin: BEGIN_COMMAND,
        transactionTimeout: profile?.transactionTimeout,
        local: {
          ...profile?.local,
          ...(options.relaxedDurability === true ? RELAXED_DURABILITY : {}),
        },
        work,
      };
      return withRetries(() => attemptOnce(pool, attempt), settings.onRetry);
    },
    // The place is taken before a connection is, so a waiting report holds nothing.
    snapshot: (work) =>
      snapshots.run(() =>
        attemptOnce(pool, { begin: BEGIN_SNAPSHOT, local: SNAPSHOT_SETTINGS, work }),
      ),
  };
};
