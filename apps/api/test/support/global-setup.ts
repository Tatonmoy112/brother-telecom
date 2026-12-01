import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

// Runs once before the integration tests: creates a throwaway database on a real PostgreSQL 17,
// prepares it exactly as an operator prepares production (infra/compose/postgres-init/02-database.sql),
// applies the migrations as the migration role, and drops the database afterwards.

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

let dropDatabase: (() => Promise<void>) | undefined;

export const setup = async (): Promise<void> => {
  const admin = adminUrl();
  await connectOrExplain(admin);

  const database = `bt_test_${randomBytes(6).toString("hex")}`;
  await run(
    admin,
    `CREATE DATABASE ${database} TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER builtin LOCALE 'C.UTF-8'`,
  );

  const adminInDatabase = urlFor(admin, "postgres", new URL(admin).password, database);
  await run(
    adminInDatabase,
    readFileSync(fromRepoRoot("infra/compose/postgres-init/02-database.sql"), "utf8"),
  );

  const migratorUrl = urlFor(admin, "bt_migrator", "bt_migrator_local", database);
  const migrator = new pg.Pool({ connectionString: migratorUrl, max: 1 });
  try {
    await migrate(drizzle(migrator), {
      migrationsFolder: fromRepoRoot("apps/api/drizzle"),
      migrationsSchema: "public",
    });
  } finally {
    await migrator.end();
  }

  process.env["BT_TEST_APP_URL"] = urlFor(admin, "bt_app", "bt_app_local", database);
  process.env["BT_TEST_MIGRATOR_URL"] = migratorUrl;

  dropDatabase = async () => {
    await run(admin, `DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  };
};

export const teardown = async (): Promise<void> => {
  await dropDatabase?.();
};
