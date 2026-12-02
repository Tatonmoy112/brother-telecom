import { setTimeout as sleep } from "node:timers/promises";

import type pg from "pg";

import journal from "../../../drizzle/meta/_journal.json" with { type: "json" };
import { classifyDatabaseError } from "../errors/database-error.js";

// Whether this process can serve requests (docs/11-deployment-operations.md §7): the database
// answers, and it holds exactly the migrations this code was built with. A release migrates first
// and starts the new containers afterwards, so a mismatch means the wrong image met the database.

export type ShippedMigrations = {
  /** How many migrations the code contains. */
  readonly count: number;
  /** The creation time of the newest one, as the migration journal records it. */
  readonly latest: bigint;
};

/** The migrations in this build, read from the journal that is compiled into it. */
export const shippedMigrations = (): ShippedMigrations => ({
  count: journal.entries.length,
  latest: BigInt(journal.entries.at(-1)?.when ?? 0),
});

export type Readiness =
  | { readonly isReady: true }
  | {
      readonly isReady: false;
      readonly reason: "database" | "timeout" | "migrations";
      readonly kind?: string;
    };

const READY: Readiness = { isReady: true };
/** A monitor must have its answer quickly, whatever the database is doing. */
const ANSWER_WITHIN_MS = 2000;

const compare = async (pool: pg.Pool, shipped: ShippedMigrations): Promise<Readiness> => {
  try {
    const result = await pool.query<{ count: number; latest: bigint | null }>(
      "SELECT count(*)::int AS count, max(created_at) AS latest FROM __drizzle_migrations",
    );
    const applied = result.rows[0];
    const isSame = applied?.count === shipped.count && applied.latest === shipped.latest;
    return isSame ? READY : { isReady: false, reason: "migrations" };
  } catch (error) {
    const kind = classifyDatabaseError(error)?.kind;
    return { isReady: false, reason: "database", ...(kind === undefined ? {} : { kind }) };
  }
};

export const checkReadiness = async (
  pool: pg.Pool,
  shipped: ShippedMigrations,
): Promise<Readiness> => {
  const timer = new AbortController();
  try {
    return await Promise.race([
      compare(pool, shipped),
      sleep(ANSWER_WITHIN_MS, undefined, { signal: timer.signal }).then((): Readiness => ({
        isReady: false,
        reason: "timeout",
      })),
    ]);
  } finally {
    timer.abort();
  }
};
