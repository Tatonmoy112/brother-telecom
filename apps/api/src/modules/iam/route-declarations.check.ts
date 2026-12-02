import { Inject, Injectable } from "@nestjs/common";
import type { OnApplicationBootstrap } from "@nestjs/common";
import { DiscoveryService, MetadataScanner } from "@nestjs/core";

import { accessOf, needsStepUp } from "../../platform/access/route-access.decorators.js";

/** Where NestJS keeps the HTTP method of a route handler. A method without it is not a route. */
const ROUTE_METHOD = "method";

type Controller = { readonly constructor: { readonly name: string } } & Record<string, unknown>;

/** What is wrong with a route's declaration, or `undefined` when it is in order. */
const faultOf = (handler: object, controller: object): string | undefined => {
  const access = accessOf(handler, controller);
  if (access.length === 0) {
    return "declares nobody who may use it";
  }
  if (access.length > 1) {
    return "is declared more than once";
  }
  return access[0]?.kind === "public" && needsStepUp(handler, controller)
    ? "is public and asks for the password again, which cannot both be"
    : undefined;
};

/**
 * The start-up check of docs/09-security.md §3.5: every route of the application must say who may
 * use it, exactly once. If one does not, the application does not start, and the message names it.
 * The guards deny such a route anyway; this makes the mistake impossible to ship unnoticed.
 */
@Injectable()
export class RouteDeclarationsCheck implements OnApplicationBootstrap {
  constructor(
    @Inject(DiscoveryService) private readonly discovery: DiscoveryService,
    @Inject(MetadataScanner) private readonly scanner: MetadataScanner,
  ) {}

  onApplicationBootstrap(): void {
    const faults: string[] = [];
    for (const wrapper of this.discovery.getControllers()) {
      const controller = wrapper.instance as Controller | undefined;
      if (controller === undefined) {
        continue;
      }
      const prototype = Object.getPrototypeOf(controller) as Record<string, unknown>;
      for (const name of this.scanner.getAllMethodNames(prototype)) {
        const handler = prototype[name];
        if (typeof handler !== "function" || !Reflect.hasMetadata(ROUTE_METHOD, handler)) {
          continue;
        }
        const fault = faultOf(handler, controller.constructor);
        if (fault !== undefined) {
          faults.push(`${controller.constructor.name}.${name} ${fault}`);
        }
      }
    }
    if (faults.length > 0) {
      throw new Error(
        `Every route must declare who may use it, exactly once (@Public, @SignedIn, @Requires or @OwnerOnly): ${faults.join("; ")}.`,
      );
    }
  }
}
