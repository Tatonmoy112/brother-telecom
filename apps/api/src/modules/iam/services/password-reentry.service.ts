import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import type { Database } from "../../../platform/db/database.js";
import { DATABASE } from "../../../platform/db/db.module.js";
import { AppError } from "../../../platform/errors/app-error.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { STEP_UP_MAX_FAILURES } from "../iam.constants.js";
import { PASSWORD_HASHER } from "../iam.tokens.js";
import { findPasswordHash } from "../repositories/password.repository.js";
import {
  countReentryFailure,
  deleteSession,
  recordReentry,
} from "../repositories/session.repository.js";

import type { PasswordHasher } from "./password-hasher.js";

/**
 * Entering the password again inside a signed-in session (docs/09-security.md §2.6, docs/08-lld.md
 * §6.2a). Used by `POST /auth/step-up`, by the password change, and by the requests that carry the
 * password every time.
 *
 * A wrong password is counted in the session, not as a failed sign-in: mistyping here can never
 * refuse anyone's sign-in. Five wrong ones end the session (SRS FR-AUTH-025).
 */
@Injectable()
export class PasswordReentry {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
  ) {}

  /**
   * Checks the user's password and records the re-entry in their session. Returns the stored hash
   * the password was checked against. Throws `VALIDATION_FAILED` on `field` for a wrong password,
   * and `AUTH_REQUIRED` when that was one too many.
   */
  async confirm(user: RequestUser, password: string, field: string): Promise<string> {
    const stored = await this.check(user, password, field);
    await this.succeed(user);
    return stored;
  }

  /**
   * The first half of `confirm`, for a request that must prove more than the password: a wrong
   * password is counted, but a right one does not yet forget the earlier mistakes. The caller
   * ends with `succeed` when everything was right, or `fail` when the rest was not.
   */
  async check(user: RequestUser, password: string, field: string): Promise<string> {
    const stored = await this.database.transaction((tx) => findPasswordHash(tx, user.id));
    if (stored === undefined) {
      throw new AppError("AUTH_REQUIRED");
    }
    // Through the same limit as sign-in: re-entries cannot be used to exhaust the server's memory.
    if (await this.hasher.verify(stored, password)) {
      return stored;
    }
    return this.fail(user, field, "That password is not right.");
  }

  /** Records the re-entry in the session, and forgets the mistakes made before it. */
  async succeed(user: RequestUser): Promise<void> {
    const now = this.clock.now();
    await this.database.transaction((tx) => recordReentry(tx, user.sessionId, now));
  }

  /**
   * Counts one mistake in the session and refuses: `VALIDATION_FAILED` on `field`, or
   * `AUTH_REQUIRED` when it was the fifth and the session has been ended.
   */
  async fail(user: RequestUser, field: string, message: string): Promise<never> {
    const failures = await this.database.transaction(async (tx) => {
      const count = await countReentryFailure(tx, user.sessionId);
      if (count !== undefined && count >= STEP_UP_MAX_FAILURES) {
        await deleteSession(tx, user.sessionId);
      }
      return count;
    });
    if (failures === undefined || failures >= STEP_UP_MAX_FAILURES) {
      // The session is gone: the user signs in again.
      throw new AppError("AUTH_REQUIRED");
    }
    throw new AppError("VALIDATION_FAILED", [{ path: field, code: "VALIDATION_FAILED", message }]);
  }
}
