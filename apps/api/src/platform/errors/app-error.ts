import type { ErrorCode, FieldErrorInput } from "@bt/contracts";

/**
 * A failure a service reports on purpose, by its code of SRS §15.
 * The status and the words shown to the user come from the catalogue in `@bt/contracts`, so a
 * service never writes a message or a status of its own.
 */
export class AppError extends Error {
  override readonly name = "AppError";

  constructor(
    readonly code: ErrorCode,
    /** The request fields at fault, when the failure can be tied to fields. */
    readonly fieldErrors: readonly FieldErrorInput[] = [],
    options?: ErrorOptions,
  ) {
    super(code, options);
  }
}
