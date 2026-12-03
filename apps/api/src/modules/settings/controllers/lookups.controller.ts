import type { LookupsResponse } from "@bt/contracts";
import { Controller, Get, Inject } from "@nestjs/common";

import { SignedIn } from "../../../platform/access/route-access.decorators.js";
import { SettingsService } from "../services/settings.service.js";

/**
 * What every signed-in user's forms need (API-SET-05): the business name, the suggestion lists
 * and today's business date. Nothing else of the settings is given here.
 */
@Controller("lookups")
export class LookupsController {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  @Get()
  @SignedIn()
  read(): Promise<LookupsResponse> {
    return this.settings.lookups();
  }
}
