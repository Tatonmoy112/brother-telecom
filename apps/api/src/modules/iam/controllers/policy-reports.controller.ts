import { cspReportRequestSchema } from "@bt/contracts";
import { Body, Controller, HttpCode, Inject, Post, UseGuards } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";

import { Public } from "../../../platform/access/route-access.decorators.js";
import { PolicyReportsService } from "../services/policy-reports.service.js";

/**
 * Where browsers send policy-violation reports (API-SET-08). The pages name this address in
 * their `Reporting-Endpoints` header; nobody signs in to use it, and a browser ignores the answer.
 *
 * The limit of sixty requests a minute for each address is the guard's (`ThrottlerModule` in the
 * module); the limit of 8 KB is the body parser's (`configure-app.ts`). Both act before this code.
 */
@Controller("csp-reports")
export class PolicyReportsController {
  constructor(@Inject(PolicyReportsService) private readonly reports: PolicyReportsService) {}

  @Post()
  @Public()
  @UseGuards(ThrottlerGuard)
  @HttpCode(204)
  async receive(@Body() body: unknown): Promise<void> {
    await this.reports.record(cspReportRequestSchema.parse(body));
  }
}
