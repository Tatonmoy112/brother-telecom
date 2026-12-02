import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

// Applies the committed migrations (docs/11-deployment-operations.md §6). Used by the release
// step and by the tests' set-up, so what a release runs is what the tests have already run.
//
// It connects as the schema owner. The application itself never changes the schema.

export type MigrationResult = {
  /** How many migrations this run applied. Zero when the database was already current. */
  readonly applied: number;
  /** How many the database holds now. */
  readonly total: number;
};

const countApplied = async (pool: pg.Pool): Promise<number> => {
  const journal = await pool.query<{ exists: boolean }>(
    "SELECT to_regclass('public.__drizzle_migrations') IS NOT NULL AS exists",
  );
  if (journal.rows[0]?.exists !== true) {
    return 0;
  }
  const result = await pool.query<{ count: number }>(
    "SELECT count(*)::int AS count FROM public.__drizzle_migrations",
  );
  return result.rows[0]?.count ?? 0;
};

/**
 * Brings the database up to the migrations in `migrationsFolder`. All pending migrations run in
 * one transaction: either every one of them is applied, or the database is left as it was.
 */
export const applyMigrations = async (
  connectionString: string,
  migrationsFolder: string,
): Promise<MigrationResult> => {
  const pool = new pg.Pool({ connectionString, max: 1 });
  // A connection the server ends while idle must not stop the process with an unheard error.
  pool.on("error", () => undefined);
  try {
    const before = await countApplied(pool);
    await migrate(drizzle(pool), { migrationsFolder, migrationsSchema: "public" });
    const total = await countApplied(pool);
    return { applied: total - before, total };
  } finally {
    await pool.end();
  }
};
