import { describe, expect, it } from "vitest";

import { MAX_SALE_LINES, priceSale } from "./price-sale.js";

const line = (priceMinor: bigint): { priceMinor: bigint } => ({ priceMinor });

describe("priceSale (FR-SAL-006, FR-SAL-007)", () => {
  it("prices two phones with a discount shared in proportion to price", () => {
    const priced = priceSale([line(11_000_000n), line(4_500_000n)], 50_000n);

    expect(priced.subtotalMinor).toBe(15_500_000n);
    expect(priced.discountMinor).toBe(50_000n);
    expect(priced.totalMinor).toBe(15_450_000n);
    expect(priced.lines).toEqual([
      { priceMinor: 11_000_000n, discountMinor: 35_484n, amountMinor: 10_964_516n },
      { priceMinor: 4_500_000n, discountMinor: 14_516n, amountMinor: 4_485_484n },
    ]);
  });

  it("splits a discount of 1.01 over two equal phones as 0.51 and 0.50", () => {
    const priced = priceSale([line(100_000n), line(100_000n)], 101n);
    expect(priced.lines.map((l) => l.discountMinor)).toEqual([51n, 50n]);
  });

  it("leaves prices untouched without a discount", () => {
    const priced = priceSale([line(500n)], 0n);
    expect(priced.lines).toEqual([{ priceMinor: 500n, discountMinor: 0n, amountMinor: 500n }]);
    expect(priced.totalMinor).toBe(500n);
  });

  it("accepts a discount one poisha below the subtotal", () => {
    const priced = priceSale([line(1_000n), line(1_000n)], 1_999n);
    expect(priced.totalMinor).toBe(1n);
    expect(priced.lines.reduce((sum, l) => sum + l.amountMinor, 0n)).toBe(1n);
  });

  it("can leave a very cheap line with an amount of zero", () => {
    const priced = priceSale([line(1n), line(1_000_000n)], 1_000_000n);
    expect(priced.lines[0]).toEqual({ priceMinor: 1n, discountMinor: 1n, amountMinor: 0n });
    expect(priced.totalMinor).toBe(1n);
  });

  it("accepts the largest sale allowed", () => {
    const lines = Array.from({ length: MAX_SALE_LINES }, () => line(100n));
    expect(priceSale(lines, 0n).subtotalMinor).toBe(BigInt(MAX_SALE_LINES) * 100n);
  });

  it("keeps every line amount within its price, and the amounts summing to the total", () => {
    const priced = priceSale([line(3n), line(7n), line(11n), line(13n)], 33n);
    priced.lines.forEach((l) => {
      expect(l.amountMinor).toBeGreaterThanOrEqual(0n);
      expect(l.discountMinor).toBeLessThanOrEqual(l.priceMinor);
    });
    expect(priced.lines.reduce((sum, l) => sum + l.amountMinor, 0n)).toBe(priced.totalMinor);
  });

  it.each([
    ["equal to the subtotal", 2_000n],
    ["above the subtotal", 2_001n],
  ])("refuses a discount %s", (_name, discount) => {
    expect(() => priceSale([line(1_000n), line(1_000n)], discount)).toThrow(
      expect.objectContaining({ code: "DISCOUNT_TOO_LARGE" }),
    );
  });

  it("refuses a negative discount", () => {
    expect(() => priceSale([line(1_000n)], -1n)).toThrow(
      expect.objectContaining({ code: "VALIDATION_FAILED", path: "discountMinor" }),
    );
  });

  it("refuses a sale with no phones", () => {
    expect(() => priceSale([], 0n)).toThrow(expect.objectContaining({ code: "VALIDATION_FAILED" }));
  });

  it("refuses one phone more than the limit", () => {
    const lines = Array.from({ length: MAX_SALE_LINES + 1 }, () => line(100n));
    expect(() => priceSale(lines, 0n)).toThrow(
      expect.objectContaining({ code: "VALIDATION_FAILED" }),
    );
  });

  it("refuses a price of zero and says which line", () => {
    expect(() => priceSale([line(100n), line(0n)], 0n)).toThrow(
      expect.objectContaining({ code: "VALIDATION_FAILED", path: "lines[1].priceMinor" }),
    );
  });
});
