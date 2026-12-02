import { describe, expect, it } from "vitest";

import { DomainError } from "../errors.js";

import { DOCUMENT_CODE_PREFIXES, formatDocumentCode } from "./document-code.js";

describe("formatDocumentCode", () => {
  it.each([
    ["supplier", "SUP-000001"],
    ["customer", "CUS-000001"],
    ["device", "DEV-000001"],
    ["purchase", "PUR-000001"],
    ["payment", "PAY-000001"],
    ["customer_return", "RET-000001"],
    ["supplier_return", "SR-000001"],
    ["adjustment", "ADJ-000001"],
    ["verification", "VER-000001"],
    ["import", "IMP-000001"],
    ["opening", "OPN-000001"],
  ] as const)("gives a %s its prefix and six digits", (kind, code) => {
    expect(formatDocumentCode(kind, 1n)).toBe(code);
  });

  it("has exactly the eleven kinds of SRS FR-GEN-016, each with its own prefix", () => {
    const prefixes = Object.values(DOCUMENT_CODE_PREFIXES);

    expect(prefixes).toHaveLength(11);
    expect(new Set(prefixes).size).toBe(11);
  });

  it("pads to six digits", () => {
    expect(formatDocumentCode("payment", 42n)).toBe("PAY-000042");
    expect(formatDocumentCode("payment", 999_999n)).toBe("PAY-999999");
  });

  it("never cuts a longer number: six digits is a minimum", () => {
    expect(formatDocumentCode("device", 1_000_000n)).toBe("DEV-1000000");
    expect(formatDocumentCode("device", 123_456_789_012n)).toBe("DEV-123456789012");
  });

  it("prints a number beyond what a JavaScript number holds exactly", () => {
    expect(formatDocumentCode("device", 9_007_199_254_740_993n)).toBe("DEV-9007199254740993");
  });

  it.each([0n, -1n, -1_000_000n])("refuses %s: a sequence starts at 1", (value) => {
    expect(() => formatDocumentCode("supplier", value)).toThrow(DomainError);
  });

  it("orders codes of one kind as their numbers, up to six digits", () => {
    const codes = [5n, 40n, 300n, 2000n].map((value) => formatDocumentCode("purchase", value));

    expect([...codes].sort()).toEqual(codes);
  });
});
