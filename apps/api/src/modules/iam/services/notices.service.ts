import type { SecurityNoticeResponse } from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import { addMs } from "../../../platform/clock/shop-time.js";
import type { Database, Tx } from "../../../platform/db/database.js";
import { DATABASE } from "../../../platform/db/db.module.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { failedRuns } from "../../../platform/jobs/job-history.js";
import { AuditService } from "../../audit/services/audit.service.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import {
  advanceNoticeMark,
  findEventGroups,
  findNames,
  findNoticeMark,
} from "../repositories/notice.repository.js";

import {
  lineOfAuditEntry,
  lineOfEventGroup,
  lineOfFailedRun,
  newestOf,
  NOTICE_AUDIT_ACTIONS,
  NOTICE_EVENT_KINDS,
  NOTICE_JOBS,
  toNotice,
  usersNamedIn,
} from "./notice-lines.js";
import type { NoticeDraft } from "./notice-lines.js";

/** The most lines read from each of the three sources. Older ones are acknowledged with the rest. */
const LINES_PER_SOURCE = 200;

/** Times are compared to the millisecond, which is what a time keeps on its way to the screen. */
const ONE_MS = 1;

type Window = { readonly from: Date; readonly before?: Date };

/**
 * The security notice of an Owner (docs/09-security.md §2.7, docs/08-lld.md §6.2d; SRS
 * FR-AUTH-019). The system has no email or SMS, so what an Owner must know about is shown inside
 * the application, and stays there until that Owner acknowledges it.
 *
 * Every Owner sees the same events of the shop; each has their own mark of how far they have
 * acknowledged.
 */
@Injectable()
export class NoticesService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** What happened since the Owner's last acknowledgement, the newest first. */
  read(owner: RequestUser): Promise<SecurityNoticeResponse> {
    // One snapshot, so that the three sources and the names agree with each other.
    return this.database.snapshot(async (tx) => {
      const drafts = await this.linesIn(tx, { from: await this.startFor(tx, owner) });
      return toNotice(drafts, await findNames(tx, usersNamedIn(drafts)));
    });
  }

  /**
   * Acknowledges the notice as far as `through`, the time of the newest line the Owner was shown.
   *
   * The time is not taken on trust: the mark is set to the newest line that really exists up to
   * it. So a request cannot put the mark in the future to hide what happens next, and what
   * happened after the Owner looked stays in the notice.
   */
  async acknowledge(owner: RequestUser, through: Date): Promise<void> {
    await this.database.transaction(async (tx) => {
      const window = { from: await this.startFor(tx, owner), before: addMs(through, ONE_MS) };
      const newest = newestOf(await this.linesIn(tx, window));
      if (newest === undefined) {
        return;
      }
      // The mark only moves forward: of two requests at once, one moves it and is recorded.
      if (await advanceNoticeMark(tx, owner.id, newest)) {
        await this.audit.record(tx, {
          action: "auth.notices_acknowledged",
          entityType: "user",
          entityId: owner.id,
          reference: owner.login,
        });
      }
    });
  }

  /** Where the Owner's notice begins: just after their mark, or at the creation of their account. */
  private async startFor(tx: Tx, owner: RequestUser): Promise<Date> {
    const mark = await findNoticeMark(tx, owner.id);
    if (mark === undefined) {
      throw new AppError("AUTH_REQUIRED");
    }
    return mark.acknowledgedAt === null ? mark.createdAt : addMs(mark.acknowledgedAt, ONE_MS);
  }

  /** The lines of a window of time, from the audit history, the security events and the job runs. */
  private async linesIn(tx: Tx, window: Window): Promise<NoticeDraft[]> {
    const limit = LINES_PER_SOURCE;
    const entries = await this.audit.entriesByAction(tx, {
      ...window,
      actions: NOTICE_AUDIT_ACTIONS,
      limit,
    });
    const groups = await findEventGroups(tx, { ...window, kinds: NOTICE_EVENT_KINDS, limit });
    const runs = await failedRuns(tx, { ...window, jobs: NOTICE_JOBS, limit });
    return [
      ...entries.map(lineOfAuditEntry),
      ...groups.map(lineOfEventGroup),
      ...runs.map(lineOfFailedRun),
    ].filter((line) => line !== undefined);
  }
}
