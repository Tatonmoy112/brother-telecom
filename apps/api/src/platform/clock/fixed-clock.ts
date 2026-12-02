import { businessDateOf } from "./clock.js";
import type { Clock } from "./clock.js";

/**
 * A clock that stands still at one instant, given as ISO 8601 text.
 * For tests: a rule about dates is tested at the exact minute that matters, such as midnight.
 */
export const fixedClock = (isoInstant: string): Clock => {
  const time = new Date(isoInstant).getTime();
  if (Number.isNaN(time)) {
    throw new RangeError("fixedClock needs an ISO 8601 instant, such as 2026-11-30T18:00:00.000Z");
  }

  return {
    // A new object each time, so a caller that changes the date it received cannot move the clock.
    now: () => new Date(time),
    today: () => businessDateOf(new Date(time)),
  };
};
