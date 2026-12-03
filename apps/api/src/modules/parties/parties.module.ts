import { Module } from "@nestjs/common";

import { AuditModule } from "../audit/audit.module.js";

import { CustomersController } from "./controllers/customers.controller.js";
import { SuppliersController } from "./controllers/suppliers.controller.js";
import { CustomersService } from "./services/customers.service.js";
import { SuppliersService } from "./services/suppliers.service.js";

/** Suppliers and customers (docs/08-lld.md §5). */
@Module({
  imports: [AuditModule],
  controllers: [SuppliersController, CustomersController],
  providers: [SuppliersService, CustomersService],
})
export class PartiesModule {}
