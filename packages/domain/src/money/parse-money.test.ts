import { describe, expect, it } from "vitest";

import { DomainError } from "../errors.js";

import { MAX_MONEY_MINOR, parseMoney } from "./parse-money.js";

describe("parseMoney (FR-GEN-001, FR-GEN-018)", () => {
  it.each([
    ["110000.50", 11_000_050n],
    ["0.01", 1n],
    ["1.05", 105n],
    ["1.99", 199n],
    ["100000", 10_000_000n],
  ])("reads %s as %s poisha", (text, expected) => {
    expect(parseMoney(text)).toBe(expected);
  });

  it.each([
    ["0", 0n],
    ["0.10", 10n],
    ["0.1", 10n],
    ["7.5", 750n],
    ["  250.00  ", 25_000n],
    ["007", 700n],
  ])("handles the edge %j", (text, expected) => {
    expect(parseMoney(text)).toBe(expected);
  });

  it("accepts the ceiling of one crore taka exactly", () => {
    expect(parseMoney("10000000")).toBe(MAX_MONEY_MINOR);
    expect(parseMoney("10000000.00")).toBe(1_000_000_000n);
  });

  it("refuses one poisha above the ceiling", () => {
    expect(() => parseMoney("10000000.01")).toThrow(DomainError);
  });

  it.each([
    "1.005",
    "1,000",
    "-5",
    "+5",
    "1e3",
    "",
    "   ",
    ".",
    ".5",
    "5.",
    "abc",
    "12 34",
    "٥",
    "５",
    "0x10",
    "Infinity",
    "9".repeat(40),
  ])("refuses %j with MONEY_INVALID and never rounds", (text) => {
    expect(() => parseMoney(text)).toThrow(expect.objectContaining({ code: "MONEY_INVALID" }));
  });

  it("returns a bigint, never a number", () => {
    expect(typeof parseMoney("0.07")).toBe("bigint");
    // 0.07 * 100 is 7.000000000000001 in floating point; string arithmetic gives exactly 7.
    expect(parseMoney("0.07")).toBe(7n);
    expect(parseMoney("1.15")).toBe(115n);
  });
});
