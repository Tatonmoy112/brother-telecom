import { describe, expect, it } from "vitest";

import { AppError } from "../../../platform/errors/app-error.js";

import { createPasswordHasher } from "./password-hasher.js";

// Document 09 §2.2. These tests use the real argon2id with the real parameters, because the
// parameters are what is being tested; each hash costs a fraction of a second, so none is made in
// a loop.

const hasher = createPasswordHasher();
const PASSWORD = "the green rickshaw waits";
const stored = await hasher.hash(PASSWORD);

const timed = async (work: () => Promise<unknown>): Promise<number> => {
  const started = performance.now();
  await work();
  return performance.now() - started;
};

describe("the password hasher", () => {
  it("stores argon2id with 19 MiB of memory, 2 iterations and 1 lane", () => {
    expect(stored).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it("verifies the right password and no other", async () => {
    expect(await hasher.verify(stored, PASSWORD)).toBe(true);
    expect(await hasher.verify(stored, "the green rickshaw wait")).toBe(false);
    expect(await hasher.verify(stored, "The green rickshaw waits")).toBe(false);
    expect(await hasher.verify(stored, `${PASSWORD} `)).toBe(false);
    expect(await hasher.verify(stored, "")).toBe(false);
  });

  it("salts: the same password hashes differently every time", async () => {
    const again = await hasher.hash(PASSWORD);

    expect(again).not.toBe(stored);
    expect(await hasher.verify(again, PASSWORD)).toBe(true);
  });

  it("does not contain the password", () => {
    expect(stored).not.toContain(PASSWORD);
    expect(Buffer.from(stored).toString("base64")).not.toContain(
      Buffer.from(PASSWORD).toString("base64").slice(0, 12),
    );
  });

  it.each([
    ["an empty value", ""],
    ["text that is not a hash", "argon2id$test"],
    ["a hash cut short", stored.slice(0, 40)],
    ["a hash of another scheme", "$2b$10$abcdefghijklmnopqrstuuJ8Q1Z1Z1Z1Z1Z1Z1Z1Z1Z1Z1Z1Z1Z1"],
    [
      "a hash with its last character changed",
      `${stored.slice(0, -1)}${stored.endsWith("A") ? "B" : "A"}`,
    ],
  ])("answers false, and never throws, for a stored value that is %s", async (_name, value) => {
    await expect(hasher.verify(value, PASSWORD)).resolves.toBe(false);
  });

  it("handles passwords with unusual characters", async () => {
    for (const password of [
      "পাসওয়ার্ড বারো অক্ষর",
      "😀".repeat(128),
      "with\u0000null inside",
      "  spaces  kept  ",
    ]) {
      const hash = await hasher.hash(password);
      expect(await hasher.verify(hash, password)).toBe(true);
      expect(await hasher.verify(hash, `${password.trim()}x`)).toBe(false);
    }
  });

  it("refuses a password over 128 characters without hashing it", async () => {
    const tooLong = "a".repeat(129);

    const took = await timed(async () => {
      expect(await hasher.verify(stored, tooLong)).toBe(false);
    });
    await expect(hasher.hash(tooLong)).rejects.toThrow(RangeError);

    // A real verification takes tens of milliseconds; this must not do one.
    expect(took).toBeLessThan(5);
  });

  it("spends the same effort when there is no user, so timing does not reveal a login", async () => {
    await hasher.verifyDummy("warm-up");
    const real = await timed(() => hasher.verify(stored, "wrong password"));
    const dummy = await timed(() => hasher.verifyDummy("wrong password"));

    expect(await hasher.verifyDummy(PASSWORD)).toBe(false);
    expect(dummy).toBeGreaterThan(real * 0.4);
    expect(dummy).toBeLessThan(real * 2.5 + 20);
  });

  it("says a hash made with weaker parameters must be made again", () => {
    expect(hasher.needsRehash(stored)).toBe(false);
    expect(hasher.needsRehash(stored.replace("m=19456", "m=4096"))).toBe(true);
    expect(hasher.needsRehash(stored.replace("t=2", "t=1"))).toBe(true);
    expect(hasher.needsRehash(stored.replace("$argon2id$", "$argon2i$"))).toBe(true);
    expect(hasher.needsRehash("not a hash")).toBe(true);
  });
});

describe("the hashing load limit (SEC-06)", () => {
  it("lets four run and twenty wait, and refuses the rest at once with 429", async () => {
    const limited = createPasswordHasher();
    const observe = async (): Promise<string> =>
      (await limited.verify(stored, "wrong")) ? "verified" : "refused by password";

    const outcomes = await Promise.all(
      Array.from({ length: 30 }, () =>
        observe().catch((error: unknown) => (error instanceof AppError ? error.code : "other")),
      ),
    );

    expect(outcomes.filter((outcome) => outcome === "refused by password")).toHaveLength(24);
    expect(outcomes.filter((outcome) => outcome === "RATE_LIMITED")).toHaveLength(6);
    // And afterwards the limiter is free again.
    expect(await limited.verify(stored, PASSWORD)).toBe(true);
  });

  it("counts hashing a new password in the same limit", async () => {
    const limited = createPasswordHasher({ maxRunning: 1, maxWaiting: 0 });

    const outcomes = await Promise.allSettled([
      limited.hash("first password"),
      limited.hash("second password"),
    ]);

    expect(outcomes.map((outcome) => outcome.status)).toEqual(["fulfilled", "rejected"]);
  });

  it("does not count a password that is refused for its length", async () => {
    const limited = createPasswordHasher({ maxRunning: 1, maxWaiting: 0 });

    const outcomes = await Promise.all([
      limited.verify(stored, PASSWORD),
      limited.verify(stored, "a".repeat(129)),
      limited.verify(stored, "b".repeat(500)),
    ]);

    expect(outcomes).toEqual([true, false, false]);
  });
});
