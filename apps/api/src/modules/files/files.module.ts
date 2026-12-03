import { Module } from "@nestjs/common";

import type { Config } from "../../platform/config/config.js";
import { CONFIG } from "../../platform/config/config.module.js";
import { AuditModule } from "../audit/audit.module.js";

import { FilesController } from "./controllers/files.controller.js";
import { STORAGE } from "./files.tokens.js";
import { FilesService } from "./services/files.service.js";
import { createS3Storage } from "./services/s3-storage.js";

/** Stored files: image upload, re-encoding, storage and serving (ADR-0014). */
@Module({
  imports: [AuditModule],
  controllers: [FilesController],
  providers: [
    {
      provide: STORAGE,
      inject: [CONFIG],
      // Creating the adapter opens no connection. A missing bucket is created at the first
      // upload on a developer's machine and in tests; in production it must exist.
      useFactory: (config: Config) =>
        createS3Storage(config.storage, { canCreateBucket: config.nodeEnv !== "production" }),
    },
    FilesService,
  ],
  exports: [FilesService],
})
export class FilesModule {}
