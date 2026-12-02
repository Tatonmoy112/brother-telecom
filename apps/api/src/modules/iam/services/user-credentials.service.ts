import type { PasswordConfirmRequest, ResetPasswordRequest } from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import { addMs } from "../../../platform/clock/shop-time.js";
import type { Database } from "../../../platform/db/database.js";
import { DATABASE } from "../../../platform/db/db.module.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { AuditService } from "../../audit/services/audit.service.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { TEMPORARY_PASSWORD_MS } from "../iam.constants.js";
import { PASSWORD_HASHER } from "../iam.tokens.js";
import { deleteChallenges, deleteSecondFactor } from "../repositories/second-factor.repository.js";
import { deleteAllSessions } from "../repositories/session.repository.js";
import { clearPause, findUser, setTemporaryPassword } from "../repositories/user.repository.js";

import type { PasswordHasher } from "./password-hasher.js";
import { PasswordReentry } from "./password-reentry.service.js";
import { assertPasswordRule } from "./password-rule.js";

/** The request names a user it cannot be about: oneself, or an account of the wrong kind. */
const wrongUser = (): AppError =>
  new AppError("VALIDATION_FAILED", [{ path: "id", code: "VALIDATION_FAILED" }]);

/**
 * What an Owner does to another account's ways of signing in: a temporary password, the release
 * of a pause, the reset of an authenticator (docs/09-security.md §2.2, §2.3, §2.5; SRS
 * FR-AUTH-006, 012, 016, 023). Each asks for the acting user's password in the request itself.
 */
@Injectable()
export class UserCredentialsService {
  // eslint-disable-next-line max-params -- NestJS injects by constructor parameter, one for each thing these commands need
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(PasswordReentry) private readonly reentry: PasswordReentry,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /**
   * Sets a temporary password: it must be changed at the next sign-in and expires in 72 hours.
   * The user is signed out everywhere. An Owner's authenticator is left as it is.
   */
  async resetPassword(
    actor: RequestUser,
    userId: string,
    request: ResetPasswordRequest,
  ): Promise<void> {
    await this.reentry.confirm(actor, request.currentPassword, "currentPassword");
    if (userId === actor.id) {
      // One's own password is changed by giving the current one (API-AUTH-04).
      throw wrongUser();
    }
    const target = await this.database.transaction((tx) => findUser(tx, userId));
    if (target === undefined) {
      throw new AppError("NOT_FOUND");
    }
    await assertPasswordRule(
      this.database,
      { password: request.temporaryPassword, login: target.login, name: target.name },
      "temporaryPassword",
    );

    // Hashed before the transaction begins: nothing slow runs inside one.
    const passwordHash = await this.hasher.hash(request.temporaryPassword);
    const now = this.clock.now();
    await this.database.transaction(async (tx) => {
      await setTemporaryPassword(tx, {
        userId,
        passwordHash,
        expiresAt: addMs(now, TEMPORARY_PASSWORD_MS),
        actorId: actor.id,
        now,
      });
      await deleteAllSessions(tx, userId);
      await this.audit.record(tx, {
        action: "user.password_reset",
        entityType: "user",
        entityId: userId,
        reference: target.login,
      });
    });
  }

  /** Lifts the pause that thirty failed sign-ins put on a staff account. */
  async release(
    actor: RequestUser,
    userId: string,
    request: PasswordConfirmRequest,
  ): Promise<void> {
    await this.reentry.confirm(actor, request.currentPassword, "currentPassword");
    const now = this.clock.now();
    await this.database.transaction(async (tx) => {
      const target = await findUser(tx, userId);
      if (target === undefined) {
        throw new AppError("NOT_FOUND");
      }
      // An account that is not paused is left alone, and nothing is recorded.
      if (await clearPause(tx, { userId, actorId: actor.id, now })) {
        await this.audit.record(tx, {
          action: "user.release",
          entityType: "user",
          entityId: userId,
          reference: target.login,
        });
      }
    });
  }

  /**
   * Clears another Owner's authenticator and backup codes, and signs them out everywhere. They
   * set up an authenticator again at their next sign-in.
   */
  async resetTotp(
    actor: RequestUser,
    userId: string,
    request: PasswordConfirmRequest,
  ): Promise<void> {
    await this.reentry.confirm(actor, request.currentPassword, "currentPassword");
    if (userId === actor.id) {
      // One's own authenticator is replaced with a code from it, never cleared by a password alone.
      throw wrongUser();
    }
    await this.database.transaction(async (tx) => {
      const target = await findUser(tx, userId);
      if (target === undefined) {
        throw new AppError("NOT_FOUND");
      }
      if (target.role !== "owner") {
        throw wrongUser();
      }
      await deleteSecondFactor(tx, userId);
      await deleteChallenges(tx, userId);
      await deleteAllSessions(tx, userId);
      await this.audit.record(tx, {
        action: "user.totp_reset",
        entityType: "user",
        entityId: userId,
        reference: target.login,
      });
    });
  }
}
