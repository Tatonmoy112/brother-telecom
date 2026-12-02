import { createHmac, hkdfSync, randomInt } from "node:crypto";

import { keyBytes } from "./secret-box.js";

// Backup codes (docs/09-security.md §2.3): ten single-use codes an Owner prints at enrolment, for
// the day the phone is lost. Only keyed hashes are stored. The key is derived from
// `TOTP_ENCRYPTION_KEY`, not from the session secret: that one is changed every year, and codes
// hashed under it would silently stop working.

export const BACKUP_CODE_COUNT = 10;
const CODE_LENGTH = 10;
/** Capital letters and digits a person can read off paper without doubt: no 0 or O, no 1, I or L. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_SHAPE = /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{10}$/;
/** Longer than any way of typing a code; anything beyond is not looked at. */
const MAX_TYPED_LENGTH = 40;
const KEY_LABEL = "backup-codes";
const KEY_BYTES = 32;

/** Random text of the given length in that alphabet, from the system's random source. */
export const newReadableText = (length: number): string =>
  Array.from({ length }, () => ALPHABET.charAt(randomInt(ALPHABET.length))).join("");

const newCode = (): string => newReadableText(CODE_LENGTH);

/** A new set of ten different codes, from the system's random source. */
export const newBackupCodes = (): string[] => {
  const codes = new Set<string>();
  while (codes.size < BACKUP_CODE_COUNT) {
    codes.add(newCode());
  }
  return [...codes];
};

/**
 * A code as a person typed it, in the form it was issued: capitals, without spaces or hyphens.
 * `undefined` when what was typed cannot be a backup code.
 */
export const normaliseBackupCode = (typed: string): string | undefined => {
  if (typed.length > MAX_TYPED_LENGTH) {
    return undefined;
  }
  const code = typed.replaceAll(/[\s-]/g, "").toUpperCase();
  return CODE_SHAPE.test(code) ? code : undefined;
};

/** What is stored for a code: HMAC-SHA-256 under a key derived from the authenticator key. */
export const hashBackupCode = (keyHex: string, code: string): Buffer => {
  const derived = hkdfSync("sha256", keyBytes(keyHex), Buffer.alloc(0), KEY_LABEL, KEY_BYTES);
  return createHmac("sha256", Buffer.from(derived)).update(code).digest();
};
