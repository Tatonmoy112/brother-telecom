import { parseArgs } from "node:util";

import { AuditService } from "./modules/audit/services/audit.service.js";
import { recoverOwner, RecoveryRefused } from "./modules/iam/recover-owner.js";
import { createPasswordHasher } from "./modules/iam/services/password-hasher.js";
import { systemClock } from "./platform/clock/clock.js";
import { createDatabase } from "./platform/db/database.js";
import { createIdGenerator } from "./platform/db/id-generator.js";
import { createPool } from "./platform/db/pool.js";
import { describeError } from "./platform/logging/describe-error.js";
import { createLogger } from "./platform/logging/logger.js";
import { readConfigOrExit } from "./read-config.js";

// `node dist/recover-owner.js --login <name> --operator <name>` (the script `owner:recover`): the
// Owner recovery tool of docs/09-security.md §2.1 and docs/11-deployment-operations.md §9. Run it
// only after the call back and the recovery phrase. It gives the named Owner a temporary password
// and clears their authenticator.
//
// The password is written once, to this terminal, and never to the log.

const config = readConfigOrExit();
const logger = createLogger({ level: "info", release: config.releaseVersion });

const { values } = parseArgs({
  options: { login: { type: "string" }, operator: { type: "string" } },
  strict: false,
});
const { login, operator } = values;
if (typeof login !== "string" || typeof operator !== "string") {
  logger.fatal("Usage: node dist/recover-owner.js --login <name> --operator <name>");
  process.exit(1);
}

const pool = createPool({
  connectionString: config.database.url,
  max: 2,
  applicationName: "bt-recover-owner",
});
const newId = createIdGenerator(systemClock);

try {
  const recovered = await recoverOwner(
    {
      database: createDatabase(pool),
      clock: systemClock,
      newId,
      hasher: createPasswordHasher(),
      audit: new AuditService(newId),
    },
    { login, operator },
  );
  logger.info(
    { userId: recovered.userId },
    "owner recovered; the password is temporary, expires in 72 hours and must be changed at sign-in",
  );
  process.stdout.write(`Temporary password: ${recovered.temporaryPassword}\n`);
} catch (error) {
  if (error instanceof RecoveryRefused) {
    logger.fatal({ reason: error.reason }, error.message);
  } else {
    logger.fatal({ err: describeError(error) }, "the owner could not be recovered");
  }
  process.exitCode = 1;
} finally {
  await pool.end();
}
