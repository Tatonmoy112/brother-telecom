import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import pg from "pg";

// Creates a throwaway database on the local PostgreSQL 17, prepared exactly as an operator prepares
// production (infra/compose/postgres-init/02-database.sql) and not yet migrated.

const fromRepoRoot = (path: string): string =>
  fileURLToPath(new URL(`../../../../${path}`, import.meta.url));

const DEFAULT_ADMIN_URL = "postgres://postgres:postgres_local@localhost:5432/postgres";

const adminUrl = (): string => {
  const envFile = fromRepoRoot(".env");
  if (process.env["DATABASE_ADMIN_URL"] === undefined && existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
  return process.env["DATABASE_ADMIN_URL"] ?? DEFAULT_ADMIN_URL;
};

const urlFor = (base: string, user: string, password: string, database: string): string => {
  const url = new URL(base);
  url.username = user;
  url.password = password;
  url.pathname = `/${database}`;
  return url.toString();
};

const run = async (connectionString: string, sql: string): Promise<void> => {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
};

const connectOrExplain = async (connectionString: string): Promise<void> => {
  try {
    await run(connectionString, "select 1");
  } catch (error) {
    throw new Error(
      "The integration tests need PostgreSQL. Start it with `corepack pnpm services:up`, or set " +
        "DATABASE_ADMIN_URL in .env when it listens on another port.",
      { cause: error },
    );
  }
};

export type PreparedDatabase = {
  /** The address for the application role, `bt_app`. */
  readonly appUrl: string;
  /** The address for the schema owner, `bt_migrator`. */
  readonly migratorUrl: string;
  readonly drop: () => Promise<void>;
};

/** The folder of committed migrations. */
export const MIGRATIONS_FOLDER = fromRepoRoot("apps/api/drizzle");

export const createPreparedDatabase = async (): Promise<PreparedDatabase> => {
  const admin = adminUrl();
  await connectOrExplain(admin);

  const database = `bt_test_${randomBytes(6).toString("hex")}`;
  await run(
    admin,
    `CREATE DATABASE ${database} TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER builtin LOCALE 'C.UTF-8'`,
  );
  await run(
    urlFor(admin, "postgres", new URL(admin).password, database),
    readFileSync(fromRepoRoot("infra/compose/postgres-init/02-database.sql"), "utf8"),
  );

  return {
    appUrl: urlFor(admin, "bt_app", "bt_app_local", database),
    migratorUrl: urlFor(admin, "bt_migrator", "bt_migrator_local", database),
    drop: async () => {
      await run(admin, `DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    },
  };
};
