import type { NextFunction, Request, Response } from "express";

import { currentRequest } from "../../../platform/context/request-context.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { sendProblem } from "../../../platform/errors/send-problem.js";
import { toProblem } from "../../../platform/errors/to-problem.js";
import { ERROR_CODE_LOCAL } from "../../../platform/logging/request-middleware.js";

// Cross-site requests (docs/09-security.md §4, SEC-20). The session cookie is SameSite=Strict, so
// a browser does not send it from another site. This is the second line: every request that can
// change something must say it comes from the application's own origin, sign-in included.

const SAFE_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);

type OriginCheck = {
  /** `APP_BASE_URL`: the one origin requests may come from. */
  readonly allowedOrigin: string;
  /** Told about each refusal, to record it as a security event. Must not throw. */
  readonly onRefused: (refusal: { readonly ip: string; readonly method: string }) => void;
};

export const originCheck =
  ({ allowedOrigin, onRefused }: OriginCheck) =>
  (request: Request, response: Response, next: NextFunction): void => {
    // Compared exactly: an origin is a scheme, a host and a port, and nothing about it is "close".
    if (SAFE_METHODS.has(request.method) || request.headers.origin === allowedOrigin) {
      next();
      return;
    }
    const { requestId, ip } = currentRequest();
    const { problem } = toProblem(new AppError("FORBIDDEN"), requestId);
    response.locals[ERROR_CODE_LOCAL] = problem.code;
    sendProblem(response, problem);
    onRefused({ ip, method: request.method });
  };
