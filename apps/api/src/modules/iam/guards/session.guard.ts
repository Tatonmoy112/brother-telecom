import { Inject, Injectable } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";

import {
  accessOf,
  BEFORE_PASSWORD_CHANGE,
  BEFORE_SECOND_FACTOR,
} from "../../../platform/access/route-access.decorators.js";
import { setRequestActor } from "../../../platform/context/request-context.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { SESSION_COOKIE } from "../iam.constants.js";
import { SessionService } from "../services/session.service.js";

import { attachUser } from "./current-user.decorator.js";

/**
 * The guard every request passes (docs/08-lld.md §6.2). A route is refused without a live session
 * unless it is marked `@Public()`. A signed-in user who must first change their password, or an
 * Owner who must first set up an authenticator, reaches only the routes marked for that.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const access = accessOf(context.getHandler(), context.getClass());
    if (access.some((declared) => declared.kind === "public")) {
      return true;
    }
    const request = context.switchToHttp().getRequest<Request>();
    const cookies = request.cookies as Readonly<Record<string, unknown>> | undefined;
    const session = await this.sessions.authenticate(cookies?.[SESSION_COOKIE]);
    if (session === undefined) {
      throw new AppError("AUTH_REQUIRED");
    }

    // The request is this user's from here on: audit entries and the log line carry them.
    setRequestActor(session.user.id);
    attachUser(request, session.user);

    if (session.user.mustChangePassword && !this.isMarked(BEFORE_PASSWORD_CHANGE, context)) {
      throw new AppError("PASSWORD_CHANGE_REQUIRED");
    }
    if (session.needsSecondFactor && !this.isMarked(BEFORE_SECOND_FACTOR, context)) {
      throw new AppError("SECOND_FACTOR_REQUIRED");
    }
    return true;
  }

  /** True when the route's handler, or its controller, carries the marking. */
  private isMarked(marking: string, context: ExecutionContext): boolean {
    return (
      this.reflector.getAllAndOverride<boolean | undefined>(marking, [
        context.getHandler(),
        context.getClass(),
      ]) === true
    );
  }
}
