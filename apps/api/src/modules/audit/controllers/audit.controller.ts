import { auditExportQuerySchema, auditListQuerySchema, idSchema } from "@bt/contracts";
import type { AuditEntryDetail, AuditListResponse } from "@bt/contracts";
import { Controller, Get, Inject, Param, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { Requires, StepUp } from "../../../platform/access/route-access.decorators.js";
import { beginAttachment, writeChunk } from "../../../platform/http/attachment.js";
import { ExportLimit } from "../../../platform/http/export-limit.js";
import { assertSameOriginFetch } from "../../../platform/http/same-origin-fetch.js";
import { AuditHistoryService } from "../services/audit-history.service.js";

/**
 * The audit history (API-AUD-01 to 03; SRS FR-AUD-004). Reading it needs `settings.manage`, which
 * in version 1 only an Owner holds (docs/09-security.md §3.1). There is no route that changes or
 * removes an entry, and there never will be (FR-AUD-003).
 */
@Controller("audit")
@Requires("settings.manage")
export class AuditController {
  constructor(@Inject(AuditHistoryService) private readonly history: AuditHistoryService) {}

  @Get()
  list(@Query() query: unknown): Promise<AuditListResponse> {
    return this.history.list(auditListQuerySchema.parse(query));
  }

  /**
   * The list as a CSV file. Before this code runs, the guards have asked for the permission, for
   * the password entered again in the last ten minutes, and counted the export against the user's
   * ten in ten minutes. Declared before `:id`, so that "export" is not taken for an ID.
   */
  @Get("export")
  @StepUp()
  @ExportLimit()
  async export(
    @Query() query: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    assertSameOriginFetch(request);
    await this.history.export(auditExportQuerySchema.parse(query), {
      begin: (fileName) => {
        beginAttachment(response, { fileName, contentType: "text/csv; charset=utf-8" });
      },
      write: (text) => writeChunk(response, text),
    });
    response.end();
  }

  @Get(":id")
  find(@Param("id") id: string): Promise<AuditEntryDetail> {
    return this.history.find(idSchema.parse(id));
  }
}
