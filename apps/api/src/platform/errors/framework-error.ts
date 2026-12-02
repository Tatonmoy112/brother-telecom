import type { ErrorCode } from "@bt/contracts";

import { AppError } from "./app-error.js";

// Failures raised by the web framework itself, before any of our code runs: no such route, a body
// that is not JSON, a body over the size limit. They carry an HTTP status, which is mapped to a
// code of the catalogue so that these answers too are in the one error format.

const CODE_BY_STATUS: Readonly<Record<number, ErrorCode>> = {
  400: "BAD_REQUEST",
  401: "AUTH_REQUIRED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  413: "PAYLOAD_TOO_LARGE",
  429: "RATE_LIMITED",
  503: "SERVICE_UNAVAILABLE",
};

const statusOf = (error: object): number | undefined => {
  const { getStatus, status, statusCode } = error as {
    getStatus?: unknown;
    status?: unknown;
    statusCode?: unknown;
  };
  const value =
    typeof getStatus === "function" ? (getStatus.call(error) as unknown) : (status ?? statusCode);
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
};

/**
 * The application error for a failure of the framework, or `undefined` when the error is not one.
 * A client error with no code of its own is a request the API could not read: `BAD_REQUEST`.
 */
export const fromFrameworkError = (error: unknown): AppError | undefined => {
  if (typeof error !== "object" || error === null || error instanceof AppError) {
    return undefined;
  }
  const status = statusOf(error);
  if (status === undefined || status < 400 || status > 599) {
    return undefined;
  }
  const code = CODE_BY_STATUS[status] ?? (status < 500 ? "BAD_REQUEST" : "INTERNAL_ERROR");
  return new AppError(code, [], { cause: error });
};
