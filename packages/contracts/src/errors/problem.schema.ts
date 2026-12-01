import { z } from "zod";

import { ERROR_CATALOGUE, ERROR_CODES, type ErrorCode } from "./error-catalogue.js";

const errorCodeSchema = z.enum(ERROR_CODES);

const fieldErrorSchema = z.strictObject({
  /** The request property at fault, in the request's own names, for example `lines[1].imei1`. */
  path: z.string(),
  code: errorCodeSchema,
  message: z.string().min(1),
});

/** The body of every error response, `application/problem+json` (document 07 §1.4). */
export const problemSchema = z.strictObject({
  type: z.string().min(1),
  title: z.string().min(1),
  status: z.int().min(400).max(599),
  code: errorCodeSchema,
  requestId: z.string().min(1),
  errors: z.array(fieldErrorSchema).min(1).optional(),
});

export type Problem = z.infer<typeof problemSchema>;
export type FieldError = z.infer<typeof fieldErrorSchema>;

/** A field error as a service reports it; the message defaults to the catalogue's. */
export type FieldErrorInput = {
  readonly path: string;
  readonly code: ErrorCode;
  readonly message?: string;
};

const ERROR_TYPE_BASE = "https://brother-telecom/errors/";

/**
 * Builds an error body from a code. Status and title always come from the catalogue, so no
 * handler can answer the same code two different ways.
 */
export const buildProblem = (
  code: ErrorCode,
  requestId: string,
  fieldErrors: readonly FieldErrorInput[] = [],
): Problem => {
  const { status, message } = ERROR_CATALOGUE[code];
  const errors = fieldErrors.map((error) => ({
    path: error.path,
    code: error.code,
    message: error.message ?? ERROR_CATALOGUE[error.code].message,
  }));

  return {
    type: `${ERROR_TYPE_BASE}${code}`,
    title: message,
    status,
    code,
    requestId,
    ...(errors.length > 0 ? { errors } : {}),
  };
};
