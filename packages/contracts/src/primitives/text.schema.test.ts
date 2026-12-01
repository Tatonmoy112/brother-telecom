import { describe, expect, it } from "vitest";

import { reasonSchema, searchTextSchema, trimmedText } from "./text.schema.js";

describe("trimmedText (FR-GEN-008)", () => {
  const name = trimmedText(1, 5);

  it("returns the text without surrounding spaces", () => {
    expect(name.parse("  Rahim ")).toBe("Rahim");
  });

  it("accepts exactly the minimum and the maximum length", () => {
    expect(name.parse("a")).toBe("a");
    expect(name.parse("abcde")).toBe("abcde");
  });

  it("measures the length after trimming", () => {
    expect(name.parse("  abcde  ")).toBe("abcde");
  });

  it.each([
    ["only spaces", "   "],
    ["an empty string", ""],
    ["one character too many", "abcdef"],
    ["a number", 12],
    ["null", null],
  ])("refuses %s", (_name, value) => {
    expect(name.safeParse(value).success).toBe(false);
  });

  it("allows empty text when the minimum is zero", () => {
    expect(trimmedText(0, 5).parse("  ")).toBe("");
  });
});

describe("reasonSchema", () => {
  it("accepts 1 to 300 characters", () => {
    expect(reasonSchema.parse(" Display fault ")).toBe("Display fault");
    expect(reasonSchema.parse("x".repeat(300))).toHaveLength(300);
  });

  it("refuses a blank reason and one of 301 characters", () => {
    expect(reasonSchema.safeParse(" ").success).toBe(false);
    expect(reasonSchema.safeParse("x".repeat(301)).success).toBe(false);
  });
});

describe("searchTextSchema (FR-GEN-018)", () => {
  it("accepts up to 100 characters, and nothing at all", () => {
    expect(searchTextSchema.parse(" iphone ")).toBe("iphone");
    expect(searchTextSchema.parse("")).toBe("");
    expect(searchTextSchema.parse("x".repeat(100))).toHaveLength(100);
  });

  it("keeps the wildcard characters as ordinary text", () => {
    expect(searchTextSchema.parse("50%_off")).toBe("50%_off");
  });

  it("refuses 101 characters", () => {
    expect(searchTextSchema.safeParse("x".repeat(101)).success).toBe(false);
  });
});
