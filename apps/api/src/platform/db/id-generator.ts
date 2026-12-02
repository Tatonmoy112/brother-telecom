import { randomBytes, randomInt } from "node:crypto";

import type { Clock } from "../clock/clock.js";

// Primary keys are UUIDv7 (docs/06-database-design.md §2, RFC 9562): the first 48 bits are the
// time in milliseconds, so rows written later sort later and an index grows at its end instead of
// being written all over. PostgreSQL 17 has no function for it, so the application makes the IDs.
//
//   48 bits  time in milliseconds
//    4 bits  version (7)
//   12 bits  a counter, so IDs made in the same millisecond keep their order
//    2 bits  variant
//   62 bits  random

export type IdGenerator = () => string;

const COUNTER_LIMIT = 0x1000;
/** A new millisecond starts its counter in the lower half, leaving room to count upwards. */
const COUNTER_START_BELOW = 0x800;

const hex = (value: number, digits: number): string => value.toString(16).padStart(digits, "0");

export const createIdGenerator = (clock: Clock): IdGenerator => {
  let lastTime = -1;
  let counter = 0;

  /** Moves to the next (time, counter) pair, which is always greater than the one before. */
  const advance = (): void => {
    const now = clock.now().getTime();
    if (now > lastTime) {
      lastTime = now;
      counter = randomInt(COUNTER_START_BELOW);
      return;
    }
    // The same millisecond, or a clock that stepped back: keep counting from the last ID.
    counter += 1;
    if (counter === COUNTER_LIMIT) {
      // 4096 IDs in one millisecond: borrow the next millisecond rather than repeat or go back.
      lastTime += 1;
      counter = 0;
    }
  };

  return () => {
    advance();
    const random = randomBytes(8);
    // The two highest bits of the last 64 are the variant, `10`.
    random[0] = ((random[0] ?? 0) & 0x3f) | 0x80;
    const tail = random.toString("hex");
    const time = hex(lastTime, 12);

    return [
      time.slice(0, 8),
      time.slice(8),
      `7${hex(counter, 3)}`,
      tail.slice(0, 4),
      tail.slice(4),
    ].join("-");
  };
};
