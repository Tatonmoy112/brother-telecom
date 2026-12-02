import { AsyncResource } from "node:async_hooks";

import type { NextFunction, Request, Response } from "express";

import { findRequestActor, runInRequest } from "../context/request-context.js";

import type { Logger } from "./logger.js";
import { requestIdFrom } from "./request-id.js";

// The first thing every request passes through. It gives the request its ID, starts its context,
// and writes its one log line when the response is finished (NFR-OPS-01).
//
// The line holds the method, the route as a pattern, the status and the duration. It never holds
// the address as typed, the query string, a header or a body: those are where IDs, search text,
// cookies and passwords travel.

/** The key under which the exception filter leaves the error code for the request's log line. */
export const ERROR_CODE_LOCAL = "errorCode";

const HEALTH_PREFIX = "/api/health/";

/** The pattern of the route that served the request, such as `/api/v1/sales/:id`. */
const routeOf = (request: Request): string => {
  const route = request.route as { readonly path?: unknown } | undefined;
  // The framework's own catch-all, which answers "no such route", is a pattern with a wildcard.
  return typeof route?.path === "string" && !route.path.includes("*") ? route.path : "unmatched";
};

const levelFor = (status: number, route: string): "error" | "info" | "debug" => {
  if (status >= 500) {
    return "error";
  }
  // A monitor asks every minute; its lines are kept out of the log at the ordinary level.
  return route.startsWith(HEALTH_PREFIX) ? "debug" : "info";
};

export const requestMiddleware =
  (logger: Logger) =>
  (request: Request, response: Response, next: NextFunction): void => {
    const requestId = requestIdFrom(request.headers["x-request-id"]);
    const startedAt = performance.now();
    response.setHeader("X-Request-Id", requestId);

    const writeLine = (): void => {
      const route = routeOf(request);
      const userId = findRequestActor();
      const code: unknown = response.locals[ERROR_CODE_LOCAL];
      logger[levelFor(response.statusCode, route)](
        {
          requestId,
          method: request.method,
          route,
          status: response.statusCode,
          durationMs: Math.round(performance.now() - startedAt),
          ...(userId === undefined ? {} : { userId }),
          ...(typeof code === "string" ? { code } : {}),
          // The client went away before the response was complete.
          ...(response.writableFinished ? {} : { aborted: true }),
        },
        "request",
      );
    };

    // `request.ip` is the address the one trusted proxy reported (docs/09-security.md §2.5).
    runInRequest({ requestId, ip: request.ip ?? "" }, () => {
      // Bound to this request, so that the line can name the user the session guard found: the
      // "close" event itself is raised from outside the request's context.
      response.once("close", AsyncResource.bind(writeLine));
      next();
    });
  };
