import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Time-based one-time codes for the Owners' second factor (docs/09-security.md §2.3): RFC 6238
// with the settings every authenticator app understands. HMAC-SHA-1 is what the RFC and the apps
// use; the weaknesses of SHA-1 as a plain hash do not apply to it as a keyed one.

const STEP_MS = 30_000;
const DIGITS = 6;
const MODULUS = 10 ** DIGITS;
/** 160 bits, the size RFC 4226 recommends. */
const SECRET_BYTES = 20;
/** One step either side of the current one is accepted: a slow typist, a slightly wrong phone clock. */
const TOLERANCE = [0n, -1n, 1n] as const;
const CODE_SHAPE = /^\d{6}$/;

/** A new authenticator secret, from the system's random source. */
export const newTotpSecret = (): Buffer => randomBytes(SECRET_BYTES);

/** The 30-second step this moment falls in, counted from 1970. */
export const stepAt = (now: Date): bigint => BigInt(Math.floor(now.getTime() / STEP_MS));

/** The six digits an authenticator app shows for this secret in this step (RFC 4226 §5.3). */
export const codeAt = (secret: Buffer, step: bigint): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(step);
  const mac = createHmac("sha1", secret).update(counter).digest();
  const offset = mac.readUInt8(mac.length - 1) % 16;
  // Four bytes from where the last half-byte points, without the sign bit.
  const value = mac.readUInt32BE(offset) % 2 ** 31;
  return String(value % MODULUS).padStart(DIGITS, "0");
};

/**
 * The step whose code this is, among the current step and one either side; `undefined` when the
 * code belongs to none of them. The caller stores the step, so that a code is accepted only once.
 */
export const matchingStep = (secret: Buffer, code: string, now: Date): bigint | undefined => {
  if (!CODE_SHAPE.test(code)) {
    return undefined;
  }
  const given = Buffer.from(code, "ascii");
  const current = stepAt(now);
  let matched: bigint | undefined;
  // Every candidate is compared, in constant time, so the answer's timing says nothing.
  for (const away of TOLERANCE) {
    const step = current + away;
    if (
      step >= 0n &&
      timingSafeEqual(given, Buffer.from(codeAt(secret, step), "ascii")) &&
      matched === undefined
    ) {
      matched = step;
    }
  }
  return matched;
};

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BITS_PER_CHARACTER = 5;

/** The bytes in base32 without padding (RFC 4648), which is how authenticator apps take a secret. */
export const toBase32 = (bytes: Buffer): string => {
  let bits = "";
  for (const byte of bytes) {
    bits += byte.toString(2).padStart(8, "0");
  }
  let text = "";
  for (let index = 0; index < bits.length; index += BITS_PER_CHARACTER) {
    const group = bits.slice(index, index + BITS_PER_CHARACTER).padEnd(BITS_PER_CHARACTER, "0");
    text += BASE32.charAt(Number.parseInt(group, 2));
  }
  return text;
};

/** The bytes a base32 text stands for. Throws when the text holds anything that is not base32. */
export const fromBase32 = (text: string): Buffer => {
  let bits = "";
  for (const character of text.toUpperCase()) {
    const value = BASE32.indexOf(character);
    if (value === -1) {
      throw new RangeError("The text is not base32.");
    }
    bits += value.toString(2).padStart(BITS_PER_CHARACTER, "0");
  }
  const bytes: number[] = [];
  for (let index = 0; index + 8 <= bits.length; index += 8) {
    bytes.push(Number.parseInt(bits.slice(index, index + 8), 2));
  }
  return Buffer.from(bytes);
};

type Enrolment = {
  readonly secret: Buffer;
  /** Shown in the app under the issuer: the Owner's login name. */
  readonly account: string;
  readonly issuer: string;
};

/** The address a QR code carries, so the app can be set up by scanning instead of typing. */
export const otpauthUri = ({ secret, account, issuer }: Enrolment): string => {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  // A space is written %20, never "+": some apps show a "+" as it stands.
  const query = [
    `secret=${toBase32(secret)}`,
    `issuer=${encodeURIComponent(issuer)}`,
    "algorithm=SHA1",
    `digits=${String(DIGITS)}`,
    `period=${String(STEP_MS / 1000)}`,
  ].join("&");
  return `otpauth://totp/${label}?${query}`;
};
