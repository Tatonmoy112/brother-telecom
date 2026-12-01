import { describe, expect, it } from "vitest";

import { isValidMobile, normalizeMobile } from "./mobile.js";

describe("normalizeMobile (FR-GEN-007)", () => {
  it.each([
    ["+880 1712-345678", "01712345678"],
    ["8801712345678", "01712345678"],
    ["(017) 12.345.678", "01712345678"],
    ["01712345678", "01712345678"],
    ["  017 1234 5678 ", "01712345678"],
  ])("turns %j into %s", (input, expected) => {
    expect(normalizeMobile(input)).toBe(expected);
  });

  it("replaces only a leading 880", () => {
    expect(normalizeMobile("01788012345")).toBe("01788012345");
  });

  it("leaves letters in place so validation can refuse them", () => {
    expect(normalizeMobile("017abc")).toBe("017abc");
    expect(normalizeMobile("")).toBe("");
  });
});

describe("isValidMobile", () => {
  it.each(["01312345678", "01712345678", "01912345678"])("accepts %s", (mobile) => {
    expect(isValidMobile(mobile)).toBe(true);
  });

  it.each([
    ["a prefix that is not a mobile operator", "01212345678"],
    ["10 digits", "0171234567"],
    ["12 digits", "017123456789"],
    ["a number that is not normalised", "+8801712345678"],
    ["letters", "0171234567a"],
    ["an empty string", ""],
    ["a landline", "0212345678"],
  ])("refuses %s", (_name, mobile) => {
    expect(isValidMobile(mobile)).toBe(false);
  });

  it("accepts every way of writing one number once it is normalised", () => {
    for (const written of ["+880 1712-345678", "8801712345678", "(017) 12.345.678"]) {
      expect(isValidMobile(normalizeMobile(written))).toBe(true);
    }
  });
});
