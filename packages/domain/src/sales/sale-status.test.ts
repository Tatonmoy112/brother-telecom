import { describe, expect, it } from "vitest";

import { type SaleLineState, saleStatusAfter } from "./sale-status.js";

const open: SaleLineState = { closedReason: null };
const returned: SaleLineState = { closedReason: "returned" };
const cancelled: SaleLineState = { closedReason: "cancelled" };

describe("saleStatusAfter (SRS §10.4)", () => {
  it.each([
    ["all lines open", [open, open], "completed"],
    ["one of two returned", [returned, open], "partially_returned"],
    ["all returned", [returned, returned], "returned"],
    ["all cancelled", [cancelled, cancelled], "cancelled"],
    ["a single open line", [open], "completed"],
    ["a single returned line", [returned], "returned"],
    ["a single cancelled line", [cancelled], "cancelled"],
  ] as const)("%s → %s", (_name, lines, expected) => {
    expect(saleStatusAfter(lines)).toBe(expected);
  });

  it("goes back to completed when the only return is voided and its line reopens", () => {
    expect(saleStatusAfter([returned, open])).toBe("partially_returned");
    expect(saleStatusAfter([open, open])).toBe("completed");
  });

  it("treats a cancelled line beside an open or returned one as a defect", () => {
    expect(() => saleStatusAfter([cancelled, open])).toThrow(/cancelled/i);
    expect(() => saleStatusAfter([cancelled, returned])).toThrow(/cancelled/i);
  });

  it("refuses a sale with no lines", () => {
    expect(() => saleStatusAfter([])).toThrow();
  });
});
