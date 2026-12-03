import { describe, expect, it } from "vitest";

import { searchPattern } from "./search-pattern.js";

describe("searchPattern", () => {
  it("wraps the text so that it is found anywhere in a value", () => {
    expect(searchPattern("galaxy")).toBe("%galaxy%");
    expect(searchPattern("গ্যালাক্সি a55")).toBe("%গ্যালাক্সি a55%");
  });

  it("gives nothing when there is nothing to search for", () => {
    expect(searchPattern(undefined)).toBeUndefined();
    expect(searchPattern("")).toBeUndefined();
  });

  it("takes %, _ and the backslash as what the user typed", () => {
    expect(searchPattern("100%")).toBe(String.raw`%100\%%`);
    expect(searchPattern("a_b")).toBe(String.raw`%a\_b%`);
    expect(searchPattern(String.raw`a\b`)).toBe(String.raw`%a\\b%`);
    expect(searchPattern(String.raw`%_\%`)).toBe(String.raw`%\%\_\\\%%`);
  });

  it("leaves every other character alone, quotes included", () => {
    expect(searchPattern(`o'neil "x" ; --`)).toBe(`%o'neil "x" ; --%`);
  });
});
