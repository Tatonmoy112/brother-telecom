import { systemClock } from "./platform/clock/clock.js";
import { createDatabase } from "./platform/db/database.js";
import { createIdGenerator } from "./platform/db/id-generator.js";
import { createPool } from "./platform/db/pool.js";
import { createAlerter } from "./platform/jobs/alert.js";
import { createJobRunner } from "./platform/jobs/job-runner.js";
import { createLogger } from "./platform/logging/logger.js";
import { readConfigOrExit } from "./read-config.js";
import { reconciliationJob } from "./worker/reconciliation/job.js";

// `node dist/reconcile.js`: runs the reconciliation once, now, exactly as the nightly job does
// (a `job_runs` row, the alert on failure). For the restore and switch-over procedures of
// docs/11-deployment-operations.md. Exit code 0 when every check passes, 1 otherwise.

const config = readConfigOrExit();
const logger = createLogger({ level: config.logLevel, release: config.releaseVersion });
const pool = createPool({
  connectionString: config.database.url,
  max: 2,
  applicationName: "bt-reconcile",
});

try {
  const runner = createJobRunner({
    pool,
    database: createDatabase(pool),
    clock: systemClock,
    newId: createIdGenerator(systemClock),
    logger,
    alert: createAlerter({ url: config.alertWebhookUrl, release: config.releaseVersion, logger }),
  });
  const outcome = await runner.run(reconciliationJob);
  // `skipped` means the worker is running it at this moment: not a pass.
  process.exitCode = outcome === "succeeded" ? 0 : 1;
} finally {
  await pool.end();
}
