import type { OwnSessionsResponse, SessionsEndedResponse } from "@bt/contracts";
import { Controller, Delete, Get, Inject } from "@nestjs/common";

import { SignedIn, StepUp } from "../../../platform/access/route-access.decorators.js";
import { CurrentUser } from "../guards/current-user.decorator.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { OwnSessionsService } from "../services/own-sessions.service.js";

/** A user's own sessions (API-AUTH-12, 13). */
@Controller("auth/sessions")
export class SessionsController {
  constructor(@Inject(OwnSessionsService) private readonly ownSessions: OwnSessionsService) {}

  @Get()
  @SignedIn()
  async list(@CurrentUser() user: RequestUser): Promise<OwnSessionsResponse> {
    return { items: await this.ownSessions.list(user) };
  }

  @Delete()
  @SignedIn()
  @StepUp()
  async endOthers(@CurrentUser() user: RequestUser): Promise<SessionsEndedResponse> {
    return { ended: await this.ownSessions.endOthers(user) };
  }
}
