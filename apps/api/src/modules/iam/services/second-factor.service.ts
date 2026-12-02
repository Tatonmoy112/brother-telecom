import type { TotpConfirmResponse, TotpEnrolRequest, TotpEnrolResponse } from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import type { Config } from "../../../platform/config/config.js";
import { CONFIG } from "../../../platform/config/config.module.js";
import type { Database } from "../../../platform/db/database.js";
import { DATABASE } from "../../../platform/db/db.module.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { AuditService } from "../../audit/services/audit.service.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { TOTP_ISSUER } from "../iam.constants.js";
import {
  confirmTotp,
  findTotp,
  lockConfirmedTotp,
  promotePendingSecret,
  replaceBackupCodes,
  savePendingSecret,
  saveUnconfirmedSecret,
} from "../repositories/second-factor.repository.js";
import type { StoredTotp } from "../repositories/second-factor.repository.js";
import { deleteOtherSessions } from "../repositories/session.repository.js";

import { hashBackupCode, newBackupCodes } from "./backup-codes.js";
import { PasswordReentry } from "./password-reentry.service.js";
import { claimProof, readProof } from "./second-factor-proof.js";
import { openSecret, requireKey, sealSecret } from "./secret-box.js";
import { matchingStep, newTotpSecret, otpauthUri, toBase32 } from "./totp.js";

// Setting up an Owner's authenticator app (docs/08-lld.md §6.2b, docs/09-security.md §2.3).
// Enrolment has two halves: the server hands out a secret, and it counts only once the Owner has
// proved, with a valid code, that the app really holds it.
//
// Replacing a confirmed authenticator (a new phone, SRS FR-AUTH-024) has the same two halves, with
// one more demand at the start: the password and a proof of the authenticator being replaced. The
// new secret waits beside the old one, which stays in force until the new one is confirmed.

const WRONG_CODE = "That code is not right. Enter the code your authenticator app shows now.";

/** The two fields a replacement must carry; a first enrolment carries neither. */
const REPLACEMENT_FIELDS = ["currentPassword", "code"] as const;

const wrongCode = (): AppError =>
  new AppError("VALIDATION_FAILED", [
    {
      path: "code",
      code: "VALIDATION_FAILED",
      message: WRONG_CODE,
    },
  ]);

@Injectable()
export class SecondFactorService {
  // eslint-disable-next-line max-params -- NestJS injects by constructor parameter, one for each thing the second factor needs
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(PasswordReentry) private readonly reentry: PasswordReentry,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /**
   * Starts enrolment (API-AUTH-14): a new secret, stored encrypted and unconfirmed in place of an
   * earlier unconfirmed one. The secret is returned here and never again.
   *
   * For an Owner who already has a confirmed authenticator this starts its replacement, which
   * needs the password and a code of the authenticator being replaced, or a backup code.
   */
  async enrol(user: RequestUser, request: TotpEnrolRequest): Promise<TotpEnrolResponse> {
    const stored = await this.database.transaction((tx) => findTotp(tx, user.id));
    const secret = newTotpSecret();
    const secretEncrypted = sealSecret(this.key(), user.id, secret);
    if (stored !== undefined && stored.confirmedAt !== null) {
      await this.startReplacement(user, request, { stored, secretEncrypted });
    } else {
      const now = this.clock.now();
      const isStored = await this.database.transaction((tx) =>
        saveUnconfirmedSecret(tx, { userId: user.id, secretEncrypted, now }),
      );
      if (!isStored) {
        // Confirmed by another request a moment ago: a replacement needs the password and a code.
        throw new AppError("FORBIDDEN");
      }
    }
    return {
      secret: toBase32(secret),
      otpauthUri: otpauthUri({ secret, account: user.login, issuer: TOTP_ISSUER }),
    };
  }

  /**
   * The start of a replacement. The password alone is never enough, so that an open session and
   * a known password cannot take the account over (docs/09-security.md §2.3). A wrong code is
   * counted in the session like a wrong password, and the count is forgotten only when both were
   * right: codes cannot be guessed without end.
   */
  private async startReplacement(
    user: RequestUser,
    request: TotpEnrolRequest,
    replacement: { readonly stored: StoredTotp; readonly secretEncrypted: Buffer },
  ): Promise<void> {
    const { currentPassword, code } = request;
    if (currentPassword === undefined || code === undefined) {
      throw new AppError(
        "VALIDATION_FAILED",
        REPLACEMENT_FIELDS.filter((field) => request[field] === undefined).map((field) => ({
          path: field,
          code: "VALIDATION_FAILED",
        })),
      );
    }
    await this.reentry.check(user, currentPassword, "currentPassword");

    const now = this.clock.now();
    const proof = readProof({
      keyHex: this.key(),
      userId: user.id,
      secretEncrypted: replacement.stored.secretEncrypted,
      typed: code,
      now,
    });
    if (typeof proof === "string") {
      return this.reentry.fail(user, "code", WRONG_CODE);
    }
    // The proof is used up and the new secret stored together, or neither.
    const outcome = await this.database.transaction(async (tx) => {
      const claimed = await claimProof(tx, { userId: user.id, proof, now });
      if (claimed !== "claimed") {
        return claimed;
      }
      const pending = { userId: user.id, secretEncrypted: replacement.secretEncrypted, now };
      if (!(await savePendingSecret(tx, pending))) {
        // The authenticator was reset by someone else a moment ago, and the session with it.
        throw new AppError("AUTH_REQUIRED");
      }
      return claimed;
    });
    if (outcome === "already_used") {
      // The code was right; the Owner only has to wait for the next one. Not a mistake.
      throw new AppError("CODE_ALREADY_USED");
    }
    if (outcome === "wrong_code") {
      return this.reentry.fail(user, "code", WRONG_CODE);
    }
    await this.reentry.succeed(user);
  }

  /**
   * Completes enrolment (API-AUTH-15) with a code from the app, and issues the ten backup codes.
   * They are returned here and never again: only their keyed hashes are stored.
   */
  async confirm(user: RequestUser, code: string): Promise<TotpConfirmResponse> {
    const now = this.clock.now();
    const key = this.key();

    const stored = await this.database.transaction((tx) => findTotp(tx, user.id));
    // Only a secret that waits for its confirmation can be confirmed: the one of a first
    // enrolment, or the pending one of a replacement.
    const isReplacement = stored !== undefined && stored.confirmedAt !== null;
    const secretEncrypted = isReplacement ? stored.pendingSecretEncrypted : stored?.secretEncrypted;
    if (secretEncrypted === undefined || secretEncrypted === null) {
      throw wrongCode();
    }
    const step = matchingStep(openSecret(key, user.id, secretEncrypted), code, now);
    if (step === undefined) {
      throw wrongCode();
    }

    const backupCodes = newBackupCodes();
    const hashes = backupCodes.map((backupCode) => hashBackupCode(key, backupCode));
    const isConfirmed = await this.database.transaction(async (tx) => {
      // The code's step is used up with the confirmation: the same code cannot then sign in.
      const confirmation = { userId: user.id, secretEncrypted, step, now };
      const isWritten = isReplacement
        ? await promotePendingSecret(tx, confirmation)
        : await confirmTotp(tx, confirmation);
      if (!isWritten) {
        return false;
      }
      // The old backup codes belonged to the old authenticator: the new set cancels them.
      await replaceBackupCodes(tx, { userId: user.id, hashes, now });
      if (isReplacement) {
        // Whoever else is signed in as this Owner got there with the old authenticator.
        await deleteOtherSessions(tx, user.id, user.sessionId);
      }
      await this.audit.record(tx, {
        action: isReplacement ? "auth.totp_replaced" : "auth.totp_enrolled",
        entityType: "user",
        entityId: user.id,
        reference: user.login,
      });
      return true;
    });
    if (!isConfirmed) {
      // Confirmed by another request a moment ago, or the secret was replaced meanwhile.
      throw wrongCode();
    }
    return { backupCodes };
  }

  /**
   * A new set of backup codes (API-AUTH-16), which cancels the old one. Returned here and never
   * again.
   */
  async regenerateBackupCodes(user: RequestUser): Promise<TotpConfirmResponse> {
    const now = this.clock.now();
    const key = this.key();
    const backupCodes = newBackupCodes();
    const hashes = backupCodes.map((backupCode) => hashBackupCode(key, backupCode));

    const isReplaced = await this.database.transaction(async (tx) => {
      // The authenticator's row is locked first, so two requests at once leave one set, not two.
      if (!(await lockConfirmedTotp(tx, user.id))) {
        return false;
      }
      await replaceBackupCodes(tx, { userId: user.id, hashes, now });
      await this.audit.record(tx, {
        action: "auth.backup_codes_regenerated",
        entityType: "user",
        entityId: user.id,
        reference: user.login,
      });
      return true;
    });
    if (!isReplaced) {
      // Backup codes belong to a confirmed authenticator; without one there is nothing to renew.
      throw new AppError("SECOND_FACTOR_REQUIRED");
    }
    return { backupCodes };
  }

  private key(): string {
    return requireKey(this.config.totpEncryptionKey);
  }
}
