import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";

import { AuditModule } from "./modules/audit/audit.module.js";
import { CatalogModule } from "./modules/catalog/catalog.module.js";
import { FilesModule } from "./modules/files/files.module.js";
import { IamModule } from "./modules/iam/iam.module.js";
import { PartiesModule } from "./modules/parties/parties.module.js";
import { SettingsModule } from "./modules/settings/settings.module.js";
import { ClockModule } from "./platform/clock/clock.module.js";
import type { Config } from "./platform/config/config.js";
import { ConfigModule } from "./platform/config/config.module.js";
import { DbModule } from "./platform/db/db.module.js";
import { ProblemFilter } from "./platform/errors/problem.filter.js";
import { HealthModule } from "./platform/health/health.module.js";
import { HttpLimitsModule } from "./platform/http/http-limits.module.js";
import { IdempotencyModule } from "./platform/idempotency/idempotency.module.js";
import { LoggingModule } from "./platform/logging/logging.module.js";

/**
 * The whole application. The platform modules come first; each business module is added to
 * `imports` as its milestone is built (docs/13-delivery-plan.md).
 */
@Module({})
export class AppModule {
  static forRoot(config: Config): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        LoggingModule,
        ClockModule,
        DbModule,
        HealthModule,
        HttpLimitsModule,
        IdempotencyModule,
        AuditModule,
        IamModule,
        FilesModule,
        SettingsModule,
        CatalogModule,
        PartiesModule,
      ],
      // The one exception filter, for every route of every module.
      providers: [{ provide: APP_FILTER, useClass: ProblemFilter }],
    };
  }
}
