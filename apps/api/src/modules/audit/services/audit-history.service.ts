import type {
  AuditEntryDetail,
  AuditEntryItem,
  AuditExportQuery,
  AuditListQuery,
  AuditListResponse,
} from "@bt/contracts";
import { addDays } from "@bt/domain";
import { Inject, Injectable } from "@nestjs/common";

import { shopDateTimeOf } from "../../../platform/clock/clock.js";
import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import { startOfShopDay } from "../../../platform/clock/shop-time.js";
import type { Database } from "../../../platform/db/database.js";
import { DATABASE } from "../../../platform/db/db.module.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { CsvExporter } from "../../../platform/http/csv-export.js";
import type { ExportSink } from "../../../platform/http/csv-export.js";
import { namesOfUsers } from "../../iam/services/user-names.js";
import type { NamedUser } from "../../iam/services/user-names.js";
import { countLines, findDetail, findLines } from "../repositories/audit.repository.js";
import type { AuditFilter, AuditLine } from "../repositories/audit.repository.js";

import { AuditService } from "./audit.service.js";

/** The columns of the export, as the screen has them (SRS FR-AUD-004). */
const EXPORT_HEADER = ["Date and time", "Action", "Reference", "User", "Reason"];

type Filters = Pick<AuditExportQuery, "q" | "from" | "to" | "action" | "actorId">;

/** The days of the shop as moments: from the start of `from` to the start of the day after `to`. */
const filterOf = (query: Filters): AuditFilter => ({
  q: query.q,
  action: query.action,
  actorId: query.actorId,
  from: query.from === undefined ? undefined : startOfShopDay(query.from),
  before: query.to === undefined ? undefined : startOfShopDay(addDays(query.to, 1)),
});

/** Newest first unless the oldest first was asked for. */
const isDescending = (query: Pick<AuditExportQuery, "sort">): boolean =>
  query.sort?.descending !== false;

/** The filters of an export as its audit entry keeps them: only those that were given. */
const describedFilters = (query: AuditExportQuery): Record<string, string> => {
  const sort =
    query.sort === undefined ? undefined : `${query.sort.descending ? "-" : ""}occurredAt`;
  const given = { ...query, sort, q: query.q === "" ? undefined : query.q };
  return Object.fromEntries(
    Object.entries(given).filter((pair): pair is [string, string] => pair[1] !== undefined),
  );
};

const actorIdsOf = (lines: readonly AuditLine[]): string[] => [
  ...new Set(lines.map((line) => line.actorId).filter((id) => id !== null)),
];

const toItem = (line: AuditLine, names: ReadonlyMap<string, NamedUser>): AuditEntryItem => {
  const actor = line.actorId === null ? undefined : names.get(line.actorId);
  return {
    id: line.id,
    occurredAt: line.occurredAt.toISOString(),
    action: line.action,
    entityType: line.entityType,
    entityId: line.entityId,
    reference: line.reference,
    reason: line.reason,
    actor: actor === undefined ? null : { id: actor.id, name: actor.name, login: actor.login },
  };
};

/**
 * Reads the audit history (docs/08-lld.md §7; SRS FR-AUD-004; API-AUD-01 to 03). It only reads:
 * the one thing it writes is the entry that says an export was made, through `AuditService`.
 */
@Injectable()
export class AuditHistoryService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(CsvExporter) private readonly exporter: CsvExporter,
  ) {}

  /** One page of the history, and how many entries match in all. */
  list(query: AuditListQuery): Promise<AuditListResponse> {
    const filter = filterOf(query);
    // One snapshot, so the page, the total and the names agree with each other.
    return this.database.snapshot(async (tx) => {
      const lines = await findLines(tx, filter, {
        isDescending: isDescending(query),
        limit: query.pageSize,
        offset: (query.page - 1) * query.pageSize,
      });
      const names = await namesOfUsers(tx, actorIdsOf(lines));
      return {
        items: lines.map((line) => toItem(line, names)),
        page: query.page,
        pageSize: query.pageSize,
        total: await countLines(tx, filter),
        summary: {},
      };
    });
  }

  /** One entry with its values before and after. */
  find(id: string): Promise<AuditEntryDetail> {
    return this.database.snapshot(async (tx) => {
      const detail = await findDetail(tx, id);
      if (detail === undefined) {
        throw new AppError("NOT_FOUND");
      }
      const names = await namesOfUsers(tx, actorIdsOf([detail]));
      return {
        ...toItem(detail, names),
        before: detail.before ?? null,
        after: detail.after ?? null,
        requestId: detail.requestId,
        ip: detail.ip,
      };
    });
  }

  /**
   * Writes every matching entry to the sink as a CSV file, by the rules of every export
   * (`CsvExporter`). The entry that records the export is written after the snapshot was taken,
   * so an export never contains itself.
   */
  export(query: AuditExportQuery, sink: ExportSink): Promise<void> {
    const filter = filterOf(query);
    return this.exporter.run(
      {
        fileName: `audit-history-${this.clock.today()}.csv`,
        header: EXPORT_HEADER,
        count: (tx) => countLines(tx, filter),
        rows: async (tx, slice) => {
          const lines = await findLines(tx, filter, {
            isDescending: isDescending(query),
            ...slice,
          });
          const names = await namesOfUsers(tx, actorIdsOf(lines));
          return lines.map((line) => [
            shopDateTimeOf(line.occurredAt),
            line.action,
            line.reference,
            line.actorId === null ? "" : (names.get(line.actorId)?.name ?? ""),
            line.reason,
          ]);
        },
        record: (tx, rows) =>
          this.audit.record(tx, {
            action: "audit.export",
            entityType: "audit_log",
            reference: "",
            after: { filters: describedFilters(query), rows },
          }),
      },
      sink,
    );
  }
}
