import { buildProblem, ERROR_CATALOGUE, isErrorCode } from "@bt/contracts";
import type { ErrorCode, FieldErrorInput, Problem } from "@bt/contracts";
import { DomainError } from "@bt/domain";
import { ZodError } from "zod";

import { AppError } from "./app-error.js";
import { classifyDatabaseError } from "./database-error.js";
import type { DatabaseFault } from "./database-error.js";
import { codeForUniqueConstraint } from "./unique-constraints.js";

// Turns anything that was thrown into the one error format of the API (docs/08-lld.md §1.5,
// docs/07-api-specification.md §1.4). It is a pure function, so every case is tested without a
// server; the exception filter only calls it, logs, and sends the body.
//
// The body is built from the catalogue alone. Nothing of the original error (its message, its
// stack, a constraint or table name, SQL) can reach the response: those go to the log.

export type ProblemOutcome = {
  readonly problem: Problem;
  /** How the boundary logs it: `info` for what a user caused, `error` for what the system did. */
  readonly level: "info" | "warn" | "error";
  /** True when someone must look: a defect, or a failure of the system. */
  readonly alert: boolean;
};

type Verdict = Pick<ProblemOutcome, "level" | "alert"> & {
  readonly code: ErrorCode;
  readonly fieldErrors?: readonly FieldErrorInput[];
};

const USER_FAULT = { level: "info", alert: false } as const;
const SYSTEM_FAULT = { level: "error", alert: true } as const;

/** A code answered with 5xx means the system failed, whoever raised it. */
const faultOf = (code: ErrorCode): Pick<ProblemOutcome, "level" | "alert"> =>
  ERROR_CATALOGUE[code].status >= 500 ? SYSTEM_FAULT : USER_FAULT;

/** `["lines", 1, "imei1"]` as `lines[1].imei1`: the request's own property names. */
const pathOf = (path: readonly PropertyKey[]): string =>
  path.reduce<string>((text, key) => {
    if (typeof key === "number") {
      return `${text}[${String(key)}]`;
    }
    return text === "" ? String(key) : `${text}.${String(key)}`;
  }, "");

/**
 * One entry per refused field. A schema of `@bt/contracts` names an error code as its message;
 * any other message is the schema library's own wording, which is not shown to a user.
 */
const validationFailure = (error: ZodError): Verdict => ({
  code: "VALIDATION_FAILED",
  fieldErrors: error.issues.map((issue) => ({
    path: pathOf(issue.path),
    code: isErrorCode(issue.message) ? issue.message : "VALIDATION_FAILED",
  })),
  ...USER_FAULT,
});

const databaseFailure = (fault: DatabaseFault): Verdict => {
  switch (fault.kind) {
    case "unique_violation": {
      const code = codeForUniqueConstraint(fault.constraint);
      return code === undefined
        ? { code: "INTERNAL_ERROR", ...SYSTEM_FAULT }
        : { code, ...USER_FAULT };
    }
    // A rule reached the database without the service refusing first: a defect.
    case "integrity_violation":
      return { code: "INTERNAL_ERROR", ...SYSTEM_FAULT };
    // Another user is changing the same record; the screen offers "Try again".
    case "lock_timeout":
      return { code: "BUSY", level: "warn", alert: false };
    // Seen here only after the retries are used up. The lock order makes both impossible in
    // theory, so each occurrence is a defect to look at.
    case "deadlock":
    case "serialization_failure":
      return { code: "BUSY", ...SYSTEM_FAULT };
    case "timeout":
    case "connection_lost":
    case "pool_timeout":
      return { code: "SERVICE_UNAVAILABLE", ...SYSTEM_FAULT };
  }
};

const verdictOf = (error: unknown): Verdict => {
  if (error instanceof AppError) {
    return { code: error.code, fieldErrors: error.fieldErrors, ...faultOf(error.code) };
  }
  if (error instanceof DomainError) {
    const fieldErrors = error.path === undefined ? [] : [{ path: error.path, code: error.code }];
    return { code: error.code, fieldErrors, ...faultOf(error.code) };
  }
  if (error instanceof ZodError) {
    return validationFailure(error);
  }
  const fault = classifyDatabaseError(error);
  return fault === undefined ? { code: "INTERNAL_ERROR", ...SYSTEM_FAULT } : databaseFailure(fault);
};

/** The response body for a thrown value, and how the boundary should record it. */
export const toProblem = (error: unknown, requestId: string): ProblemOutcome => {
  const verdict = verdictOf(error);
  return {
    problem: buildProblem(verdict.code, requestId, verdict.fieldErrors),
    level: verdict.level,
    alert: verdict.alert,
  };
};
