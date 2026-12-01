import { describe, expect, it } from "vitest";

import { outageSaleDate } from "./outage-sale-date.js";

const today = "2026-11-30";

describe("outageSaleDate (FR-SAL-028)", () => {
  it("uses the paper date when it is within seven days", () => {
    expect(outageSaleDate({ paperDate: "2026-11-28", today, deviceLastEventOn: [] })).toBe(
      "2026-11-28",
    );
  });

  it("uses today for a paper sale written today", () => {
    expect(outageSaleDate({ paperDate: today, today, deviceLastEventOn: ["2026-11-01"] })).toBe(
      today,
    );
  });

  it("uses a paper date of exactly seven days ago", () => {
    expect(outageSaleDate({ paperDate: "2026-11-23", today, deviceLastEventOn: [] })).toBe(
      "2026-11-23",
    );
  });

  it("dates a paper sale older than seven days seven days back", () => {
    expect(outageSaleDate({ paperDate: "2026-11-20", today, deviceLastEventOn: [] })).toBe(
      "2026-11-23",
    );
  });

  it("moves the date forward to a phone's later event", () => {
    expect(
      outageSaleDate({
        paperDate: "2026-11-25",
        today,
        deviceLastEventOn: ["2026-11-10", "2026-11-27"],
      }),
    ).toBe("2026-11-27");
  });

  it("counts seven days across a year end", () => {
    expect(
      outageSaleDate({ paperDate: "2026-12-20", today: "2027-01-03", deviceLastEventOn: [] }),
    ).toBe("2026-12-27");
  });

  it("refuses a paper date in the future", () => {
    expect(() => outageSaleDate({ paperDate: "2026-12-01", today, deviceLastEventOn: [] })).toThrow(
      expect.objectContaining({ code: "DATE_INVALID" }),
    );
  });

  it("refuses something that is not a date", () => {
    expect(() => outageSaleDate({ paperDate: "28/11/2026", today, deviceLastEventOn: [] })).toThrow(
      expect.objectContaining({ code: "DATE_INVALID" }),
    );
  });
});
