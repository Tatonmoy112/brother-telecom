import { Inject, Injectable } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import type { Request } from "express";

import { accessOf } from "../../../platform/access/route-access.decorators.js";
import type { RouteAccess } from "../../../platform/access/route-access.decorators.js";
import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import { currentRequest } from "../../../platform/context/request-context.js";
import type { Database } from "../../../platform/db/database.js";
import { DATABASE, NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { insertSecurityEvent } from "../repositories/sign-in.repository.js";

import { findRequestUser } from "./current-user.decorator.js";
import type { RequestUser } from "./current-user.decorator.js";

const READING_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);

/** "Role is Owner, or the permission is present" (docs/09-security.md §3.1). */
const isAllowed = (access: RouteAccess, user: RequestUser): boolean => {
  switch (access.kind) {
    case "public":
    case "signed_in": {
      return true;
    }
    case "owner": {
      // Role-only actions can never be delegated by a permission (SEC-12).
      return user.role === "owner";
    }
    case "permission": {
      return user.role === "owner" || user.permissions.includes(access.permission);
    }
    case "any_permission": {
      return (
        user.role === "owner" ||
        access.permissions.some((permission) => user.permissions.includes(permission))
      );
    }
  }
};

/**
 * The second guard every request passes (docs/09-security.md §3.5, docs/08-lld.md §6.3). It runs
 * after the session guard and holds out a signed-in user who may not use the route. A route with
 * no usable declaration is refused: the start-up check makes sure there is none.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const [access, ...more] = accessOf(context.getHandler(), context.getClass());
    if (access?.kind === "public" && more.length === 0) {
      return true;
    }
    const request = context.switchToHttp().getRequest<Request>();
    const user = findRequestUser(request);
    if (user === undefined) {
      throw new AppError("AUTH_REQUIRED");
    }
    if (access === undefined || more.length > 0 || !isAllowed(access, user)) {
      await this.recordRefusal(request, user);
      // The answer does not say what was missing.
      throw new AppError("FORBIDDEN");
    }
    return true;
  }

  /** A refused attempt to change something is worth the Owner's attention (docs/09-security.md §7). */
  private async recordRefusal(request: Request, user: RequestUser): Promise<void> {
    if (READING_METHODS.has(request.method)) {
      return;
    }
    const route = (request.route as { readonly path?: unknown } | undefined)?.path;
    await this.database.transaction(
      (tx) =>
        insertSecurityEvent(tx, {
          id: this.newId(),
          kind: "forbidden",
          userId: user.id,
          ip: currentRequest().ip,
          at: this.clock.now(),
          // The route as a pattern: never the address as typed, a query or a body.
          detail: {
            reason: "permission",
            method: request.method,
            route: typeof route === "string" ? route : "",
          },
        }),
      { relaxedDurability: true },
    );
  }
}
