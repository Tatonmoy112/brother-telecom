export const SALE_STATUSES = ["completed", "partially_returned", "returned", "cancelled"] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

export type SaleLineState = {
  /** Why the line is closed, or null while the phone is still sold on it. */
  readonly closedReason: "returned" | "cancelled" | null;
};

/**
 * The status of a sale from the state of its lines (SRS §10.4). Called after every return,
 * cancellation and void, so the status is always derived, never set by hand.
 *
 * A sale is cancelled as a whole. A cancelled line beside an open or returned one cannot be
 * produced by any command, so it is reported as a defect, not as a user error.
 */
export const saleStatusAfter = (lines: readonly SaleLineState[]): SaleStatus => {
  if (lines.length === 0) {
    throw new Error("A sale has at least one line.");
  }

  const cancelled = lines.filter((line) => line.closedReason === "cancelled").length;
  if (cancelled === lines.length) {
    return "cancelled";
  }
  if (cancelled > 0) {
    throw new Error("A sale cannot have cancelled lines beside lines that are not cancelled.");
  }

  const returned = lines.filter((line) => line.closedReason === "returned").length;
  if (returned === 0) {
    return "completed";
  }
  return returned === lines.length ? "returned" : "partially_returned";
};
