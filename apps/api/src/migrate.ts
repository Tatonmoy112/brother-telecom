import { fileURLToPath } from "node:url";

import { applyMigrations } from "./platform/db/migrate.js";
import { describeError } from "./platform/logging/describe-error.js";
import { createLogger } from "./platform/logging/logger.js";

// The release step's command: `node dist/migrate.js`. It runs before the new containers start and
// needs one variable, the schema owner's address. It deliberately does not read `DATABASE_URL`:
// the application's own role must never be used to change the schema.

const VARIABLE = "DATABASE_MIGRATION_URL";

const isDatabaseUrl = (value: string): boolean =>
  URL.canParse(value) && ["postgres:", "postgresql:"].includes(new URL(value).protocol);

const logger = createLogger({
  level: "info",
  release: process.env["RELEASE_VERSION"] ?? "unknown",
});

const address = process.env[VARIABLE];
if (address === undefined || !isDatabaseUrl(address)) {
  // The value is not repeated: it holds a password.
  logger.fatal(`${VARIABLE} must be the postgres:// address of the schema owner.`);
  process.exit(1);
}

try {
  // The migrations folder lies beside `dist/` in the image and beside `src/` in the repository.
  const folder = fileURLToPath(new URL("../drizzle", import.meta.url));
  const result = await applyMigrations(address, folder);
  logger.info(result, "migrated");
} catch (error) {
  // `describeError` leaves out a database error's own message, which can name the server.
  logger.fatal({ err: describeError(error) }, "migration failed");
  process.exitCode = 1;
}
