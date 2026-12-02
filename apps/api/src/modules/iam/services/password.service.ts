import type { ChangePasswordRequest } from "@bt/contracts";
import { assertPasswordAllowed, DomainError } from "@bt/domain";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import type { Database } from "../../../platform/db/database.js";
import { DATABASE } from "../../../platform/db/db.module.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { AuditService } from "../../audit/services/audit.service.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { PASSWORD_HASHER } from "../iam.tokens.js";
import { findShopName, replaceOwnPassword } from "../repositories/password.repository.js";
import { deleteOtherSessions, rotateSession } from "../repositories/session.repository.js";

import { isCommonPassword } from "./common-passwords.js";
import type { PasswordHasher } from "./password-hasher.js";
import { PasswordReentry } from "./password-reentry.service.js";
import { SessionIssuer } from "./session-issuer.service.js";
import { newSessionToken } from "./session-token.js";

const NEW_PASSWORD_FIELD = "newPassword";

const notAllowed = (code: "VALIDATION_FAILED" | "PASSWORD_TOO_COMMON"): AppError =>
  new AppError(code, [{ path: NEW_PASSWORD_FIELD, code }]);

/** The session after the change: a new token for the same session. */
export type RotatedSession = { readonly token: string; readonly expiresAt: Date };

/** A user changes their own password (docs/09-security.md §2.2; SRS FR-AUTH-008, 011, 020). */
@Injectable()
export class PasswordService {
  // eslint-disable-next-line max-params -- NestJS injects by constructor parameter, one for each thing a password change needs
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(PasswordReentry) private readonly reentry: PasswordReentry,
    @Inject(SessionIssuer) private readonly issuer: SessionIssuer,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /**
   * Changes the password. Every other session of the user ends; this one goes on with a new token,
   * which is returned for the cookie.
   */
  async changeOwn(user: RequestUser, request: ChangePasswordRequest): Promise<RotatedSession> {
    // The current password first, counted like any re-entry: five wrong ones end the session.
    const oldHash = await this.reentry.confirm(user, request.currentPassword, "currentPassword");
    await this.assertAllowed(user, request);

    // Hashed before the transaction begins: nothing slow runs inside one.
    const newHash = await this.hasher.hash(request.newPassword);
    const token = newSessionToken();
    const now = this.clock.now();
    const expiresAt = await this.database.transaction(async (tx) => {
      if (!(await replaceOwnPassword(tx, { userId: user.id, oldHash, newHash }))) {
        return undefined;
      }
      await deleteOtherSessions(tx, user.id, user.sessionId);
      await this.audit.record(tx, {
        action: "auth.password_change",
        entityType: "user",
        entityId: user.id,
        reference: user.login,
      });
      return rotateSession(tx, {
        sessionId: user.sessionId,
        tokenHash: this.issuer.hash(token),
        now,
      });
    });
    if (expiresAt === undefined) {
      // Changed by another request a moment ago: what was sent as current no longer is.
      throw new AppError("VALIDATION_FAILED", [
        { path: "currentPassword", code: "VALIDATION_FAILED" },
      ]);
    }
    return { token, expiresAt };
  }

  /** The password rule, with its refusals tied to the field the new password came in. */
  private async assertAllowed(user: RequestUser, request: ChangePasswordRequest): Promise<void> {
    if (request.newPassword === request.currentPassword) {
      // Otherwise a temporary password could be "changed" to itself.
      throw notAllowed("VALIDATION_FAILED");
    }
    const shopName = await this.database.transaction(findShopName);
    try {
      assertPasswordAllowed({
        password: request.newPassword,
        login: user.login,
        name: user.name,
        shopName,
        isCommon: isCommonPassword,
      });
    } catch (error) {
      if (error instanceof DomainError) {
        throw notAllowed(
          error.code === "PASSWORD_TOO_COMMON" ? "PASSWORD_TOO_COMMON" : "VALIDATION_FAILED",
        );
      }
      throw error;
    }
  }
}
