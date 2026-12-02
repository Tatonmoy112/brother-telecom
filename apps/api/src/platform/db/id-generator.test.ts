import { describe, expect, it } from "vitest";

import type { Clock } from "../clock/clock.js";
import { fixedClock } from "../clock/fixed-clock.js";

import { createIdGenerator } from "./id-generator.js";

// UUIDv7 (docs/06-database-design.md §2): the first 48 bits are the time in milliseconds, so rows
// written later sort later and indexes stay compact.

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const timeOf = (id: string): number => Number.parseInt(id.replaceAll("-", "").slice(0, 12), 16);

/** A clock a test moves by hand. */
const movableClock = (startIso: string): Clock & { set: (iso: string) => void } => {
  let current = fixedClock(startIso);
  return {
    now: () => current.now(),
    today: () => current.today(),
    set: (iso) => {
      current = fixedClock(iso);
    },
  };
};

describe("createIdGenerator", () => {
  it("makes a UUID of version 7 with the standard variant", () => {
    const newId = createIdGenerator(fixedClock("2026-11-30T18:00:00.000Z"));

    for (let count = 0; count < 500; count += 1) {
      expect(newId()).toMatch(UUID_V7);
    }
  });

  it("puts the clock's time in the first 48 bits", () => {
    const instant = "2026-11-30T18:00:00.123Z";
    const newId = createIdGenerator(fixedClock(instant));

    expect(timeOf(newId())).toBe(Date.parse(instant));
  });

  it("makes IDs that sort in the order they were made as time passes", () => {
    const clock = movableClock("2026-11-30T18:00:00.000Z");
    const newId = createIdGenerator(clock);
    const first = newId();
    clock.set("2026-11-30T18:00:00.001Z");
    const second = newId();
    clock.set("2026-12-01T00:00:00.000Z");
    const third = newId();

    expect([third, first, second].sort()).toEqual([first, second, third]);
  });

  it("makes 100,000 IDs in one millisecond, all different and already in order", () => {
    const newId = createIdGenerator(fixedClock("2026-11-30T18:00:00.000Z"));
    const ids = Array.from({ length: 100_000 }, () => newId());

    expect(new Set(ids).size).toBe(100_000);
    expect(ids.every((id, index) => index === 0 || (ids[index - 1] ?? "") < id)).toBe(true);
    expect(ids.every((id) => UUID_V7.test(id))).toBe(true);
  });

  it("stays unique and increasing when the clock steps back", () => {
    const clock = movableClock("2026-11-30T18:00:00.000Z");
    const newId = createIdGenerator(clock);
    const before = Array.from({ length: 100 }, () => newId());
    clock.set("2026-11-30T17:00:00.000Z");
    const after = Array.from({ length: 100 }, () => newId());
    const all = [...before, ...after];

    expect(new Set(all).size).toBe(200);
    expect([...all].sort()).toEqual(all);
  });

  it("works far in the future and at the start of Unix time", () => {
    expect(createIdGenerator(fixedClock("2100-01-01T00:00:00.000Z"))()).toMatch(UUID_V7);
    expect(createIdGenerator(fixedClock("1970-01-01T00:00:00.000Z"))()).toMatch(UUID_V7);
    expect(timeOf(createIdGenerator(fixedClock("2100-01-01T00:00:00.000Z"))())).toBe(
      Date.parse("2100-01-01T00:00:00.000Z"),
    );
  });

  it("does not repeat between two generators at the same instant", () => {
    const one = createIdGenerator(fixedClock("2026-11-30T18:00:00.000Z"));
    const two = createIdGenerator(fixedClock("2026-11-30T18:00:00.000Z"));
    const ids = Array.from({ length: 20_000 }, (_unused, index) =>
      index % 2 === 0 ? one() : two(),
    );

    expect(new Set(ids).size).toBe(20_000);
  });

  it("is not predictable from the ID before it", () => {
    const newId = createIdGenerator(fixedClock("2026-11-30T18:00:00.000Z"));
    const tails = new Set(Array.from({ length: 1000 }, () => newId().slice(19)));

    // The last 62 bits are random for every ID.
    expect(tails.size).toBe(1000);
  });
});
