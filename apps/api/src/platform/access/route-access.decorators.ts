import { SetMetadata } from "@nestjs/common";

// How a route is marked for the session guard. A route with no marking needs a signed-in user who
// has nothing left to do first: that is the default, so forgetting a marking closes a route, never
// opens it (docs/09-security.md §3.5).

export const IS_PUBLIC = "bt:is-public";
export const BEFORE_PASSWORD_CHANGE = "bt:before-password-change";
export const BEFORE_SECOND_FACTOR = "bt:before-second-factor";

type RouteDecorator = MethodDecorator & ClassDecorator;

/** The route needs no session: sign-in itself, and the health endpoints. */
export const Public = (): RouteDecorator => SetMetadata(IS_PUBLIC, true);

/** The route may be used by a user who must still change their password (FR-AUTH-011). */
export const AllowedBeforePasswordChange = (): RouteDecorator =>
  SetMetadata(BEFORE_PASSWORD_CHANGE, true);

/** The route may be used by an Owner who has not yet confirmed an authenticator (FR-AUTH-014). */
export const AllowedBeforeSecondFactor = (): RouteDecorator =>
  SetMetadata(BEFORE_SECOND_FACTOR, true);
