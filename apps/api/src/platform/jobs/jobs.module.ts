import { Global, Module } from "@nestjs/common";
import type pg from "pg";

import type { Clock } from "../clock/clock.js";
import { CLOCK } from "../clock/clock.module.js";
import type { Config } from "../config/config.js";
import { CONFIG } from "../config/config.module.js";
import type { Database } from "../db/database.js";
import { DATABASE, NEW_ID, POOL } from "../db/db.module.js";
import type { IdGenerator } from "../db/id-generator.js";
import type { Logger } from "../logging/logger.js";
import { LOGGER } from "../logging/logging.module.js";

import { createAlerter } from "./alert.js";
import type { Alerter } from "./alert.js";
import { createJobRunner } from "./job-runner.js";
import type { JobRunner } from "./job-runner.js";

export const JOB_RUNNER = Symbol("JOB_RUNNER");
const ALERTER = Symbol("ALERTER");

type RunnerDependencies = [pg.Pool, Database, Clock, IdGenerator, Logger, Alerter];

/** The job runner and its alerter. Imported by the worker; the API does not run jobs. */
@Global()
@Module({
  providers: [
    {
      provide: ALERTER,
      inject: [CONFIG, LOGGER],
      useFactory: (config: Config, logger: Logger): Alerter =>
        createAlerter({ url: config.alertWebhookUrl, release: config.releaseVersion, logger }),
    },
    {
      provide: JOB_RUNNER,
      inject: [POOL, DATABASE, CLOCK, NEW_ID, LOGGER, ALERTER],
      useFactory: (
        ...[pool, database, clock, newId, logger, alert]: RunnerDependencies
      ): JobRunner => createJobRunner({ pool, database, clock, newId, logger, alert }),
    },
  ],
  exports: [JOB_RUNNER],
})
export class JobsModule {}
