import { Inject, Injectable } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import type { Request } from "express";

import { needsStepUp } from "../../../platform/access/route-access.decorators.js";
import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { STEP_UP_WINDOW_MS } from "../iam.constants.js";

import { findRequestUser } from "./current-user.decorator.js";

/**
 * The rule of the password re-entry: it must have been entered in this session in the last ten
 * minutes, otherwise `STEP_UP_REQUIRED`. The guard below applies it to a whole route; a command
 * that needs it only for some of what it can do applies it itself, before it writes anything.
 */
export const assertSteppedUp = (user: { readonly steppedUpAt: Date | null }, now: Date): void => {
  const enteredAt = user.steppedUpAt?.getTime();
  if (enteredAt === undefined || now.getTime() - enteredAt >= STEP_UP_WINDOW_MS) {
    throw new AppError("STEP_UP_REQUIRED");
  }
};

/**
 * The third guard (docs/09-security.md §2.6, docs/08-lld.md §6.2a): a route marked `@StepUp()` is
 * served only when the password was entered again in this session in the last ten minutes. It
 * runs after the permission guard, so nobody is asked for a password for something they may not
 * do; and before the route itself, so a refused request has reserved no idempotency key.
 */
@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  canActivate(context: ExecutionContext): boolean {
    if (!needsStepUp(context.getHandler(), context.getClass())) {
      return true;
    }
    const user = findRequestUser(context.switchToHttp().getRequest<Request>());
    if (user === undefined) {
      throw new AppError("AUTH_REQUIRED");
    }
    assertSteppedUp(user, this.clock.now());
    return true;
  }
}
