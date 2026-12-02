import { idempotencyKeySchema } from "@bt/contracts";
import type { Request } from "express";

import { findRequestActor } from "../context/request-context.js";
import { AppError } from "../errors/app-error.js";

import type { IdempotentRequest } from "./idempotency.js";
import { hashRequest } from "./request-hash.js";

type Options = {
  /** For an upload: the hash of the file, which stands for the body. */
  readonly fileHash?: Buffer;
};

/** The route that is serving the request, as a pattern: `POST /api/v1/sales/:id/cancel`. */
const routeOf = (request: Request): string => {
  const route = request.route as { readonly path?: unknown } | undefined;
  if (typeof route?.path !== "string") {
    throw new Error("An idempotent request must be read inside the route that serves it.");
  }
  return `${request.method} ${route.path}`;
};

const queryOf = (request: Request): string => {
  const start = request.originalUrl.indexOf("?");
  return start === -1 ? "" : request.originalUrl.slice(start + 1);
};

/**
 * Reads what `Idempotency.run` needs from an HTTP request: whose it is, its `Idempotency-Key`
 * header, its route and its hash (docs/07-api-specification.md §1.2).
 *
 * Call it after the body has been parsed and validated, so that a request that fails validation
 * never reaches the key table.
 */
export const readIdempotentRequest = (
  request: Request,
  options: Options = {},
): IdempotentRequest => {
  const userId = findRequestActor();
  if (userId === undefined) {
    throw new AppError("AUTH_REQUIRED");
  }
  const key = idempotencyKeySchema.safeParse(request.headers["idempotency-key"]);
  if (!key.success) {
    throw new AppError("IDEMPOTENCY_KEY_REQUIRED");
  }
  const content =
    options.fileHash === undefined
      ? { body: request.body as unknown }
      : { fileHash: options.fileHash };

  return {
    userId,
    key: key.data,
    route: routeOf(request),
    requestHash: hashRequest({
      method: request.method,
      path: request.path,
      query: queryOf(request),
      ...content,
    }),
  };
};
