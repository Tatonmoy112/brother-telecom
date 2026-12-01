import { DomainError } from "../errors.js";

/** The three aging boundaries from settings, in days: positive and increasing. */
export type AgingBoundaries = readonly [number, number, number];

const areValidBoundaries = ([first, second, third]: AgingBoundaries): boolean =>
  [first, second, third].every(Number.isInteger) && first > 0 && first < second && second < third;

/**
 * The aging band a phone falls in (SRS §13.4). With boundaries `a < b < c` the bands are
 * `0–a`, `a+1–b`, `b+1–c` and `c+1+` days.
 */
export const ageBand = (ageDays: number, boundaries: AgingBoundaries): string => {
  if (!Number.isInteger(ageDays) || ageDays < 0 || !areValidBoundaries(boundaries)) {
    throw new DomainError("VALIDATION_FAILED");
  }

  const [first, second, third] = boundaries;
  if (ageDays <= first) {
    return `0–${first}`;
  }
  if (ageDays <= second) {
    return `${first + 1}–${second}`;
  }
  return ageDays <= third ? `${second + 1}–${third}` : `${third + 1}+`;
};
