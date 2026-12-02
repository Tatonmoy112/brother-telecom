import { describe, expect, it } from "vitest";

import { toAuditJson } from "./audit-values.js";

// What may be stored as the "before" and "after" of an audit entry (docs/09-security.md §7).

describe("toAuditJson", () => {
  it("keeps plain values as they are", () => {
    const value = { name: "Walton", isActive: true, count: 3, notes: null, tags: ["a", "b"] };

    expect(toAuditJson(value)).toEqual(value);
  });

  it("writes money as a number, as the API does", () => {
    expect(toAuditJson({ totalMinor: 11_000_000n, lines: [{ priceMinor: 5n }] })).toEqual({
      totalMinor: 11_000_000,
      lines: [{ priceMinor: 5 }],
    });
  });

  it("refuses money too large to be a number exactly, instead of rounding it", () => {
    expect(() => toAuditJson({ totalMinor: 9_007_199_254_740_993n })).toThrow(/totalMinor/);
    expect(toAuditJson({ totalMinor: 9_007_199_254_740_991n })).toEqual({
      totalMinor: 9_007_199_254_740_991,
    });
  });

  it("writes an instant as ISO text", () => {
    const at = new Date(Date.UTC(2026, 10, 30, 18, 0, 0));

    expect(toAuditJson({ at })).toEqual({ at: "2026-11-30T18:00:00.000Z" });
  });

  it("leaves out what is undefined, and keeps null", () => {
    expect(toAuditJson({ a: undefined, b: null, c: [1, undefined] })).toEqual({
      b: null,
      c: [1, null],
    });
  });

  it("passes undefined and null through at the top", () => {
    expect(toAuditJson(undefined)).toBeUndefined();
    expect(toAuditJson(null)).toBeNull();
  });

  it.each([
    "password",
    "Password",
    "passwordHash",
    "password_hash",
    "newPassword",
    "totp_secret",
    "totpSecret",
    "secret",
    "sessionToken",
    "token_hash",
    "backupCodes",
    "backup_code",
    "recoveryCode",
    "otp",
    "pepper",
  ])("refuses the key %s", (key) => {
    expect(() => toAuditJson({ [key]: "x" })).toThrow(/never be audited/);
  });

  it("refuses such a key at any depth, and names where it was", () => {
    const value = { user: { profile: [{ name: "x" }, { passwordHash: "argon2id$…" }] } };

    expect(() => toAuditJson(value)).toThrow("user.profile[1].passwordHash");
  });

  it("does not repeat the refused value in its error", () => {
    const failure = (() => {
      try {
        toAuditJson({ password: "correct horse battery staple" });
        return "";
      } catch (error) {
        return String(error);
      }
    })();

    expect(failure).not.toContain("correct horse");
  });

  it.each([
    "code",
    "invoiceNo",
    "reference",
    "imei1",
    "phone",
    "costMinor",
    "hashtag_free",
    "status",
  ])("accepts the ordinary key %s", (key) => {
    expect(toAuditJson({ [key]: "x" })).toEqual({ [key]: "x" });
  });

  it.each([
    ["a function", { run: () => 1 }],
    ["a symbol", { tag: Symbol("x") }],
    ["a Map", { items: new Map([["a", 1]]) }],
    ["a Set", { items: new Set([1]) }],
    ["a number that is not finite", { ratio: Number.NaN }],
    ["an invalid date", { at: new Date(Number.NaN) }],
    ["a class instance", { error: new Error("x") }],
  ])("refuses %s, which has no faithful JSON form", (_name, value) => {
    expect(() => toAuditJson(value)).toThrow();
  });

  it("refuses a value that contains itself", () => {
    const loop: Record<string, unknown> = { name: "x" };
    loop["self"] = loop;

    expect(() => toAuditJson(loop)).toThrow(/too deep/);
  });

  it("does not change the value it was given", () => {
    const value = { totalMinor: 5n, nested: { at: new Date(0) } };

    toAuditJson(value);

    expect(value.totalMinor).toBe(5n);
    expect(value.nested.at).toBeInstanceOf(Date);
  });
});
