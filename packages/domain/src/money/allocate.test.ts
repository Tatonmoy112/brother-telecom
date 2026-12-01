import { describe, expect, it } from "vitest";

import { DomainError } from "../errors.js";

import { allocate } from "./allocate.js";

const sum = (values: readonly bigint[]): bigint =>
  values.reduce((total, value) => total + value, 0n);

/** A small repeatable generator, so a failing case can be reproduced. */
const sequence = (seed: number): (() => bigint) => {
  let state = BigInt(seed);
  return () => {
    state = (state * 6_364_136_223_846_793_005n + 1_442_695_040_888_963_407n) % 2n ** 64n;
    return state >> 33n;
  };
};

describe("allocate (SRS §13.1)", () => {
  it("shares 101 over two equal weights as 51 and 50", () => {
    expect(allocate(101n, [1n, 1n])).toEqual([51n, 50n]);
  });

  it("shares in proportion to the weights", () => {
    expect(allocate(50_000n, [11_000_000n, 4_500_000n])).toEqual([35_484n, 14_516n]);
  });

  it("gives everything to a single weight", () => {
    expect(allocate(999n, [5n])).toEqual([999n]);
  });

  it("returns zeros for a total of zero", () => {
    expect(allocate(0n, [3n, 7n])).toEqual([0n, 0n]);
  });

  it("returns zeros when there is nothing to share and every weight is zero", () => {
    expect(allocate(0n, [0n, 0n])).toEqual([0n, 0n]);
  });

  it("gives nothing to a weight of zero, including the left-over poisha", () => {
    expect(allocate(10n, [0n, 3n, 3n, 3n])).toEqual([0n, 4n, 3n, 3n]);
  });

  it("handles a tiny weight beside a huge one", () => {
    const shares = allocate(1_000_000n, [1n, 1_000_000n]);
    expect(shares).toEqual([1n, 999_999n]);
    expect(sum(shares)).toBe(1_000_000n);
  });

  it("always sums to the total, and never exceeds a weight when the total is below the weights", () => {
    const next = sequence(20_261_201);
    for (let round = 0; round < 500; round++) {
      const count = Number(next() % 8n) + 1;
      const weights = Array.from({ length: count }, () => (next() % 5_000_000n) + 1n);
      const total = next() % sum(weights);
      const shares = allocate(total, weights);

      expect(sum(shares)).toBe(total);
      shares.forEach((share, index) => {
        expect(share).toBeGreaterThanOrEqual(0n);
        expect(share).toBeLessThanOrEqual(weights[index]!);
      });
    }
  });

  it.each([
    ["no weights", 10n, []],
    ["a negative total", -1n, [1n, 1n]],
    ["a negative weight", 10n, [5n, -1n]],
    ["weights that are all zero with something to share", 10n, [0n, 0n]],
  ])("refuses %s", (_name, total, weights) => {
    expect(() => allocate(total, weights)).toThrow(DomainError);
  });
});
