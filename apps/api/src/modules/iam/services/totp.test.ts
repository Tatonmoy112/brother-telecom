import { describe, expect, it } from "vitest";

import { fixedClock } from "../../../platform/clock/fixed-clock.js";

import {
  codeAt,
  fromBase32,
  matchingStep,
  newTotpSecret,
  otpauthUri,
  stepAt,
  toBase32,
} from "./totp.js";

// Document 09 §2.3: a 6-digit time-based code (RFC 6238), 30-second step, one step of tolerance
// either side. The published test values of the RFC prove the arithmetic.

/** The secret of RFC 6238 appendix B, for SHA-1. */
const RFC_SECRET = Buffer.from("12345678901234567890", "ascii");
const at = (iso: string): Date => fixedClock(iso).now();
const atSeconds = (seconds: number): Date => at(new Date(seconds * 1000).toISOString());

describe("codeAt (RFC 6238 appendix B, SHA-1, last six digits)", () => {
  it.each([
    [59, "287082"],
    [1_111_111_109, "081804"],
    [1_111_111_111, "050471"],
    [1_234_567_890, "005924"],
    [2_000_000_000, "279037"],
    [20_000_000_000, "353130"],
  ])("at %i seconds the code is %s", (seconds, code) => {
    expect(codeAt(RFC_SECRET, stepAt(atSeconds(seconds)))).toBe(code);
  });

  it("is always six digits, with leading zeros kept", () => {
    for (let step = 0n; step < 3000n; step += 1n) {
      expect(codeAt(RFC_SECRET, step)).toMatch(/^\d{6}$/);
    }
  });

  it("differs from one secret to another", () => {
    const step = stepAt(at("2026-12-02T10:00:00+06:00"));

    expect(codeAt(newTotpSecret(), step)).not.toBe(codeAt(newTotpSecret(), step + 7n));
  });
});

describe("stepAt", () => {
  it("counts 30-second steps since 1970", () => {
    expect(stepAt(atSeconds(0))).toBe(0n);
    expect(stepAt(atSeconds(29))).toBe(0n);
    expect(stepAt(atSeconds(30))).toBe(1n);
    expect(stepAt(atSeconds(59))).toBe(1n);
    expect(stepAt(atSeconds(20_000_000_000))).toBe(666_666_666n);
  });
});

describe("matchingStep", () => {
  const now = at("2026-12-02T10:00:10+06:00");
  const step = stepAt(now);

  it("accepts the current code and names its step", () => {
    expect(matchingStep(RFC_SECRET, codeAt(RFC_SECRET, step), now)).toBe(step);
  });

  it("accepts the code of the step before and of the step after", () => {
    expect(matchingStep(RFC_SECRET, codeAt(RFC_SECRET, step - 1n), now)).toBe(step - 1n);
    expect(matchingStep(RFC_SECRET, codeAt(RFC_SECRET, step + 1n), now)).toBe(step + 1n);
  });

  it("refuses a code two steps away, either side", () => {
    const early = codeAt(RFC_SECRET, step - 2n);
    const late = codeAt(RFC_SECRET, step + 2n);
    const near = new Set([step - 1n, step, step + 1n].map((each) => codeAt(RFC_SECRET, each)));

    // A code can repeat by chance one time in a million; the test then proves nothing, not a fault.
    if (!near.has(early)) {
      expect(matchingStep(RFC_SECRET, early, now)).toBeUndefined();
    }
    if (!near.has(late)) {
      expect(matchingStep(RFC_SECRET, late, now)).toBeUndefined();
    }
  });

  it("refuses the code of another secret", () => {
    const other = Buffer.from("09876543210987654321", "ascii");
    const code = codeAt(other, step);
    const own = [step - 1n, step, step + 1n].map((each) => codeAt(RFC_SECRET, each));

    expect(own.includes(code) ? undefined : matchingStep(RFC_SECRET, code, now)).toBeUndefined();
  });

  it.each([
    ["five digits", "12345"],
    ["seven digits", "1234567"],
    ["letters", "abcdef"],
    ["nothing", ""],
    ["digits with a space", "123 456"],
    ["a signed number", "-12345"],
    ["a decimal", "123.45"],
    ["Bengali digits", "১২৩৪৫৬"],
    ["a very long text", "1".repeat(100_000)],
  ])("refuses %s", (_name, code) => {
    expect(matchingStep(RFC_SECRET, code, now)).toBeUndefined();
  });

  it("at the very first moment of time does not look before it", () => {
    expect(matchingStep(RFC_SECRET, codeAt(RFC_SECRET, 0n), atSeconds(0))).toBe(0n);
  });
});

describe("newTotpSecret", () => {
  it("is 160 random bits", () => {
    expect(newTotpSecret()).toHaveLength(20);
    expect(newTotpSecret().equals(newTotpSecret())).toBe(false);
  });
});

describe("base32", () => {
  it("writes the secret as authenticator apps read it", () => {
    expect(toBase32(RFC_SECRET)).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(toBase32(Buffer.from("foobar", "ascii"))).toBe("MZXW6YTBOI");
    expect(toBase32(Buffer.alloc(0))).toBe("");
  });

  it("reads back every byte value, at every length", () => {
    for (let length = 0; length <= 40; length += 1) {
      const bytes = Buffer.from(Array.from({ length }, (_, index) => (index * 37 + length) % 256));

      expect(fromBase32(toBase32(bytes)).equals(bytes)).toBe(true);
    }
    const all = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
    expect(fromBase32(toBase32(all)).equals(all)).toBe(true);
  });

  it("reads lower case, and refuses what is not base32", () => {
    expect(fromBase32("mzxw6ytboi").toString("ascii")).toBe("foobar");
    expect(() => fromBase32("MZXW6YTB01")).toThrow(RangeError);
    expect(() => fromBase32("MZXW 6YTB")).toThrow(RangeError);
  });
});

describe("otpauthUri", () => {
  it("is the address an authenticator app scans", () => {
    const uri = new URL(
      otpauthUri({ secret: RFC_SECRET, account: "karim.owner", issuer: "Brother Telecom" }),
    );

    expect(uri.protocol).toBe("otpauth:");
    expect(uri.host).toBe("totp");
    expect(decodeURIComponent(uri.pathname)).toBe("/Brother Telecom:karim.owner");
    expect(Object.fromEntries(uri.searchParams)).toEqual({
      secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
      issuer: "Brother Telecom",
      algorithm: "SHA1",
      digits: "6",
      period: "30",
    });
  });

  it("writes a space as %20, never as a plus sign that an app might show as it stands", () => {
    const uri = otpauthUri({
      secret: RFC_SECRET,
      account: "karim.owner",
      issuer: "Brother Telecom",
    });

    expect(uri).not.toContain("+");
    expect(uri).toContain("issuer=Brother%20Telecom");
  });

  it("keeps a login name with unusual characters in one piece", () => {
    const uri = otpauthUri({ secret: RFC_SECRET, account: "a&b=c?d e", issuer: "Brother Telecom" });

    expect(new URL(uri).searchParams.get("secret")).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(decodeURIComponent(new URL(uri).pathname)).toBe("/Brother Telecom:a&b=c?d e");
  });
});
