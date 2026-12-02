import { describe, expect, it } from "vitest";

import { DomainError } from "../errors.js";

import { assertPasswordAllowed, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./password.js";
import type { PasswordCheck } from "./password.js";

// FR-AUTH-020, document 09 §2.2: 10 to 128 characters, no composition rules, and not the login
// name, the display name, the shop name or a commonly used password.

const COMMON = new Set(["password123", "qwertyuiop", "1234567890"]);

const check = (password: string, overrides: Partial<PasswordCheck> = {}): PasswordCheck => ({
  password,
  login: "rahim.uddin",
  name: "Rahim Uddin Ahmed",
  shopName: "Brother Telecom",
  isCommon: (candidate) => COMMON.has(candidate.toLowerCase()),
  ...overrides,
});

const refusal = (input: PasswordCheck): string => {
  try {
    assertPasswordAllowed(input);
  } catch (error) {
    if (error instanceof DomainError) {
      return `${error.code}${error.path === undefined ? "" : ` at ${error.path}`}`;
    }
    throw error;
  }
  return "accepted";
};

describe("assertPasswordAllowed", () => {
  it("accepts an uncommon password of ten characters", () => {
    expect(refusal(check("tk7-Mango!"))).toBe("accepted");
  });

  it("accepts a long passphrase with spaces", () => {
    expect(refusal(check("the green rickshaw waits by the river"))).toBe("accepted");
  });

  it("has no composition rule: all digits or one letter is fine when long and uncommon", () => {
    expect(refusal(check("48151623420815"))).toBe("accepted");
    expect(refusal(check("zzzzzzzzzzzzzz"))).toBe("accepted");
  });

  it("allows exactly the shortest and the longest length", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(10);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
    expect(refusal(check("a1".repeat(5)))).toBe("accepted");
    expect(refusal(check("a1".repeat(64)))).toBe("accepted");
  });

  it.each([
    ["nine characters", "a1b2c3d4e"],
    ["129 characters", "a".repeat(129)],
    ["empty", ""],
    ["one character", "x"],
    ["far too long", "a".repeat(10_000)],
  ])("refuses a password that is %s", (_name, password) => {
    expect(refusal(check(password))).toBe("VALIDATION_FAILED at password");
  });

  it("refuses a password of spaces only, however long", () => {
    expect(refusal(check(" ".repeat(12)))).toBe("VALIDATION_FAILED at password");
    expect(refusal(check("\t\n ".repeat(4)))).toBe("VALIDATION_FAILED at password");
  });

  it("counts characters, not bytes: Bengali and emoji count once each", () => {
    // Ten Bengali letters are thirty bytes in UTF-8; ten emoji are forty.
    expect(refusal(check("কখগঘঙচছজঝঞ"))).toBe("accepted");
    expect(refusal(check("কখগঘঙচছজঝ"))).toBe("VALIDATION_FAILED at password");
    expect(refusal(check("😀".repeat(10)))).toBe("accepted");
    expect(refusal(check("😀".repeat(9)))).toBe("VALIDATION_FAILED at password");
    expect(refusal(check("😀".repeat(128)))).toBe("accepted");
    expect(refusal(check("😀".repeat(129)))).toBe("VALIDATION_FAILED at password");
  });

  it.each([
    ["the login name", "rahim.uddin", {}],
    ["the login name in other letter case", "Rahim.UDDIN", {}],
    ["the login name with spaces around", "  rahim.uddin ", {}],
    ["the display name", "Rahim Uddin Ahmed", {}],
    ["the display name in other letter case", "rahim uddin ahmed", {}],
    ["the shop name", "Brother Telecom", {}],
    ["the shop name in other letter case", "BROTHER TELECOM", {}],
    ["the shop name with spaces around", " brother telecom  ", {}],
    [
      "a long login name used as its own password",
      "shop-counter-two",
      { login: "Shop-Counter-Two" },
    ],
  ] as const)("refuses %s as the password", (_name, password, overrides) => {
    expect(refusal(check(password, overrides))).toBe("PASSWORD_TOO_COMMON at password");
  });

  it("accepts a password that only contains the login name: the rule is 'is', not 'contains'", () => {
    expect(refusal(check("rahim.uddin-2026!"))).toBe("accepted");
    expect(refusal(check("my Brother Telecom shop"))).toBe("accepted");
  });

  it("refuses a commonly used password", () => {
    expect(refusal(check("password123"))).toBe("PASSWORD_TOO_COMMON at password");
    expect(refusal(check("QwertyUiop"))).toBe("PASSWORD_TOO_COMMON at password");
  });

  it("asks about commonness only for a password of valid length", () => {
    let asked = 0;
    const isCommon = (): boolean => {
      asked += 1;
      return false;
    };

    assertPasswordAllowed(check("tk7-Mango!", { isCommon }));
    expect(refusal(check("short", { isCommon }))).toBe("VALIDATION_FAILED at password");
    expect(refusal(check("a".repeat(5000), { isCommon }))).toBe("VALIDATION_FAILED at password");

    expect(asked).toBe(1);
  });

  it("is not confused by an empty display name or shop name", () => {
    expect(refusal(check("tk7-Mango!", { name: "", shopName: "" }))).toBe("accepted");
  });

  it("never puts the password in its error", () => {
    try {
      assertPasswordAllowed(check("password123"));
    } catch (error) {
      expect(String(error)).not.toContain("password123");
      expect(JSON.stringify(error)).not.toContain("password123");
    }
  });
});
