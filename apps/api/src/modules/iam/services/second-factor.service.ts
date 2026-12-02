import type { TotpConfirmResponse, TotpEnrolResponse } from "@bt/contracts";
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
  replaceBackupCodes,
  saveUnconfirmedSecret,
} from "../repositories/second-factor.repository.js";

import { hashBackupCode, newBackupCodes } from "./backup-codes.js";
import { openSecret, requireKey, sealSecret } from "./secret-box.js";
import { matchingStep, newTotpSecret, otpauthUri, toBase32 } from "./totp.js";

// Setting up an Owner's authenticator app (docs/08-lld.md §6.2b, docs/09-security.md §2.3).
// Enrolment has two halves: the server hands out a secret, and it counts only once the Owner has
// proved, with a valid code, that the app really holds it.

const wrongCode = (): AppError =>
  new AppError("VALIDATION_FAILED", [
    {
      path: "code",
      code: "VALIDATION_FAILED",
      message: "That code is not right. Enter the code your authenticator app shows now.",
    },
  ]);

@Injectable()
export class SecondFactorService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /**
   * Starts enrolment (API-AUTH-14): a new secret, stored encrypted and unconfirmed in place of an
   * earlier unconfirmed one. The secret is returned here and never again.
   */
  async enrol(user: RequestUser): Promise<TotpEnrolResponse> {
    const secret = newTotpSecret();
    const secretEncrypted = sealSecret(this.key(), user.id, secret);
    const now = this.clock.now();

    const isStored = await this.database.transaction((tx) =>
      saveUnconfirmedSecret(tx, { userId: user.id, secretEncrypted, now }),
    );
    if (!isStored) {
      // A confirmed authenticator is replaced only with the password and a code (FR-AUTH-024).
      throw new AppError("FORBIDDEN");
    }
    return {
      secret: toBase32(secret),
      otpauthUri: otpauthUri({ secret, account: user.login, issuer: TOTP_ISSUER }),
    };
  }

  /**
   * Completes enrolment (API-AUTH-15) with a code from the app, and issues the ten backup codes.
   * They are returned here and never again: only their keyed hashes are stored.
   */
  async confirm(user: RequestUser, code: string): Promise<TotpConfirmResponse> {
    const now = this.clock.now();
    const key = this.key();

    const stored = await this.database.transaction((tx) => findTotp(tx, user.id));
    // Only a secret that waits for its confirmation can be confirmed.
    const secretEncrypted = stored?.confirmedAt === null ? stored.secretEncrypted : undefined;
    if (secretEncrypted === undefined) {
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
      if (!(await confirmTotp(tx, { userId: user.id, secretEncrypted, step, now }))) {
        return false;
      }
      await replaceBackupCodes(tx, { userId: user.id, hashes, now });
      await this.audit.record(tx, {
        action: "auth.totp_enrolled",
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
