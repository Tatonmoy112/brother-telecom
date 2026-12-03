import { Module } from "@nestjs/common";

import { AuditModule } from "../audit/audit.module.js";
import { CatalogModule } from "../catalog/catalog.module.js";
import { FilesModule } from "../files/files.module.js";

import { LookupsController } from "./controllers/lookups.controller.js";
import { SettingsController } from "./controllers/settings.controller.js";
import { SettingsService } from "./services/settings.service.js";

/** The shop's settings and the lookups of every form (docs/08-lld.md §5). */
@Module({
  imports: [AuditModule, CatalogModule, FilesModule],
  controllers: [SettingsController, LookupsController],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
