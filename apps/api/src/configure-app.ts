import type { IncomingMessage } from "node:http";

import { RequestMethod } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";

import { originCheck } from "./modules/iam/guards/origin.middleware.js";
import { POLICY_REPORTS } from "./modules/iam/iam.constants.js";
import { insertSecurityEvent } from "./modules/iam/repositories/sign-in.repository.js";
import type { Clock } from "./platform/clock/clock.js";
import { CLOCK } from "./platform/clock/clock.module.js";
import type { Config } from "./platform/config/config.js";
import { CONFIG } from "./platform/config/config.module.js";
import { currentRequest } from "./platform/context/request-context.js";
import type { Database } from "./platform/db/database.js";
import { DATABASE, NEW_ID } from "./platform/db/db.module.js";
import type { IdGenerator } from "./platform/db/id-generator.js";
import { AppError } from "./platform/errors/app-error.js";
import { sendProblem } from "./platform/errors/send-problem.js";
import { toProblem } from "./platform/errors/to-problem.js";
import { describeError } from "./platform/logging/describe-error.js";
import type { Logger } from "./platform/logging/logger.js";
import { LOGGER } from "./platform/logging/logging.module.js";
import { ERROR_CODE_LOCAL, requestMiddleware } from "./platform/logging/request-middleware.js";

// What holds for every route, applied to the application before it starts. The tests apply the
// same function to the application they start, so they exercise exactly what production runs.

/** Business routes live under this prefix; the health endpoints do not (docs/07 §1, §2.11). */
const API_PREFIX = "api/v1";
/** The largest JSON body accepted. Uploads and imports have their own limits (docs/09, T-21). */
const JSON_BODY_LIMIT_BYTES = 1_048_576;

/**
 * Where browsers post policy-violation reports (API-SET-08), and the content types they use: the
 * Reporting API's, the older one, and plain JSON.
 */
const POLICY_REPORTS_PATH = `/${API_PREFIX}/csp-reports`;
const POLICY_REPORT_TYPES: ReadonlySet<string> = new Set([
  "application/reports+json",
  "application/csp-report",
  "application/json",
]);

/**
 * True for a request to the report endpoint that carries a report. The router matches an address
 * whatever its letter case and with or without a closing slash, so this does too: no spelling of
 * the address gets the larger limit of the other routes.
 */
const isPolicyReport = (request: IncomingMessage): boolean => {
  const path = (request.url ?? "").split("?", 1)[0] ?? "";
  const type = (request.headers["content-type"] ?? "").split(";", 1)[0] ?? "";
  return (
    path.toLowerCase().replace(/\/+$/u, "") === POLICY_REPORTS_PATH &&
    POLICY_REPORT_TYPES.has(type.trim().toLowerCase())
  );
};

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

/**
 * Records a request refused by the origin check as a `forbidden` security event
 * (docs/09-security.md §7). Written after the answer has gone; a failure to write is logged.
 */
const recordRefusal =
  (app: NestExpressApplication) =>
  ({ ip, method }: { readonly ip: string; readonly method: string }): void => {
    const logger = app.get<Logger>(LOGGER);
    const at = app.get<Clock>(CLOCK).now();
    const id = app.get<IdGenerator>(NEW_ID)();
    app
      .get<Database>(DATABASE)
      .transaction(
        (tx) =>
          insertSecurityEvent(tx, {
            id,
            kind: "forbidden",
            ip,
            at,
            detail: { reason: "origin", method },
          }),
        { relaxedDurability: true },
      )
      .catch((error: unknown) => {
        logger.error({ err: describeError(error) }, "security event not recorded");
      });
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
  // Before any body is read: a request from another site learns nothing, not even "bad JSON".
  app.use(
    originCheck({
      allowedOrigin: app.get<Config>(CONFIG).appBaseUrl,
      onRefused: recordRefusal(app),
    }),
  );
  app.use(cookieParser());
  // Reports come from anyone, so they get a small limit of their own (docs/09-security.md §4).
  // A body this parser has read is not read again by the next.
  app.useBodyParser("json", { limit: POLICY_REPORTS.maxBytes, type: isPolicyReport });
  app.useBodyParser("json", { limit: JSON_BODY_LIMIT_BYTES });

  app.setGlobalPrefix(API_PREFIX, { exclude: HEALTH_ROUTES });
};
