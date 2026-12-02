import { describe, expect, it } from "vitest";

import { openSecret, sealSecret } from "./secret-box.js";

// Document 09 §2.3, "Secret at rest": AES-256-GCM under `TOTP_ENCRYPTION_KEY`. A copy of the
// database alone must not yield a working authenticator secret.

const KEY = "cd".repeat(32);
const OTHER_KEY = "ef".repeat(32);
const USER = "0190a1b2-0000-7000-8000-000000000001";
const OTHER_USER = "0190a1b2-0000-7000-8000-000000000002";
const SECRET = Buffer.from("12345678901234567890", "ascii");

describe("sealSecret and openSecret", () => {
  it("give the secret back to the one who holds the key", () => {
    expect(openSecret(KEY, USER, sealSecret(KEY, USER, SECRET)).equals(SECRET)).toBe(true);
  });

  it("store nonce, text and tag: 12 + 20 + 16 bytes, with the secret nowhere in them", () => {
    const sealed = sealSecret(KEY, USER, SECRET);

    expect(sealed).toHaveLength(48);
    expect(sealed.includes(SECRET)).toBe(false);
    expect(sealed.toString("latin1")).not.toContain("1234567890");
  });

  it("never seal the same secret the same way twice", () => {
    const sealed = new Set(
      Array.from({ length: 500 }, () => sealSecret(KEY, USER, SECRET).toString("hex")),
    );

    expect(sealed.size).toBe(500);
  });

  it("refuse another key", () => {
    expect(() => openSecret(OTHER_KEY, USER, sealSecret(KEY, USER, SECRET))).toThrow();
  });

  it("refuse a row moved to another user", () => {
    expect(() => openSecret(KEY, OTHER_USER, sealSecret(KEY, USER, SECRET))).toThrow();
  });

  it("refuse a value in which any one byte was changed", () => {
    const sealed = sealSecret(KEY, USER, SECRET);

    for (let index = 0; index < sealed.length; index += 1) {
      const changed = Buffer.from(sealed);
      changed[index] = (changed[index] ?? 0) ^ 0x01;

      expect(() => openSecret(KEY, USER, changed), `byte ${String(index)}`).toThrow();
    }
  });

  it.each([0, 1, 12, 27, 28])("refuse a value of only %i bytes", (length) => {
    expect(() => openSecret(KEY, USER, Buffer.alloc(length))).toThrow();
  });

  it.each([
    ["too short", "cd".repeat(31)],
    ["too long", "cd".repeat(33)],
    ["not hex", "xy".repeat(32)],
    ["empty", ""],
  ])("refuse a key that is %s, without saying what it was", (_name, key) => {
    expect(() => sealSecret(key, USER, SECRET)).toThrow(RangeError);
    try {
      sealSecret(key, USER, SECRET);
    } catch (error) {
      expect(key === "" || !String(error).includes(key)).toBe(true);
    }
  });
});
