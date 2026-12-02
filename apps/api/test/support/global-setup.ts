import { applyMigrations } from "../../src/platform/db/migrate.js";

import { createPreparedDatabase, MIGRATIONS_FOLDER } from "./test-database.js";

// Runs once before the integration tests: creates a throwaway database on a real PostgreSQL 17,
// applies the migrations with the same function the release step uses, and drops the database
// afterwards.

let dropDatabase: (() => Promise<void>) | undefined;

export const setup = async (): Promise<void> => {
  const database = await createPreparedDatabase();
  dropDatabase = database.drop;

  await applyMigrations(database.migratorUrl, MIGRATIONS_FOLDER);

  process.env["BT_TEST_APP_URL"] = database.appUrl;
  process.env["BT_TEST_MIGRATOR_URL"] = database.migratorUrl;
};

export const teardown = async (): Promise<void> => {
  await dropDatabase?.();
};
