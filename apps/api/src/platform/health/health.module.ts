import { Module } from "@nestjs/common";

import { HealthController } from "./health.controller.js";
import { SHIPPED_MIGRATIONS } from "./health.tokens.js";
import { shippedMigrations } from "./readiness.js";

export { SHIPPED_MIGRATIONS } from "./health.tokens.js";

@Module({
  controllers: [HealthController],
  providers: [{ provide: SHIPPED_MIGRATIONS, useFactory: shippedMigrations }],
})
export class HealthModule {}
