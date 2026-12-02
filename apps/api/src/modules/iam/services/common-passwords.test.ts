import { PASSWORD_MIN_LENGTH, passwordLength } from "@bt/domain";
import { describe, expect, it } from "vitest";

import list from "../data/common-passwords.json" with { type: "json" };

import { isCommonPassword } from "./common-passwords.js";

// The bundled list of document 09 §2.2. It is the SecLists "10k-most-common" list, unchanged.

describe("the list of common passwords", () => {
  it("holds at least ten thousand entries, each once", () => {
    expect(list.length).toBeGreaterThanOrEqual(10_000);
    expect(new Set(list).size).toBe(list.length);
  });

  it("holds only plain entries: text, not empty, no space at either end", () => {
    for (const entry of list) {
      expect(typeof entry).toBe("string");
      expect(entry.length).toBeGreaterThan(0);
      expect(entry).toBe(entry.trim());
      expect(entry.length).toBeLessThanOrEqual(128);
    }
  });
});

describe("what the list is worth with a ten-character minimum", () => {
  it("holds only a few dozen entries long enough to be a valid password at all", () => {
    // Most common passwords are short, and the length rule already refuses those. This test keeps
    // the number in view: it is the real size of the blocklist (docs/09-security.md §2.2).
    const usable = list.filter((entry) => passwordLength(entry) >= PASSWORD_MIN_LENGTH);

    expect(usable.length).toBeGreaterThan(0);
    expect(usable.length).toBeLessThan(200);
    expect(usable).toContain("1234567890");
    expect(usable).toContain("qwertyuiop");
  });
});

describe("isCommonPassword", () => {
  it.each(["password", "123456", "qwerty", "letmein", "dragon", "iloveyou"])(
    "knows %s",
    (password) => {
      expect(isCommonPassword(password)).toBe(true);
    },
  );

  it("knows a listed password whatever its letter case", () => {
    expect(isCommonPassword("PASSWORD")).toBe(true);
    expect(isCommonPassword("PassWord")).toBe(true);
    expect(isCommonPassword("QWERTY")).toBe(true);
  });

  it("knows every entry of the list", () => {
    expect(list.every((entry) => isCommonPassword(entry))).toBe(true);
  });

  it.each(["the green rickshaw waits by the river", "tk7-Mango!-9f", "", "কখগঘঙচছজঝঞ"])(
    "does not know %j",
    (password) => {
      expect(isCommonPassword(password)).toBe(false);
    },
  );

  it("matches the whole password only", () => {
    expect(isCommonPassword("password and more")).toBe(false);
    expect(isCommonPassword(" password")).toBe(false);
  });

  it("is quick enough to ask on every password change", () => {
    const started = performance.now();
    for (let count = 0; count < 100_000; count += 1) {
      isCommonPassword(`candidate-${String(count)}`);
    }

    expect(performance.now() - started).toBeLessThan(1000);
  });
});
