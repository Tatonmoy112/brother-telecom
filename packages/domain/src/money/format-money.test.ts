import { describe, expect, it } from "vitest";

import { formatMoney } from "./format-money.js";

describe("formatMoney (FR-GEN-002)", () => {
  it("groups the screen format the Bangladeshi way: last three digits, then pairs", () => {
    expect(formatMoney(11_000_000n, "screen")).toBe("৳ 1,10,000.00");
    expect(formatMoney(123_456_789n, "screen")).toBe("৳ 12,34,567.89");
  });

  it("groups the document format in thousands", () => {
    expect(formatMoney(11_000_000n, "document")).toBe("BDT 110,000.00");
    expect(formatMoney(123_456_789n, "document")).toBe("BDT 1,234,567.89");
  });

  it.each([
    [0n, "৳ 0.00", "BDT 0.00"],
    [1n, "৳ 0.01", "BDT 0.01"],
    [10n, "৳ 0.10", "BDT 0.10"],
    [99_999n, "৳ 999.99", "BDT 999.99"],
    [100_000n, "৳ 1,000.00", "BDT 1,000.00"],
    [1_000_000_000n, "৳ 1,00,00,000.00", "BDT 10,000,000.00"],
  ])("formats %s", (minor, screen, document) => {
    expect(formatMoney(minor, "screen")).toBe(screen);
    expect(formatMoney(minor, "document")).toBe(document);
  });

  it("keeps the sign of a negative amount, such as a recovered stock loss", () => {
    expect(formatMoney(-8_000_000n, "screen")).toBe("-৳ 80,000.00");
    expect(formatMoney(-5n, "document")).toBe("-BDT 0.05");
  });
});
