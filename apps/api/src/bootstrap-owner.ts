import { AuditService } from "./modules/audit/services/audit.service.js";
import { bootstrapOwner, BootstrapRefused } from "./modules/iam/bootstrap-owner.js";
import { createPasswordHasher } from "./modules/iam/services/password-hasher.js";
import { systemClock } from "./platform/clock/clock.js";
import { createDatabase } from "./platform/db/database.js";
import { createIdGenerator } from "./platform/db/id-generator.js";
import { createPool } from "./platform/db/pool.js";
import { describeError } from "./platform/logging/describe-error.js";
import { createLogger } from "./platform/logging/logger.js";
import { readConfigOrExit } from "./read-config.js";

// `node dist/bootstrap-owner.js`: creates the first Owner, once, during the first deployment
// (docs/09-security.md §2.1, docs/11-deployment-operations.md §3). The login name and a temporary
// password come from two environment variables, which the operator removes afterwards.
//
// Nothing here prints the password: not on success, not in an error.

const LOGIN_VARIABLE = "INITIAL_OWNER_LOGIN";
const PASSWORD_VARIABLE = "INITIAL_OWNER_PASSWORD";

const config = readConfigOrExit();
const logger = createLogger({ level: "info", release: config.releaseVersion });

const login = process.env[LOGIN_VARIABLE];
const password = process.env[PASSWORD_VARIABLE];
if (login === undefined || login === "" || password === undefined || password === "") {
  logger.fatal(`${LOGIN_VARIABLE} and ${PASSWORD_VARIABLE} must both be set.`);
  process.exit(1);
}

const pool = createPool({
  connectionString: config.database.url,
  max: 2,
  applicationName: "bt-bootstrap-owner",
});
const newId = createIdGenerator(systemClock);

try {
  const created = await bootstrapOwner(
    {
      database: createDatabase(pool),
      clock: systemClock,
      newId,
      hasher: createPasswordHasher(),
      audit: new AuditService(newId),
    },
    { login, password },
  );
  logger.info(
    { userId: created.id },
    "first owner created; the password is temporary and must be changed at first sign-in",
  );
} catch (error) {
  if (error instanceof BootstrapRefused) {
    logger.fatal({ reason: error.reason }, error.message);
  } else {
    logger.fatal({ err: describeError(error) }, "the first owner could not be created");
  }
  process.exitCode = 1;
} finally {
  await pool.end();
}
