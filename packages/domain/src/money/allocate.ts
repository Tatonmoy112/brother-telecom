import { DomainError } from "../errors.js";

const sumOf = (values: readonly bigint[]): bigint =>
  values.reduce((total, value) => total + value, 0n);

/**
 * Shares `total` across `weights` in proportion, in whole poisha (SRS §13.1).
 *
 * Each share is rounded down; the poisha left over are then given out one each, starting from the
 * first line. A line with a weight of zero gets nothing, so a share never exceeds its weight while
 * the total is below the sum of the weights. The shares always add up to `total`.
 */
export const allocate = (total: bigint, weights: readonly bigint[]): bigint[] => {
  if (total < 0n || weights.length === 0 || weights.some((weight) => weight < 0n)) {
    throw new DomainError("VALIDATION_FAILED");
  }

  const weightSum = sumOf(weights);
  if (weightSum === 0n) {
    if (total > 0n) {
      throw new DomainError("VALIDATION_FAILED");
    }
    return weights.map(() => 0n);
  }

  const shares = weights.map((weight) => (total * weight) / weightSum);
  let leftOver = total - sumOf(shares);

  return shares.map((share, index) => {
    if (leftOver === 0n || weights[index] === 0n) {
      return share;
    }
    leftOver -= 1n;
    return share + 1n;
  });
};
