import { describe, expect, it } from "vitest";

import { businessDateSchema, imeiSchema, loginSchema, mobileSchema } from "./formats.schema.js";

describe("businessDateSchema (document 07 §1)", () => {
  it.each(["2026-11-30", "2024-02-29"])("accepts %s", (date) => {
    expect(businessDateSchema.parse(date)).toBe(date);
  });

  it.each([
    ["a day that does not exist", "2026-02-30"],
    ["the display form", "30/11/2026"],
    ["a timestamp", "2026-11-30T10:00:00Z"],
    ["a number", 20_261_130],
    ["an empty string", ""],
    ["null", null],
  ])("refuses %s", (_name, value) => {
    expect(businessDateSchema.safeParse(value).success).toBe(false);
  });
});

describe("imeiSchema (FR-PUR-004)", () => {
  it("accepts a valid IMEI", () => {
    expect(imeiSchema.parse("356938035643809")).toBe("356938035643809");
  });

  it("trims the spaces and line end a scanner may add", () => {
    expect(imeiSchema.parse(" 356938035643809\n")).toBe("356938035643809");
  });

  it.each([
    ["a wrong check digit", "356938035643808"],
    ["14 digits", "35693803564380"],
    ["a number instead of text", 356_938_035_643_809],
    ["an empty string", ""],
  ])("refuses %s", (_name, value) => {
    expect(imeiSchema.safeParse(value).success).toBe(false);
  });

  it("reports IMEI_INVALID so the form can show the catalogue message", () => {
    const result = imeiSchema.safeParse("123");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("IMEI_INVALID");
  });
});

describe("mobileSchema (FR-GEN-007)", () => {
  it("returns the stored form of the number", () => {
    expect(mobileSchema.parse("+880 1712-345678")).toBe("01712345678");
    expect(mobileSchema.parse("01712345678")).toBe("01712345678");
  });

  it.each([
    ["a prefix that is not a mobile operator", "01212345678"],
    ["letters", "0171234567a"],
    ["an empty string", ""],
    ["a number instead of text", 1_712_345_678],
  ])("refuses %s", (_name, value) => {
    expect(mobileSchema.safeParse(value).success).toBe(false);
  });

  it("reports MOBILE_INVALID", () => {
    expect(mobileSchema.safeParse("12345").error?.issues[0]?.message).toBe("MOBILE_INVALID");
  });
});

describe("loginSchema (SRS §4: 3 to 40 letters, digits, dot, underscore, hyphen)", () => {
  it.each(["abc", "rahim.uddin", "counter_2", "shop-owner", "A1b", "a".repeat(40)])(
    "accepts %s",
    (login) => {
      expect(loginSchema.parse(login)).toBe(login);
    },
  );

  it("removes the spaces a person types around it", () => {
    expect(loginSchema.parse("  rahim.uddin ")).toBe("rahim.uddin");
  });

  it.each([
    ["two characters", "ab"],
    ["41 characters", "a".repeat(41)],
    ["a space inside", "rahim uddin"],
    ["an at sign", "rahim@shop"],
    ["a slash", "rahim/uddin"],
    ["Bengali letters", "রহিম"],
    ["an empty string", ""],
    ["spaces only", "    "],
    ["a number", 12345],
    ["null", null],
  ])("refuses %s", (_name, value) => {
    expect(loginSchema.safeParse(value).success).toBe(false);
  });
});
