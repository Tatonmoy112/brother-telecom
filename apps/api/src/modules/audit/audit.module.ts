import { Module } from "@nestjs/common";

import { AuditService } from "./services/audit.service.js";

/** The audit log. Every module may import it (docs/05-architecture.md B.3). */
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
