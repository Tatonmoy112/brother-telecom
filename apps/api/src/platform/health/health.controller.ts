import { Controller, Get, Header, Inject, Res } from "@nestjs/common";
import type { Response } from "express";
import type pg from "pg";

import { Public } from "../access/route-access.decorators.js";
import type { Clock } from "../clock/clock.js";
import { CLOCK } from "../clock/clock.module.js";
import { POOL } from "../db/db.module.js";
import { jobsAreHealthy } from "../jobs/job-health.js";
import { describeError } from "../logging/describe-error.js";
import type { Logger } from "../logging/logger.js";
import { LOGGER } from "../logging/logging.module.js";

import { SHIPPED_MIGRATIONS } from "./health.tokens.js";
import { checkReadiness } from "./readiness.js";
import type { ShippedMigrations } from "./readiness.js";

/**
 * The health endpoints (docs/07-api-specification.md §2.11). They answer with one word and nothing
 * else: no version, no reason. The reason goes to the log.
 */
@Public()
@Controller("api/health")
export class HealthController {
  constructor(
    @Inject(POOL) private readonly pool: pg.Pool,
    @Inject(SHIPPED_MIGRATIONS) private readonly shipped: ShippedMigrations,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The process is running. Touches nothing else, so it stays true when the database is down. */
  @Get("live")
  @Header("Content-Type", "text/plain; charset=utf-8")
  live(): string {
    return "ok";
  }

  @Get("ready")
  @Header("Content-Type", "text/plain; charset=utf-8")
  async ready(@Res({ passthrough: true }) response: Response): Promise<string> {
    const readiness = await checkReadiness(this.pool, this.shipped);
    if (readiness.isReady) {
      return "ok";
    }
    this.logger.warn({ reason: readiness.reason, kind: readiness.kind }, "not ready");
    response.status(503);
    return "unavailable";
  }

  /**
   * The worker is doing its work: every scheduled job has succeeded lately. Kept apart from
   * `ready`, so that a late job never blocks a release.
   */
  @Get("jobs")
  @Header("Content-Type", "text/plain; charset=utf-8")
  async jobs(@Res({ passthrough: true }) response: Response): Promise<string> {
    const isHealthy = await jobsAreHealthy(this.pool, this.clock).catch((error: unknown) => {
      this.logger.warn({ err: describeError(error) }, "job health could not be read");
      return false;
    });
    if (isHealthy) {
      return "ok";
    }
    response.status(503);
    return "unavailable";
  }
}
