import { totpConfirmRequestSchema, totpEnrolRequestSchema } from "@bt/contracts";
import type { TotpConfirmResponse, TotpEnrolResponse } from "@bt/contracts";
import { Body, Controller, HttpCode, Inject, Post } from "@nestjs/common";

import { AllowedBeforeSecondFactor } from "../../../platform/access/route-access.decorators.js";
import { CurrentUser } from "../guards/current-user.decorator.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { SecondFactorService } from "../services/second-factor.service.js";

/**
 * An Owner's authenticator app (API-AUTH-14, 15). Both routes are open to an Owner who has no
 * authenticator yet, because this is how they get one; the password change, when one is due,
 * still comes first.
 */
@Controller("auth/totp")
export class TotpController {
  constructor(@Inject(SecondFactorService) private readonly secondFactor: SecondFactorService) {}

  @Post("enrol")
  @AllowedBeforeSecondFactor()
  @HttpCode(200)
  enrol(@Body() body: unknown, @CurrentUser() user: RequestUser): Promise<TotpEnrolResponse> {
    // A first enrolment sends nothing; the two fields are for replacing a confirmed authenticator.
    totpEnrolRequestSchema.parse(body ?? {});
    return this.secondFactor.enrol(user);
  }

  @Post("confirm")
  @AllowedBeforeSecondFactor()
  @HttpCode(200)
  confirm(@Body() body: unknown, @CurrentUser() user: RequestUser): Promise<TotpConfirmResponse> {
    const { code } = totpConfirmRequestSchema.parse(body);
    return this.secondFactor.confirm(user, code);
  }
}
