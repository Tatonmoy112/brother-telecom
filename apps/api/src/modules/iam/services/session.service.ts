import { PERMISSIONS } from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import { instantOf } from "../../../platform/clock/shop-time.js";
import type { Config } from "../../../platform/config/config.js";
import { CONFIG } from "../../../platform/config/config.module.js";
import type { Database } from "../../../platform/db/database.js";
import { DATABASE } from "../../../platform/db/db.module.js";
import { AuditService } from "../../audit/services/audit.service.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { LAST_SEEN_INTERVAL_MS } from "../iam.constants.js";
import { deleteSession, loadSession, touchSession } from "../repositories/session.repository.js";

import { hashToken, isSessionLive } from "./session-token.js";

/** The signed-in user of a session, and what they must still do before using the application. */
export type AuthenticatedSession = {
  readonly user: RequestUser;
  /** True for an Owner who has not yet confirmed an authenticator. */
  readonly needsSecondFactor: boolean;
};

/** What a session cookie may hold: the shape of a token, so nothing else is ever hashed or looked up. */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

@Injectable()
export class SessionService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /**
   * The session a cookie's token belongs to (docs/08-lld.md §6.2), or `undefined` when there is
   * none that may still be used: unknown, past its end, idle too long for the role the user has
   * now, or the user is no longer active.
   */
  async authenticate(token: unknown): Promise<AuthenticatedSession | undefined> {
    const pepper = this.config.sessionTokenPepper;
    if (typeof token !== "string" || !TOKEN_SHAPE.test(token) || pepper === undefined) {
      return undefined;
    }
    const tokenHash = hashToken(pepper, token);
    const session = await this.database.transaction((tx) => loadSession(tx, tokenHash, instantOf));
    const now = this.clock.now();
    if (session === undefined || !session.isActive || !isSessionLive(session, session.role, now)) {
      return undefined;
    }

    if (now.getTime() - session.lastSeenAt.getTime() >= LAST_SEEN_INTERVAL_MS) {
      // Written at most once a minute, and without waiting for a standby: losing it costs nothing.
      await this.database.transaction((tx) => touchSession(tx, session.sessionId, now), {
        relaxedDurability: true,
      });
    }

    return {
      needsSecondFactor: session.role === "owner" && !session.hasSecondFactor,
      user: {
        id: session.userId,
        name: session.name,
        login: session.login,
        role: session.role,
        // Owner implies every permission (docs/09-security.md §3.1).
        permissions: session.role === "owner" ? [...PERMISSIONS].sort() : session.permissions,
        mustChangePassword: session.mustChangePassword,
        sessionId: session.sessionId,
      },
    };
  }

  /** Ends the session the request came in on. */
  async signOut(user: RequestUser): Promise<void> {
    await this.database.transaction(async (tx) => {
      await deleteSession(tx, user.sessionId);
      await this.audit.record(tx, {
        action: "auth.logout",
        entityType: "user",
        entityId: user.id,
        reference: user.login,
      });
    });
  }
}
