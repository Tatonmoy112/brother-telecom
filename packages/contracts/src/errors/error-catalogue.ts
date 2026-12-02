// Every error the API can answer with: its HTTP status and the message shown to the user.
// The source is the table in docs/03-srs.md §15. tools/check-docs.mjs fails the build when this file
// and that table differ, in either direction, so change both together.

type CatalogueEntry = { readonly status: number; readonly message: string };

export const ERROR_CATALOGUE = {
  AUTH_INVALID: { status: 401, message: "Login or password is incorrect." },
  AUTH_REQUIRED: { status: 401, message: "Please sign in again." },
  FORBIDDEN: { status: 403, message: "Owner authorization is required for this action." },
  STEP_UP_REQUIRED: { status: 403, message: "Enter your password to continue." },
  SECOND_FACTOR_REQUIRED: { status: 403, message: "Set up your authenticator app to continue." },
  CODE_ALREADY_USED: {
    status: 409,
    message: "That code was already used. Wait for the next code and try again.",
  },
  PASSWORD_TOO_COMMON: { status: 422, message: "Choose a password that is harder to guess." },
  PRICE_BELOW_LIMIT: {
    status: 422,
    message: "This price is below what staff may sell at. Ask the owner to approve the sale.",
  },
  APPROVAL_INVALID: {
    status: 409,
    message:
      "This approval has expired or does not match the sale. Ask the owner to approve again.",
  },
  APPROVAL_BLOCKED: {
    status: 429,
    message: "Too many failed approvals were sent from this account. Try again in 15 minutes.",
  },
  OWNER_REQUIRED_FOR_NEW_MASTER: {
    status: 403,
    message: "Only the owner may create suppliers or products during a purchase.",
  },
  LAST_OWNER: { status: 409, message: "At least one owner must remain active." },
  VALIDATION_FAILED: {
    status: 422,
    message: "Some fields need attention. Check the message beside each one.",
  },
  MOBILE_INVALID: { status: 422, message: "Use a valid Bangladesh mobile number." },
  MONEY_INVALID: {
    status: 422,
    message: "Enter an amount in taka with at most two decimal places.",
  },
  DATE_INVALID: { status: 422, message: "Use a valid date that is not in the future." },
  DATE_BEFORE_DEVICE_EVENT: {
    status: 422,
    message: "Transaction date cannot precede the device's latest lifecycle event.",
  },
  DATE_BEFORE_SETTLEMENT: {
    status: 422,
    message: "Date cannot precede the invoice's latest settlement event.",
  },
  BACKDATE_NOT_ALLOWED: { status: 403, message: "Only the owner may record a past date." },
  PAPER_INVOICE_EXISTS: {
    status: 409,
    message: "This paper invoice number has already been entered.",
  },
  SUPPLIER_MOBILE_EXISTS: {
    status: 409,
    message: "A supplier with this mobile already exists. Select their profile instead.",
  },
  SUPPLIER_NAME_EXISTS: {
    status: 409,
    message: "A supplier with this name already exists. Select their profile instead.",
  },
  CUSTOMER_MOBILE_EXISTS: {
    status: 409,
    message: "A customer with this mobile already exists. Select their profile instead.",
  },
  SUPPLIER_INACTIVE: { status: 422, message: "Select an active supplier." },
  CUSTOMER_INACTIVE: { status: 422, message: "Select an active customer." },
  CUSTOMER_INCOMPLETE: {
    status: 422,
    message: "Customer name, valid mobile number and address are required.",
  },
  BILL_EXISTS: { status: 409, message: "This bill number is already recorded for the supplier." },
  BRAND_EXISTS: { status: 409, message: "This brand already exists." },
  MODEL_EXISTS: { status: 409, message: "This model already exists for the brand." },
  VARIANT_EXISTS: { status: 409, message: "This variant combination already exists." },
  VARIANT_CODE_EXISTS: { status: 409, message: "This variant code is already used." },
  LOGIN_EXISTS: { status: 409, message: "This login name is already taken." },
  VARIANT_AMBIGUOUS: { status: 422, message: "More than one variant matches. Choose the region." },
  CATALOG_INACTIVE: { status: 422, message: "Select an active product and variant." },
  IMEI_INVALID: { status: 422, message: "IMEI must be 15 digits and pass the check digit." },
  IMEI_EXISTS: { status: 409, message: "This IMEI is already recorded." },
  IMEI_MISMATCH: { status: 422, message: "Verify the physical IMEI and return date." },
  DEVICE_NOT_AVAILABLE: { status: 409, message: "This device is no longer in stock." },
  SCAN_NOT_IN_STOCK: { status: 409, message: "This phone is not in stock, so it cannot be added." },
  DEVICE_DUPLICATED: { status: 422, message: "A device can appear only once per invoice." },
  INVALID_DEVICE_STATE: {
    status: 409,
    message: "This action is not available for the device's current status.",
  },
  DISCOUNT_TOO_LARGE: { status: 422, message: "Discount must be less than the subtotal." },
  LINE_NOT_RETURNABLE: {
    status: 409,
    message: "This device has already been refunded or is not on the invoice.",
  },
  REFUND_EXCEEDS_LINE: {
    status: 422,
    message: "Refund exceeds the device's eligible net sale amount.",
  },
  REFUND_EXCEEDS_COLLECTED: {
    status: 422,
    message: "Refund exceeds the invoice's remaining net collections.",
  },
  REFUND_EXCEEDS_COST: { status: 422, message: "Return value cannot exceed acquisition cost." },
  RESTOCK_NOT_ALLOWED: {
    status: 422,
    message: "Only a phone in good condition can go straight back to stock.",
  },
  SALE_NOT_CANCELLABLE: {
    status: 409,
    message: "Only an unreturned completed sale can be cancelled.",
  },
  EXCHANGE_NOT_CANCELLABLE: {
    status: 409,
    message: "A replacement sale is reversed by returning its device.",
  },
  RETURN_NOT_VOIDABLE: {
    status: 409,
    message:
      "This return can no longer be undone. A return can be voided only on the day it was entered and before anything else happens to the phone.",
  },
  INVOICE_NUMBER_IN_USE: {
    status: 409,
    message: "Invoice number already exists. Choose a higher number.",
  },
  SETTINGS_INVALID: {
    status: 422,
    message: "Some settings need attention. Check the message beside each one.",
  },
  IMPORT_INVALID: {
    status: 422,
    message: "The file has errors. Download the error report, correct the rows and try again.",
  },
  IMPORT_DUPLICATE: { status: 409, message: "This file has already been imported." },
  IMPORT_TOO_LARGE: {
    status: 413,
    message: "The file is too large. Split it into files of at most 5,000 rows.",
  },
  EXPORT_TOO_LARGE: {
    status: 422,
    message: "This export has more than 100,000 rows. Choose a shorter date range.",
  },
  IMPORT_ENCODING: {
    status: 422,
    message: 'The file is not in UTF-8. In Excel choose Save As → "CSV UTF-8" and try again.',
  },
  IMPORT_NOT_VOIDABLE: {
    status: 409,
    message:
      "This import can no longer be undone, because some of its phones have been sold or changed.",
  },
  SUPPLIER_UNKNOWN: {
    status: 409,
    message: "This device has no recorded supplier and cannot be returned to one.",
  },
  PURCHASE_NOT_VOIDABLE: {
    status: 409,
    message:
      "This purchase can no longer be undone. A purchase can be voided only on the day it was entered and while all its phones are untouched in stock.",
  },
  SUPPLIER_RETURN_NOT_VOIDABLE: {
    status: 409,
    message:
      "This supplier return can no longer be undone. It can be voided only on the day it was entered.",
  },
  DEVICE_NOT_CORRECTABLE: {
    status: 409,
    message: "Only a phone that is in the shop and has never been sold can be corrected.",
  },
  PASSWORD_CHANGE_REQUIRED: { status: 403, message: "Choose a new password to continue." },
  IDEMPOTENCY_KEY_REQUIRED: {
    status: 400,
    message: "This request cannot be processed. Reload the page and try again.",
  },
  IF_MATCH_REQUIRED: {
    status: 428,
    message: "This request cannot be processed. Reload the page and try again.",
  },
  STALE_VERSION: {
    status: 412,
    message: "This record was changed by someone else. Review the latest details and try again.",
  },
  IDEMPOTENCY_CONFLICT: {
    status: 422,
    message: "This request was already submitted with different details.",
  },
  BAD_REQUEST: { status: 400, message: "The request could not be read." },
  PAYLOAD_TOO_LARGE: { status: 413, message: "The request is too large." },
  NOT_FOUND: { status: 404, message: "Record not found." },
  RATE_LIMITED: { status: 429, message: "Too many attempts. Try again shortly." },
  BUSY: { status: 409, message: "Someone else is changing this record. Try again." },
  SERVICE_UNAVAILABLE: {
    status: 503,
    message: "The system is busy or restarting. Try again in a moment.",
  },
  INTERNAL_ERROR: {
    status: 500,
    message:
      "Something went wrong on our side. Try again; if it happens again, give support the reference shown.",
  },
} as const satisfies Record<string, CatalogueEntry>;

export type ErrorCode = keyof typeof ERROR_CATALOGUE;

export const ERROR_CODES = Object.keys(ERROR_CATALOGUE) as ErrorCode[];

/** True when `value` is one of the catalogue's codes. */
export const isErrorCode = (value: string): value is ErrorCode =>
  Object.hasOwn(ERROR_CATALOGUE, value);
