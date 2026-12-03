import { Module } from "@nestjs/common";

import { AuditController } from "./controllers/audit.controller.js";
import { AuditHistoryService } from "./services/audit-history.service.js";
import { AuditService } from "./services/audit.service.js";

/**
 * The audit log: its one writer, which every module may import (docs/05-architecture.md B.3), and
 * the history the Owner reads.
 */
@Module({
  controllers: [AuditController],
  providers: [AuditService, AuditHistoryService],
  exports: [AuditService],
})
export class AuditModule {}
