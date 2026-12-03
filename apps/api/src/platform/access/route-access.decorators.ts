import "reflect-metadata";

import type { Permission } from "@bt/contracts";
import { SetMetadata } from "@nestjs/common";

// How a route says who may use it (docs/09-security.md §3.5, layer 2). Every route carries exactly
// one declaration: `@Public()`, `@SignedIn()`, `@Requires(permission)`, `@RequiresAny(...)` or
// `@OwnerOnly()`. A route
// with none, or with two, stops the application from starting, so forgetting one closes a route
// and never opens it.

/** Who may use a route. */
export type RouteAccess =
  | { readonly kind: "public" }
  | { readonly kind: "signed_in" }
  | { readonly kind: "permission"; readonly permission: Permission }
  | { readonly kind: "any_permission"; readonly permissions: readonly Permission[] }
  | { readonly kind: "owner" };

const ACCESS = "bt:access";
const STEP_UP = "bt:step-up";
export const BEFORE_PASSWORD_CHANGE = "bt:before-password-change";
export const BEFORE_SECOND_FACTOR = "bt:before-second-factor";

type RouteDecorator = MethodDecorator & ClassDecorator;

const declaredOn = (holder: object): readonly RouteAccess[] =>
  (Reflect.getOwnMetadata(ACCESS, holder) as readonly RouteAccess[] | undefined) ?? [];

/**
 * Adds a declaration to the method or the controller. It is added, not replaced: a route declared
 * twice keeps both, and the start-up check refuses it.
 */
const declare =
  (access: RouteAccess): RouteDecorator =>
  (target: object, _key?: string | symbol, descriptor?: PropertyDescriptor): void => {
    const holder = (descriptor?.value as object | undefined) ?? target;
    Reflect.defineMetadata(ACCESS, [...declaredOn(holder), access], holder);
  };

/** The route needs no session: sign-in itself, and the health endpoints. */
export const Public = (): RouteDecorator => declare({ kind: "public" });

/** Any signed-in user may use the route ("any" in docs/07-api-specification.md). */
export const SignedIn = (): RouteDecorator => declare({ kind: "signed_in" });

/** The route needs this permission. An Owner holds every permission. */
export const Requires = (permission: Permission): RouteDecorator =>
  declare({ kind: "permission", permission });

/**
 * The route is open to a user who holds any one of these permissions; what each of them may do
 * there is the service's business. For the one route two kinds of user share: the image upload,
 * which is for `settings.manage` (a logo) or `catalog.manage` (a product image).
 */
export const RequiresAny = (...permissions: readonly Permission[]): RouteDecorator =>
  declare({ kind: "any_permission", permissions });

/** Only an Owner may use the route, whatever permissions a staff account holds (SEC-12). */
export const OwnerOnly = (): RouteDecorator => declare({ kind: "owner" });

/**
 * What was declared for a route: on its method, or else on its controller. Exactly one entry is a
 * proper declaration; none or several is a mistake the start-up check reports.
 */
export const accessOf = (handler: object, controller: object): readonly RouteAccess[] => {
  const own = declaredOn(handler);
  return own.length > 0 ? own : declaredOn(controller);
};

/** The password must have been entered again in the last ten minutes (docs/09-security.md §2.6). */
export const StepUp = (): RouteDecorator => SetMetadata(STEP_UP, true);

/** True when the route, or its controller, is marked `@StepUp()`. */
export const needsStepUp = (handler: object, controller: object): boolean =>
  Reflect.getMetadata(STEP_UP, handler) === true ||
  Reflect.getMetadata(STEP_UP, controller) === true;

/** The route may be used by a user who must still change their password (FR-AUTH-011). */
export const AllowedBeforePasswordChange = (): RouteDecorator =>
  SetMetadata(BEFORE_PASSWORD_CHANGE, true);

/** The route may be used by an Owner who has not yet confirmed an authenticator (FR-AUTH-014). */
export const AllowedBeforeSecondFactor = (): RouteDecorator =>
  SetMetadata(BEFORE_SECOND_FACTOR, true);
