import { loginRequestSchema, loginVerifyRequestSchema } from "@bt/contracts";
import type { LoginResponse, SessionUser } from "@bt/contracts";
import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import {
  AllowedBeforePasswordChange,
  AllowedBeforeSecondFactor,
  Public,
} from "../../../platform/access/route-access.decorators.js";
import { CurrentUser } from "../guards/current-user.decorator.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from "../iam.constants.js";
import type { IssuedSession } from "../services/session-issuer.service.js";
import { SessionService } from "../services/session.service.js";
import { SignInVerifyService } from "../services/sign-in-verify.service.js";
import { SignInService } from "../services/sign-in.service.js";

const toSessionUser = (user: RequestUser): SessionUser => ({
  id: user.id,
  name: user.name,
  login: user.login,
  role: user.role,
  permissions: [...user.permissions],
  mustChangePassword: user.mustChangePassword,
});

/** The token leaves the server here and only here: in a cookie scripts cannot read. */
const setSessionCookie = (response: Response, session: IssuedSession): void => {
  response.cookie(SESSION_COOKIE, session.token, {
    ...SESSION_COOKIE_OPTIONS,
    expires: session.expiresAt,
  });
};

/** Sign-in in its one or two steps, sign-out and the current user (API-AUTH-01 to 03, 10). */
@Controller("auth")
export class AuthController {
  constructor(
    @Inject(SignInService) private readonly signInService: SignInService,
    @Inject(SignInVerifyService) private readonly signInVerify: SignInVerifyService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  @Post("login")
  @Public()
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    const result = await this.signInService.signIn(loginRequestSchema.parse(body), {
      userAgent: request.headers["user-agent"],
    });
    if (result.kind === "code_required") {
      return { codeRequired: true, pendingToken: result.pendingToken };
    }
    setSessionCookie(response, result);
    return { user: result.user };
  }

  /** An Owner's second step: the pending token of the first, and a code. */
  @Post("login/verify")
  @Public()
  @HttpCode(200)
  async verify(
    @Body() body: unknown,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LoginResponse> {
    const session = await this.signInVerify.verify(loginVerifyRequestSchema.parse(body), {
      userAgent: request.headers["user-agent"],
    });
    setSessionCookie(response, session);
    return { user: session.user };
  }

  @Post("logout")
  @AllowedBeforePasswordChange()
  @AllowedBeforeSecondFactor()
  @HttpCode(204)
  async logout(
    @CurrentUser() user: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.sessions.signOut(user);
    response.clearCookie(SESSION_COOKIE, SESSION_COOKIE_OPTIONS);
  }

  @Get("me")
  @AllowedBeforePasswordChange()
  @AllowedBeforeSecondFactor()
  me(@CurrentUser() user: RequestUser): SessionUser {
    return toSessionUser(user);
  }
}
