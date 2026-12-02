import { Catch, Inject } from "@nestjs/common";
import type { ArgumentsHost, ExceptionFilter } from "@nestjs/common";
import type { Response } from "express";

import { findRequest } from "../context/request-context.js";
import { describeError } from "../logging/describe-error.js";
import type { Logger } from "../logging/logger.js";
import { LOGGER } from "../logging/logging.module.js";
import { requestIdFrom } from "../logging/request-id.js";
import { ERROR_CODE_LOCAL } from "../logging/request-middleware.js";

import { fromFrameworkError } from "./framework-error.js";
import { sendProblem } from "./send-problem.js";
import { toProblem } from "./to-problem.js";

/**
 * The single exception filter (docs/08-lld.md §1.5). Everything thrown while a request is served
 * ends here and leaves as `application/problem+json`. What the body says is decided by `toProblem`;
 * this class only records the failure and sends the answer.
 */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  constructor(@Inject(LOGGER) private readonly logger: Logger) {}

  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const requestId = findRequest()?.requestId ?? requestIdFrom(response.getHeader("x-request-id"));
    const outcome = toProblem(fromFrameworkError(error) ?? error, requestId);
    const { problem, level } = outcome;

    // The request's own log line names the code; the cause is written once, here, and only when
    // the system is at fault. What a user caused needs no second line.
    response.locals[ERROR_CODE_LOCAL] = problem.code;
    if (level !== "info") {
      this.logger[level](
        { requestId, code: problem.code, alert: outcome.alert, err: describeError(error) },
        "request failed",
      );
    }

    if (response.headersSent) {
      // Part of another answer is already on its way: it cannot be turned into an error body.
      response.destroy();
      return;
    }
    sendProblem(response, problem);
  }
}
