import { Module } from "@nestjs/common";

import { AuditModule } from "../audit/audit.module.js";

import { SuppliersController } from "./controllers/suppliers.controller.js";
import { SuppliersService } from "./services/suppliers.service.js";

/** Suppliers, and with the next parts customers (docs/08-lld.md §5). */
@Module({
  imports: [AuditModule],
  controllers: [SuppliersController],
  providers: [SuppliersService],
})
export class PartiesModule {}
