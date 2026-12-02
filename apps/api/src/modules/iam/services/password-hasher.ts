import { randomBytes } from "node:crypto";

import { PASSWORD_MAX_LENGTH, passwordLength } from "@bt/domain";
import { hash, verify } from "@node-rs/argon2";

import { createLimiter } from "../../../platform/limiter/limiter.js";

// Password hashing (docs/09-security.md §2.2). The parameters are constants in code: they are
// raised only by a code change, and `needsRehash` then tells sign-in to hash the password again.

/** argon2id, as a number: the library declares its algorithms in a form this build cannot import. */
const ARGON2ID = 2;
const PARAMETERS = {
  algorithm: ARGON2ID,
  /** 19 MiB, in KiB. */
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

/** How every hash made with the parameters above begins. */
const CURRENT_PREFIX = `$argon2id$v=19$m=${String(PARAMETERS.memoryCost)},t=${String(PARAMETERS.timeCost)},p=${String(PARAMETERS.parallelism)}$`;

export type PasswordHasher = {
  /** The text to store for a new password. Throws for a password over 128 characters. */
  readonly hash: (password: string) => Promise<string>;
  /** True when the password is the one that was hashed. False, never an error, for anything else. */
  readonly verify: (stored: string, password: string) => Promise<boolean>;
  /**
   * Does the work of a verification and answers false. Used when there is no user to verify
   * against, so that the time a sign-in takes does not reveal whether the login name exists.
   */
  readonly verifyDummy: (password: string) => Promise<false>;
  /** True when the stored hash was not made with the current parameters. */
  readonly needsRehash: (stored: string) => boolean;
};

type HasherSettings = {
  /** How many passwords may be hashed or verified at once. Each takes 19 MiB. */
  readonly maxRunning?: number;
  /** How many more may wait; beyond that a caller is refused with `RATE_LIMITED`. */
  readonly maxWaiting?: number;
};

const MAX_RUNNING = 4;
const MAX_WAITING = 20;
/** A waiting sign-in gives up after this long; with four at a time it is never reached in practice. */
const MAX_WAIT_MS = 15_000;

const isTooLong = (password: string): boolean => passwordLength(password) > PASSWORD_MAX_LENGTH;

export const createPasswordHasher = (settings: HasherSettings = {}): PasswordHasher => {
  // SEC-06: memory stays near 80 MiB however many sign-ins arrive at once.
  const limiter = createLimiter({
    limit: settings.maxRunning ?? MAX_RUNNING,
    maxWaiting: settings.maxWaiting ?? MAX_WAITING,
    waitMs: MAX_WAIT_MS,
    refusal: "RATE_LIMITED",
  });
  // Made once, from random bytes nobody knows: a hash no password can match.
  let dummy: Promise<string> | undefined;

  const verifyStored = async (stored: string, password: string): Promise<boolean> => {
    // Refused before any hashing: a very long password must not buy 19 MiB of work.
    if (isTooLong(password)) {
      return false;
    }
    return limiter.run(async () => {
      try {
        return await verify(stored, password);
      } catch {
        // The stored text is not a hash this library can read: nothing matches it.
        return false;
      }
    });
  };

  return {
    hash: async (password) => {
      if (isTooLong(password)) {
        throw new RangeError("A password over 128 characters is not hashed.");
      }
      return limiter.run(() => hash(password, PARAMETERS));
    },
    verify: verifyStored,
    verifyDummy: async (password) => {
      dummy ??= hash(randomBytes(32).toString("hex"), PARAMETERS);
      await verifyStored(await dummy, password);
      return false;
    },
    needsRehash: (stored) => !stored.startsWith(CURRENT_PREFIX),
  };
};
