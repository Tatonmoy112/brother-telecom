import { Module } from "@nestjs/common";

import { AuditModule } from "../audit/audit.module.js";

import { BrandsController } from "./controllers/brands.controller.js";
import { BrandsService } from "./services/brands.service.js";

/** The product catalog: brands, and with the next parts models and variants (docs/08-lld.md §5). */
@Module({
  imports: [AuditModule],
  controllers: [BrandsController],
  providers: [BrandsService],
})
export class CatalogModule {}
