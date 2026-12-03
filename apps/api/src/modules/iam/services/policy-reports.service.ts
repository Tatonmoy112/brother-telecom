import type { CspViolation } from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import { currentRequest } from "../../../platform/context/request-context.js";
import type { Database } from "../../../platform/db/database.js";
import { DATABASE, NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { POLICY_REPORTS } from "../iam.constants.js";
import { insertSecurityEvent } from "../repositories/sign-in.repository.js";

import { detailOfViolation } from "./policy-report.js";

/**
 * Stores what browsers report when the content security policy blocked something on a page
 * (docs/08-lld.md §6.2e; docs/09-security.md §4 and §7; threat T-17). Each violation becomes a
 * `csp_report` security event, which is purged with the others after 90 days: a caller who is not
 * signed in never creates a permanent row.
 */
@Injectable()
export class PolicyReportsService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
  ) {}

  /** Records the first violations of a request, with the sender's address and no user. */
  async record(violations: readonly CspViolation[]): Promise<void> {
    const kept = violations.slice(0, POLICY_REPORTS.maxPerRequest);
    if (kept.length === 0) {
      return;
    }
    const { ip } = currentRequest();
    const at = this.clock.now();
    await this.database.transaction(
      async (tx) => {
        for (const violation of kept) {
          await insertSecurityEvent(tx, {
            id: this.newId(),
            kind: "csp_report",
            ip,
            at,
            detail: detailOfViolation(violation),
          });
        }
      },
      // Losing the last reports in a crash costs nothing; waiting for the disk would cost every sender.
      { relaxedDurability: true },
    );
  }
}
