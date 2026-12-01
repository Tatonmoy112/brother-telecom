import { describe, expect, it } from "vitest";

import { isValidImei } from "./imei.js";

describe("isValidImei (FR-PUR-004)", () => {
  it.each(["356938035643809", "490154203237518", "352099001761481"])("accepts %s", (imei) => {
    expect(isValidImei(imei)).toBe(true);
  });

  it("accepts an IMEI that starts with zero", () => {
    expect(isValidImei("012345678901237")).toBe(true);
  });

  it("accepts an IMEI whose check digit is zero", () => {
    expect(isValidImei("100000000000900")).toBe(true);
  });

  it.each([
    ["a wrong check digit", "356938035643808"],
    ["two swapped digits", "356938035643089"],
    ["14 digits", "35693803564380"],
    ["16 digits", "3569380356438091"],
    ["a letter", "35693803564380A"],
    ["a space inside", "356938 35643809"],
    ["spaces around it", " 356938035643809 "],
    ["an empty string", ""],
    ["full-width digits", "３５６９３８０３５６４３８０９"],
    ["a hyphenated number", "35-693803-564380-9"],
  ])("refuses %s", (_name, imei) => {
    expect(isValidImei(imei)).toBe(false);
  });
});
