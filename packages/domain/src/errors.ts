/** The business-rule failures this package can report. Messages and HTTP statuses are in SRS §15. */
export const DOMAIN_ERROR_CODES = [
  "VALIDATION_FAILED",
  "MONEY_INVALID",
  "DATE_INVALID",
  "BACKDATE_NOT_ALLOWED",
  "DATE_BEFORE_DEVICE_EVENT",
  "INVALID_DEVICE_STATE",
  "DISCOUNT_TOO_LARGE",
  "PASSWORD_TOO_COMMON",
] as const;

export type DomainErrorCode = (typeof DOMAIN_ERROR_CODES)[number];

/**
 * A rule was broken by the input. The API turns the code into the response of SRS §15;
 * `path` names the request field at fault, in the request's own property names.
 */
export class DomainError extends Error {
  override readonly name = "DomainError";

  constructor(
    readonly code: DomainErrorCode,
    readonly path?: string,
  ) {
    super(path === undefined ? code : `${code} at ${path}`);
  }
}
