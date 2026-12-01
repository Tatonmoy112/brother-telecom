import { DomainError } from "../errors.js";

/** Upper-case letters, digits and hyphens, at most 10 characters (document 06 §4.2). */
const PREFIX_TEXT = /^[A-Z0-9-]{1,10}$/;

/** The fewest digits an invoice number is printed with. Longer numbers are printed in full. */
export const INVOICE_PAD_WIDTH = 5;

/**
 * The printed invoice number: prefix, a hyphen, and the sequence padded to at least five digits
 * (FR-SAL-017), for example `BT-01001`.
 *
 * Five digits is a minimum, not a limit. Number 100000 is `BT-100000`; cutting it to five digits
 * would repeat an old invoice number. The database check on `sales.invoice_no` says the same.
 */
export const formatInvoiceNo = (prefix: string, sequence: bigint): string => {
  if (!PREFIX_TEXT.test(prefix) || sequence < 1n) {
    throw new DomainError("VALIDATION_FAILED");
  }
  return `${prefix}-${sequence.toString().padStart(INVOICE_PAD_WIDTH, "0")}`;
};
