import { describe, expect, it } from "vitest";

import { DomainError } from "../errors.js";

import { linesBelowStaffLimit } from "./staff-price-limit.js";

const line = (
  amountMinor: bigint,
  targetPriceMinor: bigint,
): { amountMinor: bigint; targetPriceMinor: bigint } => ({ amountMinor, targetPriceMinor });

describe("linesBelowStaffLimit (FR-SAL-033)", () => {
  it("passes a price at exactly the limit", () => {
    expect(linesBelowStaffLimit([line(9_000_000n, 10_000_000n)], 10)).toEqual([]);
  });

  it("reports the lines that are below the limit, by position", () => {
    const lines = [
      line(10_000_000n, 10_000_000n),
      line(8_999_999n, 10_000_000n),
      line(9_500_000n, 10_000_000n),
      line(1n, 10_000_000n),
    ];
    expect(linesBelowStaffLimit(lines, 10)).toEqual([1, 3]);
  });

  it("with a limit of 0 allows nothing below the target price", () => {
    expect(linesBelowStaffLimit([line(9_999_999n, 10_000_000n)], 0)).toEqual([0]);
    expect(linesBelowStaffLimit([line(10_000_000n, 10_000_000n)], 0)).toEqual([]);
  });

  it("with a limit of 100 allows any price, including zero", () => {
    expect(linesBelowStaffLimit([line(0n, 10_000_000n)], 100)).toEqual([]);
  });

  it("does not round in the seller's favour when the limit is not a whole poisha", () => {
    // 10% below a target of 0.15 is 0.135: 0.14 passes, 0.13 does not.
    expect(linesBelowStaffLimit([line(14n, 15n)], 10)).toEqual([]);
    expect(linesBelowStaffLimit([line(13n, 15n)], 10)).toEqual([0]);
  });

  it("stays exact for amounts far beyond what a number can hold", () => {
    const target = 9_007_199_254_740_993_000n;
    expect(linesBelowStaffLimit([line((target * 90n) / 100n, target)], 10)).toEqual([]);
    expect(linesBelowStaffLimit([line((target * 90n) / 100n - 1n, target)], 10)).toEqual([0]);
  });

  it("returns nothing for no lines", () => {
    expect(linesBelowStaffLimit([], 10)).toEqual([]);
  });

  it.each([-1, 101, 2.5, Number.NaN])("refuses a limit of %s percent", (limit) => {
    expect(() => linesBelowStaffLimit([line(1n, 1n)], limit)).toThrow(DomainError);
  });
});
