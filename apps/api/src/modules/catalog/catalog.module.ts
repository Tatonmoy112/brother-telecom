import { Module } from "@nestjs/common";

import { AuditModule } from "../audit/audit.module.js";
import { FilesModule } from "../files/files.module.js";

import { BrandsController } from "./controllers/brands.controller.js";
import { ModelsController } from "./controllers/models.controller.js";
import { BrandsService } from "./services/brands.service.js";
import { ModelsService } from "./services/models.service.js";

/** The product catalog: brands and models, and with the next part variants (docs/08-lld.md §5). */
@Module({
  imports: [AuditModule, FilesModule],
  controllers: [BrandsController, ModelsController],
  providers: [BrandsService, ModelsService],
})
export class CatalogModule {}
