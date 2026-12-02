import { describe, expect, it } from "vitest";

import { fixedClock } from "../../../platform/clock/fixed-clock.js";

import {
  hashToken,
  isSessionLive,
  newSessionToken,
  SESSION_LIFETIMES,
  sessionExpiresAt,
} from "./session-token.js";

// Document 09 §2.4. The token is the only thing the browser holds; the database holds only its
// keyed hash, so a copy of the database yields no usable session.

const PEPPER = "ab".repeat(32);
const OTHER_PEPPER = "cd".repeat(32);
const at = (iso: string): Date => fixedClock(iso).now();

describe("newSessionToken", () => {
  it("is 256 random bits written in 43 URL-safe characters", () => {
    const token = newSessionToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
  });

  it("never repeats", () => {
    const tokens = new Set(Array.from({ length: 10_000 }, () => newSessionToken()));

    expect(tokens.size).toBe(10_000);
  });

  it("uses every bit: no position is always the same", () => {
    const tokens = Array.from({ length: 200 }, () => Buffer.from(newSessionToken(), "base64url"));

    for (let position = 0; position < 32; position += 1) {
      expect(new Set(tokens.map((token) => token[position])).size).toBeGreaterThan(20);
    }
  });
});

describe("hashToken", () => {
  it("is 32 bytes, the same every time for the same token and pepper", () => {
    const token = newSessionToken();

    expect(hashToken(PEPPER, token)).toHaveLength(32);
    expect(hashToken(PEPPER, token).equals(hashToken(PEPPER, token))).toBe(true);
  });

  it("differs for another token and under another pepper", () => {
    const token = newSessionToken();

    expect(hashToken(PEPPER, token).equals(hashToken(PEPPER, newSessionToken()))).toBe(false);
    expect(hashToken(PEPPER, token).equals(hashToken(OTHER_PEPPER, token))).toBe(false);
  });

  it("is a keyed hash: it is not the plain SHA-256 of the token", async () => {
    const { createHash } = await import("node:crypto");
    const token = newSessionToken();

    expect(hashToken(PEPPER, token).equals(createHash("sha256").update(token).digest())).toBe(
      false,
    );
  });

  it("does not contain the token", () => {
    const token = newSessionToken();
    const hash = hashToken(PEPPER, token);

    expect(hash.toString("utf8")).not.toContain(token);
    expect(hash.toString("base64url")).not.toBe(token);
  });

  it.each(["", "x", "not a token at all", "a".repeat(5000), "ünïcödé-🙂"])(
    "hashes the odd value %j without failing, to something that matches no real token",
    (value) => {
      expect(hashToken(PEPPER, value)).toHaveLength(32);
    },
  );

  it.each(["", "abc", "zz".repeat(32), "ab".repeat(31)])(
    "refuses to work with the unusable pepper %j",
    (pepper) => {
      expect(() => hashToken(pepper, "token")).toThrow(RangeError);
    },
  );
});

describe("session lifetimes", () => {
  it("are the constants of document 09 §2.4", () => {
    expect(SESSION_LIFETIMES).toEqual({
      owner: { idleMs: 30 * 60_000, absoluteMs: 12 * 3_600_000 },
      staff: { idleMs: 2 * 3_600_000, absoluteMs: 7 * 24 * 3_600_000 },
    });
  });

  it("gives an Owner twelve hours in all and staff seven days", () => {
    const created = at("2026-12-02T04:00:00.000Z");

    expect(sessionExpiresAt("owner", created).toISOString()).toBe("2026-12-02T16:00:00.000Z");
    expect(sessionExpiresAt("staff", created).toISOString()).toBe("2026-12-09T04:00:00.000Z");
  });

  const session = (lastSeen: string, expires: string) => ({
    lastSeenAt: at(lastSeen),
    expiresAt: at(expires),
  });

  it("keeps an Owner signed in until thirty minutes have passed without activity", () => {
    const owner = session("2026-12-02T04:00:00.000Z", "2026-12-02T16:00:00.000Z");

    expect(isSessionLive(owner, "owner", at("2026-12-02T04:29:59.999Z"))).toBe(true);
    expect(isSessionLive(owner, "owner", at("2026-12-02T04:30:00.000Z"))).toBe(false);
  });

  it("keeps staff signed in until two hours have passed without activity", () => {
    const staff = session("2026-12-02T04:00:00.000Z", "2026-12-09T04:00:00.000Z");

    expect(isSessionLive(staff, "staff", at("2026-12-02T05:59:59.999Z"))).toBe(true);
    expect(isSessionLive(staff, "staff", at("2026-12-02T06:00:00.000Z"))).toBe(false);
  });

  it("ends a session at its absolute expiry however active it is", () => {
    const owner = session("2026-12-02T15:59:00.000Z", "2026-12-02T16:00:00.000Z");

    expect(isSessionLive(owner, "owner", at("2026-12-02T15:59:59.999Z"))).toBe(true);
    expect(isSessionLive(owner, "owner", at("2026-12-02T16:00:00.000Z"))).toBe(false);
    expect(isSessionLive(owner, "owner", at("2026-12-03T16:00:00.000Z"))).toBe(false);
  });

  it("judges by the role as it is now: a staff member made Owner gets the shorter idle time", () => {
    const formerStaff = session("2026-12-02T04:00:00.000Z", "2026-12-09T04:00:00.000Z");

    expect(isSessionLive(formerStaff, "staff", at("2026-12-02T05:00:00.000Z"))).toBe(true);
    expect(isSessionLive(formerStaff, "owner", at("2026-12-02T05:00:00.000Z"))).toBe(false);
  });

  it("treats a last activity stamped in the future as no idle time, never as a longer life", () => {
    const skewed = session("2026-12-02T05:00:00.000Z", "2026-12-02T16:00:00.000Z");

    expect(isSessionLive(skewed, "owner", at("2026-12-02T04:00:00.000Z"))).toBe(true);
    expect(isSessionLive(skewed, "owner", at("2026-12-02T16:00:00.000Z"))).toBe(false);
  });
});
