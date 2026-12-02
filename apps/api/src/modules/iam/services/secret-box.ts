import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// How an authenticator secret is kept in the database (docs/09-security.md §2.3, "Secret at
// rest"): AES-256-GCM under `TOTP_ENCRYPTION_KEY`, which lives only in the API's environment. A
// copy of the database alone does not yield a working secret.

const ALGORITHM = "aes-256-gcm";
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
/** 32 bytes written in hex (docs/11-deployment-operations.md §3). */
const USABLE_KEY = /^[0-9a-f]{64}$/i;

/** The key as bytes. The message never repeats the value it was given. */
export const keyBytes = (keyHex: string): Buffer => {
  if (!USABLE_KEY.test(keyHex)) {
    throw new RangeError("The authenticator encryption key must be 32 bytes written in hex.");
  }
  return Buffer.from(keyHex, "hex");
};

/** The key a deployment was given; only the API has one (docs/11-deployment-operations.md §3). */
export const requireKey = (keyHex: string | undefined): string => {
  if (keyHex === undefined) {
    throw new Error(
      "TOTP_ENCRYPTION_KEY is not configured: the second factor runs only in api mode.",
    );
  }
  return keyHex;
};

/**
 * The secret as it is stored: nonce, ciphertext and tag, in that order. The user's ID is bound in,
 * so a stored value copied onto another user's row does not open.
 */
export const sealSecret = (keyHex: string, userId: string, secret: Buffer): Buffer => {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, keyBytes(keyHex), nonce);
  cipher.setAAD(Buffer.from(userId, "utf8"));
  const text = Buffer.concat([cipher.update(secret), cipher.final()]);
  return Buffer.concat([nonce, text, cipher.getAuthTag()]);
};

/**
 * The secret a stored value holds. Throws when the value was changed, belongs to another user, or
 * was sealed under another key.
 */
export const openSecret = (keyHex: string, userId: string, sealed: Buffer): Buffer => {
  if (sealed.length <= NONCE_BYTES + TAG_BYTES) {
    throw new RangeError("The stored authenticator secret is too short to be one.");
  }
  const nonce = sealed.subarray(0, NONCE_BYTES);
  const text = sealed.subarray(NONCE_BYTES, sealed.length - TAG_BYTES);
  const decipher = createDecipheriv(ALGORITHM, keyBytes(keyHex), nonce, {
    authTagLength: TAG_BYTES,
  });
  decipher.setAAD(Buffer.from(userId, "utf8"));
  decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
  return Buffer.concat([decipher.update(text), decipher.final()]);
};
