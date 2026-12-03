import { Module } from "@nestjs/common";

import { AuditModule } from "../audit/audit.module.js";
import { FilesModule } from "../files/files.module.js";

import { BrandsController } from "./controllers/brands.controller.js";
import { ModelsController } from "./controllers/models.controller.js";
import { VariantsController } from "./controllers/variants.controller.js";
import { BrandsService } from "./services/brands.service.js";
import { ModelsService } from "./services/models.service.js";
import { VariantsService } from "./services/variants.service.js";

/** The product catalog: brands, models and variants (docs/08-lld.md §5). */
@Module({
  imports: [AuditModule, FilesModule],
  controllers: [BrandsController, ModelsController, VariantsController],
  providers: [BrandsService, ModelsService, VariantsService],
  // The settings module asks for the values used on variants (the lookups of the forms).
  exports: [VariantsService],
})
export class CatalogModule {}
