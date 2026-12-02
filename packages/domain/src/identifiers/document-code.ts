import { DomainError } from "../errors.js";

/**
 * The prefix of every human-readable code except the invoice number (SRS FR-GEN-016).
 * Invoice numbers use the prefix set in Settings and are formatted by `formatInvoiceNo`.
 */
export const DOCUMENT_CODE_PREFIXES = {
  supplier: "SUP",
  customer: "CUS",
  device: "DEV",
  purchase: "PUR",
  payment: "PAY",
  customer_return: "RET",
  supplier_return: "SR",
  adjustment: "ADJ",
  verification: "VER",
  import: "IMP",
  opening: "OPN",
} as const;

export type DocumentCodeKind = keyof typeof DOCUMENT_CODE_PREFIXES;

/** The fewest digits a code is printed with. Longer numbers are printed in full. */
const CODE_PAD_WIDTH = 6;

/**
 * The printed code of a record: its prefix, a hyphen, and its number padded to at least six
 * digits, for example `SUP-000042`. Six digits is a minimum, not a limit: number 1000000 is
 * `DEV-1000000`, because cutting it would repeat an older code.
 */
export const formatDocumentCode = (kind: DocumentCodeKind, value: bigint): string => {
  if (value < 1n) {
    throw new DomainError("VALIDATION_FAILED");
  }
  return `${DOCUMENT_CODE_PREFIXES[kind]}-${value.toString().padStart(CODE_PAD_WIDTH, "0")}`;
};
