import { describe, expect, it } from "vitest";

import { DomainError } from "../errors.js";

import { ageBand } from "./age-band.js";

const boundaries = [30, 60, 90] as const;

describe("ageBand (SRS §13.4)", () => {
  it.each([
    [0, "0–30"],
    [15, "0–30"],
    [30, "0–30"],
    [31, "31–60"],
    [60, "31–60"],
    [61, "61–90"],
    [90, "61–90"],
    [91, "91+"],
    [4_000, "91+"],
  ])("%i days is in the band %s", (age, band) => {
    expect(ageBand(age, boundaries)).toBe(band);
  });

  it("follows the boundaries the Owner sets", () => {
    expect(ageBand(8, [7, 14, 21])).toBe("8–14");
    expect(ageBand(22, [7, 14, 21])).toBe("22+");
  });

  it.each([-1, 1.5, Number.NaN])("refuses an age of %s days", (age) => {
    expect(() => ageBand(age, boundaries)).toThrow(DomainError);
  });

  it.each([[[30, 30, 90]], [[60, 30, 90]], [[0, 30, 60]]] as const)(
    "refuses boundaries that are not positive and increasing: %j",
    (bad) => {
      expect(() => ageBand(10, bad)).toThrow(DomainError);
    },
  );
});
