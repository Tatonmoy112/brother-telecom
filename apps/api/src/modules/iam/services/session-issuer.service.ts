import { PERMISSIONS } from "@bt/contracts";
import type { Role, SessionUser } from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Config } from "../../../platform/config/config.js";
import { CONFIG } from "../../../platform/config/config.module.js";
import { setRequestActor } from "../../../platform/context/request-context.js";
import type { Tx } from "../../../platform/db/database.js";
import { NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { AuditService } from "../../audit/services/audit.service.js";
import {
  findPermissions,
  hasSignedInBefore,
  hasSignedInFrom,
  insertAttempt,
  insertSecurityEvent,
  insertSession,
  recordSignIn,
} from "../repositories/sign-in.repository.js";

import { hashToken, newSessionToken, sessionExpiresAt } from "./session-token.js";

/** The account a session is created for. */
export type SessionAccount = {
  readonly id: string;
  readonly name: string;
  readonly login: string;
  readonly role: Role;
  readonly mustChangePassword: boolean;
};

export type SessionInput = {
  readonly ip: string;
  readonly now: Date;
  readonly userAgent: string | undefined;
  /** The password hashed again with today's strength, when the stored hash was of an older one. */
  readonly newPasswordHash?: string | undefined;
  /** For an Owner's second step: what was given besides the password. It goes to the audit entry. */
  readonly signedInWith?: "authenticator" | "backup_code";
};

export type IssuedSession = {
  /** Goes into the cookie, and nowhere else. */
  readonly token: string;
  readonly expiresAt: Date;
  readonly user: SessionUser;
};

/**
 * Creates a session (docs/08-lld.md §6.1 step 10). Sign-in and the Owner's second step both end
 * here, so a session is created in one way only.
 */
@Injectable()
export class SessionIssuer {
  constructor(
    @Inject(NEW_ID) private readonly newId: IdGenerator,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** What is stored for a session token or a pending token: its keyed hash. */
  hash(token: string): Buffer {
    const pepper = this.config.sessionTokenPepper;
    if (pepper === undefined) {
      throw new Error("SESSION_TOKEN_PEPPER is not configured: sign-in runs only in api mode.");
    }
    return hashToken(pepper, token);
  }

  /** The session, the successful attempt and the audit entry, inside the caller's transaction. */
  async issue(tx: Tx, account: SessionAccount, input: SessionInput): Promise<IssuedSession> {
    const { ip, now } = input;
    const token = newSessionToken();
    const expiresAt = sessionExpiresAt(account.role, now);
    // From here on the request is this user's: the audit entry and the log line carry them.
    setRequestActor(account.id);

    // An Owner signing in from an address they never used before is worth telling the Owners.
    const isNewAddress =
      account.role === "owner" &&
      (await hasSignedInBefore(tx, account.id)) &&
      !(await hasSignedInFrom(tx, account.id, ip));
    await insertSession(tx, {
      id: this.newId(),
      tokenHash: this.hash(token),
      userId: account.id,
      createdAt: now,
      expiresAt,
      ip,
      userAgent: input.userAgent,
    });
    await insertAttempt(tx, { id: this.newId(), userId: account.id, ip, at: now, succeeded: true });
    await recordSignIn(tx, { userId: account.id, at: now, newPasswordHash: input.newPasswordHash });
    if (isNewAddress) {
      await insertSecurityEvent(tx, {
        id: this.newId(),
        kind: "new_address",
        userId: account.id,
        ip,
        at: now,
      });
    }
    await this.audit.record(tx, {
      action: "auth.login",
      entityType: "user",
      entityId: account.id,
      reference: account.login,
      ...(input.signedInWith === undefined ? {} : { after: { signedInWith: input.signedInWith } }),
    });

    const permissions =
      account.role === "owner" ? [...PERMISSIONS].sort() : await findPermissions(tx, account.id);
    return {
      token,
      expiresAt,
      user: {
        id: account.id,
        name: account.name,
        login: account.login,
        role: account.role,
        permissions,
        mustChangePassword: account.mustChangePassword,
      },
    };
  }
}
