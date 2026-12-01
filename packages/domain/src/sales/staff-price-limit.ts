import { DomainError } from "../errors.js";

export type LimitCheckLine = {
  /** What the customer pays for the phone, after its share of the discount. */
  readonly amountMinor: bigint;
  readonly targetPriceMinor: bigint;
};

/**
 * The positions of the lines a staff member may not sell without an Owner's approval (FR-SAL-033).
 *
 * A line passes when `amount ≥ target × (100 − limit) ÷ 100`. Both sides are multiplied out so the
 * comparison stays in whole numbers: nothing is rounded in the seller's favour.
 */
export const linesBelowStaffLimit = (
  lines: readonly LimitCheckLine[],
  limitPercent: number,
): number[] => {
  if (!Number.isInteger(limitPercent) || limitPercent < 0 || limitPercent > 100) {
    throw new DomainError("VALIDATION_FAILED", "staffPriceLimitPercent");
  }

  const allowedShare = BigInt(100 - limitPercent);
  return lines.flatMap((line, index) =>
    line.amountMinor * 100n < line.targetPriceMinor * allowedShare ? [index] : [],
  );
};
