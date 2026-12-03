import {
  businessSettingsUpdateSchema,
  inventorySettingsUpdateSchema,
  invoicingSettingsUpdateSchema,
} from "@bt/contracts";
import type { SettingsResponse } from "@bt/contracts";
import { Body, Controller, Get, Inject, Patch, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { Requires, StepUp } from "../../../platform/access/route-access.decorators.js";
import { readIfMatch } from "../../../platform/versioning/if-match.js";
import { CurrentUser } from "../../iam/guards/current-user.decorator.js";
import type { RequestUser } from "../../iam/guards/current-user.decorator.js";
import { SettingsService } from "../services/settings.service.js";

/** The answer of every route here: all settings, with their version as the entity tag. */
const withVersion = (response: Response, settings: SettingsResponse): SettingsResponse => {
  response.setHeader("ETag", `"${String(settings.version)}"`);
  return settings;
};

/**
 * The shop's settings (API-SET-01 to 04). Reading and every edit need `settings.manage`; an edit
 * also needs the password entered again lately, and the version it was made against.
 */
@Controller("settings")
@Requires("settings.manage")
export class SettingsController {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  @Get()
  async read(@Res({ passthrough: true }) response: Response): Promise<SettingsResponse> {
    return withVersion(response, await this.settings.read());
  }

  @Patch("business")
  @StepUp()
  async updateBusiness(
    @Req() request: Request,
    @Body() body: unknown,
    @CurrentUser() actor: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SettingsResponse> {
    const edit = {
      actor,
      version: readIfMatch(request.headers["if-match"]),
      body: businessSettingsUpdateSchema.parse(body),
    };
    return withVersion(response, await this.settings.updateBusiness(edit));
  }

  @Patch("invoicing")
  @StepUp()
  async updateInvoicing(
    @Req() request: Request,
    @Body() body: unknown,
    @CurrentUser() actor: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SettingsResponse> {
    const edit = {
      actor,
      version: readIfMatch(request.headers["if-match"]),
      body: invoicingSettingsUpdateSchema.parse(body),
    };
    return withVersion(response, await this.settings.updateInvoicing(edit));
  }

  @Patch("inventory")
  @StepUp()
  async updateInventory(
    @Req() request: Request,
    @Body() body: unknown,
    @CurrentUser() actor: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SettingsResponse> {
    const edit = {
      actor,
      version: readIfMatch(request.headers["if-match"]),
      body: inventorySettingsUpdateSchema.parse(body),
    };
    return withVersion(response, await this.settings.updateInventory(edit));
  }
}
