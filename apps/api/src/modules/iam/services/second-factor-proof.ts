import type { Tx } from "../../../platform/db/database.js";
import { claimBackupCode, claimStep } from "../repositories/second-factor.repository.js";

import { hashBackupCode, normaliseBackupCode } from "./backup-codes.js";
import { openSecret } from "./secret-box.js";
import { matchingStep } from "./totp.js";

// What an Owner gives to prove they hold the second factor: the six digits of the authenticator
// app, or a backup code (docs/09-security.md §2.3). Used by the second step of sign-in and by the
// replacement of an authenticator, so both judge a code the same way.

/** What was given, checked as far as it can be without writing anything. */
export type Proof =
  | { readonly kind: "authenticator"; readonly step: bigint }
  | { readonly kind: "backup_code"; readonly codeHash: Buffer };

/** Why what was given proves nothing. */
type ProofFailure = "wrong_code" | "secret_unreadable";

const AUTHENTICATOR_CODE = /^\d{6}$/;

type Given = {
  readonly keyHex: string;
  readonly userId: string;
  /** The confirmed secret, as stored. */
  readonly secretEncrypted: Buffer;
  readonly typed: string;
  readonly now: Date;
};

/** Six digits are an authenticator code; anything else can only be a backup code. */
export const readProof = (given: Given): Proof | ProofFailure => {
  const code = given.typed.trim();
  if (!AUTHENTICATOR_CODE.test(code)) {
    const backupCode = normaliseBackupCode(code);
    return backupCode === undefined
      ? "wrong_code"
      : { kind: "backup_code", codeHash: hashBackupCode(given.keyHex, backupCode) };
  }
  let secret: Buffer;
  try {
    secret = openSecret(given.keyHex, given.userId, given.secretEncrypted);
  } catch {
    // Stored under another key, or changed in the database: no code can be right.
    return "secret_unreadable";
  }
  const step = matchingStep(secret, code, given.now);
  return step === undefined ? "wrong_code" : { kind: "authenticator", step };
};

/**
 * Uses the proof up, inside the caller's transaction: a code is accepted once (SRS FR-AUTH-016).
 * `already_used` is an authenticator code whose step was used before: the code was right, and
 * the Owner only has to wait for the next one.
 */
export const claimProof = async (
  tx: Tx,
  input: { readonly userId: string; readonly proof: Proof; readonly now: Date },
): Promise<"claimed" | "wrong_code" | "already_used"> => {
  const { userId, proof, now } = input;
  if (proof.kind === "backup_code") {
    const isClaimed = await claimBackupCode(tx, { userId, codeHash: proof.codeHash, now });
    return isClaimed ? "claimed" : "wrong_code";
  }
  return (await claimStep(tx, userId, proof.step)) ? "claimed" : "already_used";
};
