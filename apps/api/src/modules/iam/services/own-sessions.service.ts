import type { OwnSession } from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import type { Database } from "../../../platform/db/database.js";
import { DATABASE } from "../../../platform/db/db.module.js";
import { AuditService } from "../../audit/services/audit.service.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { deleteOtherSessions, listSessions } from "../repositories/session.repository.js";

import { isSessionLive } from "./session-token.js";

/** A user's own sessions (docs/09-security.md §2.4, SEC-22; SRS FR-AUTH-018). */
@Injectable()
export class OwnSessionsService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** Where the user is signed in now, the most recently used first. Never a token or its hash. */
  async list(user: RequestUser): Promise<OwnSession[]> {
    const now = this.clock.now();
    const rows = await this.database.transaction((tx) => listSessions(tx, user.id));
    return (
      rows
        // A session past its time is no session, even before the hourly purge removes its row.
        .filter((row) => isSessionLive(row, user.role, now))
        .map((row) => ({
          id: row.id,
          createdAt: row.createdAt.toISOString(),
          lastSeenAt: row.lastSeenAt.toISOString(),
          ip: row.ip,
          userAgent: row.userAgent,
          isCurrent: row.id === user.sessionId,
        }))
    );
  }

  /** "Sign out everywhere else": ends every session of the user but this one. */
  async endOthers(user: RequestUser): Promise<number> {
    return this.database.transaction(async (tx) => {
      const ended = await deleteOtherSessions(tx, user.id, user.sessionId);
      await this.audit.record(tx, {
        action: "auth.sessions_ended",
        entityType: "user",
        entityId: user.id,
        reference: user.login,
        after: { ended },
      });
      return ended;
    });
  }
}
