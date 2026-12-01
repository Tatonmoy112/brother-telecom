import { DomainError } from "../errors.js";
import { allocate } from "../money/allocate.js";

/** The most phones one sale may carry (document 07 §1.6). */
export const MAX_SALE_LINES = 50;

export type PricedLine = {
  readonly priceMinor: bigint;
  /** This line's share of the invoice discount. */
  readonly discountMinor: bigint;
  /** What the customer pays for this phone: price less its share of the discount. */
  readonly amountMinor: bigint;
};

export type PricedSale = {
  readonly lines: readonly PricedLine[];
  readonly subtotalMinor: bigint;
  readonly discountMinor: bigint;
  readonly totalMinor: bigint;
};

const assertLines = (lines: readonly { readonly priceMinor: bigint }[]): void => {
  if (lines.length === 0 || lines.length > MAX_SALE_LINES) {
    throw new DomainError("VALIDATION_FAILED", "lines");
  }
  lines.forEach((line, index) => {
    if (line.priceMinor < 1n) {
      throw new DomainError("VALIDATION_FAILED", `lines[${index}].priceMinor`);
    }
  });
};

/**
 * Prices a sale (FR-SAL-006, FR-SAL-007): subtotal is the sum of prices, the discount must be less
 * than the subtotal, and it is shared across the phones in proportion to their prices.
 */
export const priceSale = (
  lines: readonly { readonly priceMinor: bigint }[],
  discountMinor: bigint,
): PricedSale => {
  assertLines(lines);
  if (discountMinor < 0n) {
    throw new DomainError("VALIDATION_FAILED", "discountMinor");
  }

  const prices = lines.map((line) => line.priceMinor);
  const subtotalMinor = prices.reduce((total, price) => total + price, 0n);
  if (discountMinor >= subtotalMinor) {
    throw new DomainError("DISCOUNT_TOO_LARGE", "discountMinor");
  }

  const shares = allocate(discountMinor, prices);
  return {
    lines: prices.map((priceMinor, index) => {
      const share = shares[index] ?? 0n;
      return { priceMinor, discountMinor: share, amountMinor: priceMinor - share };
    }),
    subtotalMinor,
    discountMinor,
    totalMinor: subtotalMinor - discountMinor,
  };
};
