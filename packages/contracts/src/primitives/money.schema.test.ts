import { MAX_MONEY_MINOR } from "@bt/domain";
import { describe, expect, it } from "vitest";

import { moneyMinorSchema, priceMinorSchema, toWireMoney } from "./money.schema.js";

describe("moneyMinorSchema (document 07 §1, FR-GEN-018)", () => {
  it("reads whole poisha from JSON as a bigint", () => {
    expect(moneyMinorSchema.parse(11_000_000)).toBe(11_000_000n);
  });

  it("accepts zero and the ceiling exactly", () => {
    expect(moneyMinorSchema.parse(0)).toBe(0n);
    expect(moneyMinorSchema.parse(Number(MAX_MONEY_MINOR))).toBe(MAX_MONEY_MINOR);
  });

  it.each([
    ["one poisha above the ceiling", Number(MAX_MONEY_MINOR) + 1],
    ["a negative amount", -1],
    ["a fraction of a poisha", 1.5],
    ["a string", "100"],
    ["not a number", Number.NaN],
    ["infinity", Number.POSITIVE_INFINITY],
    ["null", null],
    ["nothing", undefined],
    ["a number too large to be exact", Number.MAX_SAFE_INTEGER + 2],
    ["an object", { minor: 100 }],
  ])("refuses %s", (_name, value) => {
    expect(moneyMinorSchema.safeParse(value).success).toBe(false);
  });
});

describe("priceMinorSchema", () => {
  it("accepts one poisha and the ceiling", () => {
    expect(priceMinorSchema.parse(1)).toBe(1n);
    expect(priceMinorSchema.parse(Number(MAX_MONEY_MINOR))).toBe(MAX_MONEY_MINOR);
  });

  it("refuses a price of zero", () => {
    expect(priceMinorSchema.safeParse(0).success).toBe(false);
  });
});

describe("toWireMoney", () => {
  it("turns poisha back into a JSON number", () => {
    expect(toWireMoney(15_450_000n)).toBe(15_450_000);
    expect(toWireMoney(0n)).toBe(0);
    expect(toWireMoney(-8_000_000n)).toBe(-8_000_000);
  });

  it("round-trips through the schema", () => {
    for (const minor of [0n, 1n, 99n, 123_456_789n, MAX_MONEY_MINOR]) {
      expect(moneyMinorSchema.parse(toWireMoney(minor))).toBe(minor);
    }
  });

  it("carries a report total far above the single-field ceiling", () => {
    expect(toWireMoney(5_000_000_000_000n)).toBe(5_000_000_000_000);
  });

  it("refuses an amount JSON cannot carry exactly, instead of sending a wrong figure", () => {
    expect(() => toWireMoney(9_007_199_254_740_993n)).toThrow(RangeError);
    expect(() => toWireMoney(-9_007_199_254_740_993n)).toThrow(RangeError);
  });
});
