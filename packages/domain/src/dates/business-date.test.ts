import { describe, expect, it } from "vitest";

import { DomainError } from "../errors.js";

import { addDays, compareDates, daysBetween, isBusinessDate, latestDate } from "./business-date.js";

describe("isBusinessDate (FR-GEN-003)", () => {
  it.each(["2026-11-30", "2024-02-29", "2000-02-29", "2026-12-31", "2026-01-01"])(
    "accepts %s",
    (date) => {
      expect(isBusinessDate(date)).toBe(true);
    },
  );

  it.each([
    ["a day that does not exist", "2026-02-30"],
    ["29 February outside a leap year", "2026-02-29"],
    ["29 February in a century that is not a leap year", "1900-02-29"],
    ["month 13", "2026-13-01"],
    ["month 0", "2026-00-10"],
    ["day 0", "2026-05-00"],
    ["31 April", "2026-04-31"],
    ["a short form", "26-1-1"],
    ["the display form", "30/11/2026"],
    ["a timestamp", "2026-11-30T10:00:00Z"],
    ["an empty string", ""],
    ["spaces around it", " 2026-11-30 "],
  ])("refuses %s", (_name, date) => {
    expect(isBusinessDate(date)).toBe(false);
  });
});

describe("compareDates", () => {
  it("orders dates", () => {
    expect(compareDates("2026-11-29", "2026-11-30")).toBe(-1);
    expect(compareDates("2026-11-30", "2026-11-30")).toBe(0);
    expect(compareDates("2027-01-01", "2026-12-31")).toBe(1);
  });

  it("refuses something that is not a date", () => {
    expect(() => compareDates("2026-02-30", "2026-03-01")).toThrow(DomainError);
  });
});

describe("addDays", () => {
  it.each([
    ["2026-11-30", 1, "2026-12-01"],
    ["2026-12-31", 1, "2027-01-01"],
    ["2027-01-01", -1, "2026-12-31"],
    ["2024-02-28", 1, "2024-02-29"],
    ["2024-02-29", 1, "2024-03-01"],
    ["2026-02-28", 1, "2026-03-01"],
    ["2027-01-03", -7, "2026-12-27"],
    ["2026-11-30", 0, "2026-11-30"],
    ["2026-11-30", 365, "2027-11-30"],
  ])("%s plus %i days is %s", (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });

  it("refuses a fraction of a day", () => {
    expect(() => addDays("2026-11-30", 1.5)).toThrow(DomainError);
  });
});

describe("daysBetween", () => {
  it.each([
    ["2026-11-20", "2026-11-29", 9],
    ["2026-11-30", "2026-11-30", 0],
    ["2026-12-31", "2027-01-01", 1],
    ["2027-01-01", "2026-12-31", -1],
    ["2024-01-01", "2025-01-01", 366],
  ])("from %s to %s is %i", (from, to, expected) => {
    expect(daysBetween(from, to)).toBe(expected);
  });

  it("is the inverse of addDays", () => {
    for (const days of [-400, -1, 0, 1, 59, 60, 365, 1461]) {
      expect(daysBetween("2024-01-01", addDays("2024-01-01", days))).toBe(days);
    }
  });
});

describe("latestDate", () => {
  it("returns the latest of several dates", () => {
    expect(latestDate(["2026-11-01", "2026-11-30", "2026-10-31"])).toBe("2026-11-30");
  });

  it("refuses an empty list", () => {
    expect(() => latestDate([])).toThrow(DomainError);
  });
});
