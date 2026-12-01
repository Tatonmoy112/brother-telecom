import { MAX_MONEY_MINOR } from "@bt/domain";
import { z } from "zod";

const MAX_WIRE_MONEY = Number(MAX_MONEY_MINOR);

// JSON has no bigint. Money crosses the wire as a whole number of poisha, which a JSON number holds
// exactly up to 2^53; inside the API it is always a bigint. `z.int()` accepts safe whole numbers only.
const wholePoisha = (minimum: number): z.ZodType<bigint, number> =>
  z
    .int()
    .min(minimum)
    .max(MAX_WIRE_MONEY)
    .transform((minor) => BigInt(minor));

/** An amount in a request: whole poisha from 0 to the ceiling of one money field (FR-GEN-018). */
export const moneyMinorSchema = wholePoisha(0);

/** A price, rate or cost in a request: at least one poisha. */
export const priceMinorSchema = wholePoisha(1);

/**
 * Turns poisha into the JSON number of a response.
 *
 * A total may be far above the ceiling of a single field, so no ceiling is applied here. What is
 * refused is an amount a JSON number cannot hold exactly: sending a rounded figure would be worse
 * than failing.
 */
export const toWireMoney = (minor: bigint): number => {
  const wire = Number(minor);
  if (!Number.isSafeInteger(wire)) {
    throw new RangeError(
      "This amount is too large to send as a JSON number without losing poisha.",
    );
  }
  return wire;
};
