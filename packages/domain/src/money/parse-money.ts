import { DomainError } from "../errors.js";

/** The most a single money field may hold: ৳1,00,00,000, in poisha (FR-GEN-018). */
export const MAX_MONEY_MINOR = 1_000_000_000n;

// ASCII digits only (`[0-9]`, not `\d` with a Unicode flag), so digits from other scripts are refused.
const WHOLE_TAKA = /^[0-9]{1,13}$/;
const POISHA = /^[0-9]{1,2}$/;

/**
 * Reads an amount typed in taka as whole poisha.
 *
 * The text is never passed through a JavaScript number: `0.07 * 100` is `7.000000000000001`.
 * More than two decimals is an error, never rounded.
 */
export const parseMoney = (input: string): bigint => {
  const [taka = "", fraction, ...extra] = input.trim().split(".");
  const hasValidFraction = fraction === undefined || POISHA.test(fraction);
  if (extra.length > 0 || !WHOLE_TAKA.test(taka) || !hasValidFraction) {
    throw new DomainError("MONEY_INVALID");
  }

  const minor = BigInt(taka) * 100n + BigInt((fraction ?? "").padEnd(2, "0"));
  if (minor > MAX_MONEY_MINOR) {
    throw new DomainError("MONEY_INVALID");
  }
  return minor;
};
