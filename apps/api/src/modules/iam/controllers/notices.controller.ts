import { acknowledgeNoticesRequestSchema } from "@bt/contracts";
import type { SecurityNoticeResponse } from "@bt/contracts";
import { Body, Controller, Get, HttpCode, Inject, Post } from "@nestjs/common";

import { OwnerOnly } from "../../../platform/access/route-access.decorators.js";
import { CurrentUser } from "../guards/current-user.decorator.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { NoticesService } from "../services/notices.service.js";

/**
 * The Owner's security notice (API-AUTH-18, 19). The web application reads it after an Owner
 * signs in and whenever it loads; sign-in itself does not carry it.
 */
@OwnerOnly()
@Controller("auth/notices")
export class NoticesController {
  constructor(@Inject(NoticesService) private readonly notices: NoticesService) {}

  @Get()
  read(@CurrentUser() user: RequestUser): Promise<SecurityNoticeResponse> {
    return this.notices.read(user);
  }

  /** Marks the notice as read, as far as the newest line that was shown. */
  @Post("acknowledge")
  @HttpCode(204)
  async acknowledge(@Body() body: unknown, @CurrentUser() user: RequestUser): Promise<void> {
    const { through } = acknowledgeNoticesRequestSchema.parse(body);
    await this.notices.acknowledge(user, through);
  }
}
