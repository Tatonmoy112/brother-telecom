import { RequestMethod } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";

import { currentRequest } from "./platform/context/request-context.js";
import { AppError } from "./platform/errors/app-error.js";
import { sendProblem } from "./platform/errors/send-problem.js";
import { toProblem } from "./platform/errors/to-problem.js";
import type { Logger } from "./platform/logging/logger.js";
import { LOGGER } from "./platform/logging/logging.module.js";
import { ERROR_CODE_LOCAL, requestMiddleware } from "./platform/logging/request-middleware.js";

// What holds for every route, applied to the application before it starts. The tests apply the
// same function to the application they start, so they exercise exactly what production runs.

/** Business routes live under this prefix; the health endpoints do not (docs/07 §1, §2.11). */
const API_PREFIX = "api/v1";
/** The largest JSON body accepted. Uploads and imports have their own limits (docs/09, T-21). */
const JSON_BODY_LIMIT_BYTES = 1_048_576;

const HEALTH_ROUTES = ["api/health/live", "api/health/ready", "api/health/jobs"].map((path) => ({
  path,
  method: RequestMethod.GET,
}));

/**
 * The API answers with data, never with a page: nothing it sends may load a resource or be shown
 * in a frame. The headers of the pages themselves are set by the web app and the proxy
 * (docs/09-security.md §5); these are the second line, for a response that reaches a browser alone.
 */
const SECURITY_HEADERS = {
  contentSecurityPolicy: {
    useDefaults: false,
    directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
  },
  frameguard: { action: "deny" },
} as const;

/** An API response is never stored by a browser or a proxy (docs/09-security.md §5). */
const neverStore = (_request: Request, response: Response, next: NextFunction): void => {
  response.setHeader("Cache-Control", "no-store");
  next();
};

/**
 * Everything this server serves is under `/api/`. An address outside it never reaches a route, and
 * is answered here so that it too gets the one error format instead of the framework's own page.
 */
const onlyApi = (request: Request, response: Response, next: NextFunction): void => {
  if (request.path.startsWith("/api/")) {
    next();
    return;
  }
  const { problem } = toProblem(new AppError("NOT_FOUND"), currentRequest().requestId);
  response.locals[ERROR_CODE_LOCAL] = problem.code;
  sendProblem(response, problem);
};

export const configureApp = (app: NestExpressApplication): void => {
  // The API is reachable only through the reverse proxy; exactly one hop is trusted for the
  // client's address (docs/09-security.md §2.5).
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.set("etag", false);

  // First, so that every later failure, even an unreadable body, has an ID and a log line.
  app.use(requestMiddleware(app.get<Logger>(LOGGER)));
  app.use(helmet(SECURITY_HEADERS));
  app.use(neverStore);
  app.use(onlyApi);
  app.useBodyParser("json", { limit: JSON_BODY_LIMIT_BYTES });

  app.setGlobalPrefix(API_PREFIX, { exclude: HEALTH_ROUTES });
};
