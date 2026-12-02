import { Controller, Get, Header, Inject, Res } from "@nestjs/common";
import type { Response } from "express";
import type pg from "pg";

import { POOL } from "../db/db.module.js";
import type { Logger } from "../logging/logger.js";
import { LOGGER } from "../logging/logging.module.js";

import { SHIPPED_MIGRATIONS } from "./health.tokens.js";
import { checkReadiness } from "./readiness.js";
import type { ShippedMigrations } from "./readiness.js";

/**
 * The health endpoints (docs/07-api-specification.md §2.11). They answer with one word and nothing
 * else: no version, no reason. The reason goes to the log. `/api/health/jobs` joins them with the
 * job runner.
 */
@Controller("api/health")
export class HealthController {
  constructor(
    @Inject(POOL) private readonly pool: pg.Pool,
    @Inject(SHIPPED_MIGRATIONS) private readonly shipped: ShippedMigrations,
    @Inject(LOGGER) private readonly logger: Logger,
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
}
