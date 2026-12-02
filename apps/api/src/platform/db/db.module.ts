import { Global, Inject, Injectable, Module } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import type pg from "pg";

import { CLOCK } from "../clock/clock.module.js";
import type { Config } from "../config/config.js";
import { CONFIG } from "../config/config.module.js";
import { describeError } from "../logging/describe-error.js";
import type { Logger } from "../logging/logger.js";
import { LOGGER } from "../logging/logging.module.js";

import { createDatabase } from "./database.js";
import type { Database } from "./database.js";
import { createIdGenerator } from "./id-generator.js";
import { createPool } from "./pool.js";

export const POOL = Symbol("POOL");
export const DATABASE = Symbol("DATABASE");
/** Makes the primary key of a new row: `IdGenerator`. */
export const NEW_ID = Symbol("NEW_ID");

/** Closes the pool when the application stops, after the last request has been answered. */
@Injectable()
class PoolCloser implements OnApplicationShutdown {
  constructor(@Inject(POOL) private readonly pool: pg.Pool) {}

  async onApplicationShutdown(): Promise<void> {
    if (!this.pool.ended) {
      await this.pool.end();
    }
  }
}

@Global()
@Module({
  providers: [
    {
      provide: POOL,
      inject: [CONFIG, LOGGER],
      useFactory: (config: Config, logger: Logger): pg.Pool =>
        createPool(
          {
            connectionString: config.database.url,
            max: config.database.poolMax,
            applicationName: `bt-${config.appMode}`,
          },
          (error) => {
            logger.warn({ err: describeError(error) }, "idle database connection lost");
          },
        ),
    },
    {
      provide: DATABASE,
      inject: [POOL, LOGGER],
      useFactory: (pool: pg.Pool, logger: Logger): Database =>
        createDatabase(pool, {
          // The lock order of docs/06-database-design.md §7 should make this impossible.
          onRetry: (kind, attempt) => {
            logger.error({ kind, attempt }, "transaction retried");
          },
        }),
    },
    { provide: NEW_ID, inject: [CLOCK], useFactory: createIdGenerator },
    PoolCloser,
  ],
  exports: [POOL, DATABASE, NEW_ID],
})
export class DbModule {}
