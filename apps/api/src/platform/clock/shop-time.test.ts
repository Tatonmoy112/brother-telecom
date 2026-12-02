import { describe, expect, it } from "vitest";

import { businessDateOf } from "./clock.js";
import { latestShopTime, startOfHour, subtractDays, subtractMs } from "./shop-time.js";

const at = (iso: string): Date => new Date(iso);

describe("shop time", () => {
  it("agrees with the time-zone database about when the shop's day starts", () => {
    // If Bangladesh ever changed its offset, this fails and the constant must follow.
    for (const day of ["2026-01-15", "2026-06-15", "2026-12-15", "2030-03-31", "2030-10-31"]) {
      const midnight = latestShopTime("00:00", at(`${day}T12:00:00.000Z`));

      expect(businessDateOf(midnight)).toBe(day);
      expect(businessDateOf(subtractMs(midnight, 1))).not.toBe(day);
    }
  });

  it("finds the last time the shop's clocks showed a time of day", () => {
    expect(latestShopTime("04:00", at("2026-12-02T03:00:00.000Z")).toISOString()).toBe(
      "2026-12-01T22:00:00.000Z",
    );
    expect(latestShopTime("04:00", at("2026-12-01T21:59:59.999Z")).toISOString()).toBe(
      "2026-11-30T22:00:00.000Z",
    );
  });

  it("subtracts time without regard to any calendar", () => {
    expect(subtractDays(at("2026-03-01T00:00:00.000Z"), 1).toISOString()).toBe(
      "2026-02-28T00:00:00.000Z",
    );
    expect(subtractMs(at("2026-01-01T00:00:00.000Z"), 1).toISOString()).toBe(
      "2025-12-31T23:59:59.999Z",
    );
  });

  it("finds the start of the hour", () => {
    expect(startOfHour(at("2026-12-02T10:59:59.999Z")).toISOString()).toBe(
      "2026-12-02T10:00:00.000Z",
    );
  });

  it("does not change the instant it was given", () => {
    const instant = at("2026-12-02T10:25:00.000Z");

    startOfHour(instant);
    subtractDays(instant, 3);
    latestShopTime("04:00", instant);

    expect(instant.toISOString()).toBe("2026-12-02T10:25:00.000Z");
  });
});
