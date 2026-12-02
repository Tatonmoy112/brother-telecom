import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  BACKUP_CODE_COUNT,
  hashBackupCode,
  newBackupCodes,
  normaliseBackupCode,
} from "./backup-codes.js";

// Document 09 §2.3, "Backup codes": ten single-use codes, stored only as keyed hashes under a key
// derived from `TOTP_ENCRYPTION_KEY`, so the yearly change of the session secret does not cancel them.

const KEY = "cd".repeat(32);
const OTHER_KEY = "ef".repeat(32);

describe("newBackupCodes", () => {
  it("are ten codes of ten characters, all different", () => {
    const codes = newBackupCodes();

    expect(BACKUP_CODE_COUNT).toBe(10);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toHaveLength(10);
    }
  });

  it("use capital letters and digits without the ones that look alike (0 O 1 I L)", () => {
    const text = Array.from({ length: 300 }, () => newBackupCodes().join("")).join("");

    expect(text).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]+$/);
    // Every character of the alphabet turns up: nothing is left out by a counting mistake.
    expect(new Set(text).size).toBe(31);
  });

  it("never look like an authenticator code", () => {
    for (const code of Array.from({ length: 200 }, () => newBackupCodes()).flat()) {
      expect(code).not.toMatch(/^\d{6}$/);
    }
  });

  it("do not repeat from one set to the next", () => {
    const codes = Array.from({ length: 500 }, () => newBackupCodes()).flat();

    expect(new Set(codes).size).toBe(5000);
  });
});

describe("normaliseBackupCode", () => {
  it("reads a code as a person types it from paper", () => {
    expect(normaliseBackupCode("K7MQ2XPRT9")).toBe("K7MQ2XPRT9");
    expect(normaliseBackupCode("k7mq2xprt9")).toBe("K7MQ2XPRT9");
    expect(normaliseBackupCode("  k7mq2-xprt9 ")).toBe("K7MQ2XPRT9");
    expect(normaliseBackupCode("K7MQ 2XPR T9")).toBe("K7MQ2XPRT9");
  });

  it.each([
    ["nothing", ""],
    ["nine characters", "K7MQ2XPRT"],
    ["eleven characters", "K7MQ2XPRT99"],
    ["a character outside the alphabet", "K7MQ2XPRT0"],
    ["a letter that is never used", "K7MQ2XPRTI"],
    ["an authenticator code", "123456"],
    ["script text", "<script>xx"],
    ["a very long text", "K".repeat(100_000)],
  ])("refuses %s", (_name, typed) => {
    expect(normaliseBackupCode(typed)).toBeUndefined();
  });
});

describe("hashBackupCode", () => {
  it("is 32 bytes that do not contain the code", () => {
    const hash = hashBackupCode(KEY, "K7MQ2XPRT9");

    expect(hash).toHaveLength(32);
    expect(hash.toString("latin1")).not.toContain("K7MQ2XPRT9");
  });

  it("is the same for the same code and key, and different for another code", () => {
    expect(hashBackupCode(KEY, "K7MQ2XPRT9").equals(hashBackupCode(KEY, "K7MQ2XPRT9"))).toBe(true);
    expect(hashBackupCode(KEY, "K7MQ2XPRT9").equals(hashBackupCode(KEY, "K7MQ2XPRT8"))).toBe(false);
  });

  it("depends on the authenticator key", () => {
    expect(hashBackupCode(KEY, "K7MQ2XPRT9").equals(hashBackupCode(OTHER_KEY, "K7MQ2XPRT9"))).toBe(
      false,
    );
  });

  it("is not the plain keyed hash under the key itself: the key is derived first", () => {
    const direct = createHmac("sha256", Buffer.from(KEY, "hex")).update("K7MQ2XPRT9").digest();

    expect(hashBackupCode(KEY, "K7MQ2XPRT9").equals(direct)).toBe(false);
  });

  it("refuses a key that is not 32 bytes in hex", () => {
    expect(() => hashBackupCode("cd".repeat(31), "K7MQ2XPRT9")).toThrow(RangeError);
    expect(() => hashBackupCode("xy".repeat(32), "K7MQ2XPRT9")).toThrow(RangeError);
  });
});
