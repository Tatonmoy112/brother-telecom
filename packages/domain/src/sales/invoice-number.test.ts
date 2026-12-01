import { describe, expect, it } from "vitest";

import { DomainError } from "../errors.js";

import { formatInvoiceNo } from "./invoice-number.js";

describe("formatInvoiceNo (FR-SAL-017)", () => {
  it("pads the number to five digits", () => {
    expect(formatInvoiceNo("BT", 1_001n)).toBe("BT-01001");
    expect(formatInvoiceNo("BT", 1n)).toBe("BT-00001");
  });

  it("prints 99999 in full", () => {
    expect(formatInvoiceNo("BT", 99_999n)).toBe("BT-99999");
  });

  // Edge-case review E1-02: a fixed-width pad would cut this to BT-10000 and collide with an old invoice.
  it("never cuts a number longer than five digits", () => {
    expect(formatInvoiceNo("BT", 100_000n)).toBe("BT-100000");
    expect(formatInvoiceNo("BT", 12_345_678n)).toBe("BT-12345678");
  });

  it("keeps a prefix that itself contains a hyphen", () => {
    expect(formatInvoiceNo("BT-A", 7n)).toBe("BT-A-00007");
  });

  it.each([0n, -1n])("refuses the number %s", (sequence) => {
    expect(() => formatInvoiceNo("BT", sequence)).toThrow(DomainError);
  });

  it.each(["", "bt", "B T", "ABCDEFGHIJK", "BT_1"])("refuses the prefix %j", (prefix) => {
    expect(() => formatInvoiceNo(prefix, 1n)).toThrow(DomainError);
  });
});
