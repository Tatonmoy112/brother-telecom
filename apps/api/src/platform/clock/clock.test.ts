import { isBusinessDate } from "@bt/domain";
import { afterEach, describe, expect, it } from "vitest";

import { businessDateOf, systemClock } from "./clock.js";
import { fixedClock } from "./fixed-clock.js";

// The shop is in Asia/Dhaka, six hours ahead of UTC all year: its day starts at 18:00 UTC.

const at = (instant: string): string => businessDateOf(new Date(instant));

describe("businessDateOf", () => {
  it("gives the Dhaka date in the middle of the day", () => {
    expect(at("2026-11-30T06:00:00.000Z")).toBe("2026-11-30");
  });

  it("stays on the old day until the last millisecond before Dhaka midnight", () => {
    expect(at("2026-11-30T17:59:59.999Z")).toBe("2026-11-30");
  });

  it("moves to the new day exactly at Dhaka midnight", () => {
    expect(at("2026-11-30T18:00:00.000Z")).toBe("2026-12-01");
  });

  it("is a day ahead of UTC in the last six hours of the UTC day", () => {
    expect(at("2026-11-30T23:59:59.999Z")).toBe("2026-12-01");
    expect(at("2026-12-01T00:00:00.000Z")).toBe("2026-12-01");
  });

  it("crosses the year end", () => {
    expect(at("2026-12-31T17:59:59.999Z")).toBe("2026-12-31");
    expect(at("2026-12-31T18:00:00.000Z")).toBe("2027-01-01");
  });

  it("knows a leap day", () => {
    expect(at("2028-02-28T18:00:00.000Z")).toBe("2028-02-29");
    expect(at("2028-02-29T18:00:00.000Z")).toBe("2028-03-01");
    expect(at("2027-02-28T18:00:00.000Z")).toBe("2027-03-01");
  });

  it("writes months and days with two digits and years with four", () => {
    expect(at("2026-01-04T12:00:00.000Z")).toBe("2026-01-04");
    expect(at("0999-06-15T12:00:00.000Z")).toBe("0999-06-15");
  });

  it("refuses a date that is not a real instant", () => {
    expect(() => at("not a date")).toThrow(RangeError);
  });

  describe("whatever time zone the server runs in", () => {
    const original = process.env["TZ"];

    afterEach(() => {
      if (original === undefined) {
        delete process.env["TZ"];
      } else {
        process.env["TZ"] = original;
      }
    });

    it.each(["UTC", "Asia/Dhaka", "America/New_York", "Pacific/Kiritimati"])(
      "answers the same with TZ=%s",
      (zone) => {
        process.env["TZ"] = zone;

        expect(at("2026-11-30T17:59:59.999Z")).toBe("2026-11-30");
        expect(at("2026-11-30T18:00:00.000Z")).toBe("2026-12-01");
      },
    );
  });
});

describe("systemClock", () => {
  it("reads the real time", () => {
    const before = Date.now();
    const now = systemClock.now().getTime();
    const after = Date.now();

    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(after);
  });

  it("gives today as a business date that agrees with its own instant", () => {
    const earlier = businessDateOf(systemClock.now());
    const today = systemClock.today();
    const later = businessDateOf(systemClock.now());

    expect(isBusinessDate(today)).toBe(true);
    // Equal to one of the two, even when the test runs across midnight.
    expect([earlier, later]).toContain(today);
  });
});

describe("fixedClock", () => {
  it("always answers with the instant it was given", () => {
    const clock = fixedClock("2026-11-30T20:00:00.000Z");

    expect(clock.now().toISOString()).toBe("2026-11-30T20:00:00.000Z");
    expect(clock.now().toISOString()).toBe("2026-11-30T20:00:00.000Z");
    // 20:00 UTC is 02:00 the next morning in the shop (TC-DB-10).
    expect(clock.today()).toBe("2026-12-01");
  });

  it("hands out a new object each time, so a caller cannot move the clock", () => {
    const clock = fixedClock("2026-11-30T06:00:00.000Z");

    clock.now().setUTCFullYear(1999);

    expect(clock.now().toISOString()).toBe("2026-11-30T06:00:00.000Z");
    expect(clock.today()).toBe("2026-11-30");
  });

  it("refuses an instant that is not a date", () => {
    expect(() => fixedClock("yesterday")).toThrow(RangeError);
  });
});
