import type { Permission, Role } from "@bt/contracts";
import { createParamDecorator } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import type { Request } from "express";

/** The signed-in user of a request, as the session guard loaded them from the database. */
export type RequestUser = {
  readonly id: string;
  readonly name: string;
  readonly login: string;
  readonly role: Role;
  /** Every permission for an Owner; the stored ones for staff. Sorted. */
  readonly permissions: readonly Permission[];
  readonly mustChangePassword: boolean;
  /** The session this request came in on. */
  readonly sessionId: string;
};

type WithUser = Request & { btUser?: RequestUser };

export const attachUser = (request: Request, user: RequestUser): void => {
  (request as WithUser).btUser = user;
};

/** The user the guard attached, or `undefined` on a public route. */
const findUser = (request: Request): RequestUser | undefined => (request as WithUser).btUser;

/** A controller parameter: the signed-in user. Only on routes that are not public. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestUser => {
    const user = findUser(context.switchToHttp().getRequest<Request>());
    if (user === undefined) {
      throw new Error("@CurrentUser() was used on a route that has no signed-in user.");
    }
    return user;
  },
);
