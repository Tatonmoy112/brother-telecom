import { CSV_BYTE_ORDER_MARK, csvLine } from "@bt/domain";
import { Inject, Injectable } from "@nestjs/common";
import type { Response } from "express";

import type { Database, Tx } from "../db/database.js";
import { DATABASE } from "../db/db.module.js";
import { AppError } from "../errors/app-error.js";

import { beginAttachment, writeChunk } from "./attachment.js";
import { EXPORT_MAX_ROWS } from "./export.tokens.js";

/** Where an export is written to. A service that exports knows nothing of HTTP. */
export type ExportSink = {
  /** Called once, when the export is allowed and recorded: the file begins. */
  readonly begin: (fileName: string) => void;
  /** Takes the next piece of the file. `false` when the reader has gone and the rest is not wanted. */
  readonly write: (text: string) => Promise<boolean>;
};

/** The sink of a download: the response of the request that asked for the export. */
export const csvSinkOf = (response: Response): ExportSink => ({
  begin: (fileName) => {
    beginAttachment(response, { fileName, contentType: "text/csv; charset=utf-8" });
  },
  write: (text) => writeChunk(response, text),
});

/** An export reads this many rows at a time, so it never holds a whole list in memory. */
const EXPORT_BATCH = 1000;

/** Which rows of the export a read is for. */
type ExportSlice = { readonly offset: number; readonly limit: number };

/** What one list gives to be exported. The steps and their order belong to `CsvExporter`. */
export type CsvExportPlan = {
  /** A name made by the application, never one a user supplied (docs/09-security.md §5). */
  readonly fileName: string;
  /** The names of the columns: the first line of the file. */
  readonly header: readonly string[];
  /** How many rows match. */
  readonly count: (tx: Tx) => Promise<number>;
  /** The cells of the rows of one slice, in the order of the file. Each call continues the last. */
  readonly rows: (tx: Tx, slice: ExportSlice) => Promise<readonly (readonly string[])[]>;
  /** Writes the audit entry of the export, with the number of rows the file will hold. */
  readonly record: (tx: Tx, rows: number) => Promise<void>;
};

/**
 * Writes a list to a sink as a CSV file (docs/08-lld.md §7; SRS FR-RPT-002, 003). Every export of
 * the application goes through here, so the rules are kept in one place.
 *
 * All of it is read in one snapshot, so the file is the list as it stood at one moment. The rows
 * are counted first: more than the limit is refused before anything is sent, never cut short.
 * Then the export is recorded, and only then does the file begin; if the download breaks
 * afterwards the entry still says that an export was made, which is the safe side. The entry is
 * written after the snapshot was taken, so an export of the audit history never contains itself.
 *
 * Every cell goes through `csvLine`, so no list can forget to neutralise a formula.
 */
@Injectable()
export class CsvExporter {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(EXPORT_MAX_ROWS) private readonly maxRows: number,
  ) {}

  async run(plan: CsvExportPlan, sink: ExportSink): Promise<void> {
    await this.database.snapshot(async (tx) => {
      const total = await plan.count(tx);
      if (total > this.maxRows) {
        throw new AppError("EXPORT_TOO_LARGE");
      }
      // The one place where a second transaction is opened inside a read: the entry must be
      // committed before the first byte leaves, and the snapshot cannot write.
      await this.database.transaction((write) => plan.record(write, total));

      sink.begin(plan.fileName);
      let isWanted = await sink.write(CSV_BYTE_ORDER_MARK + csvLine(plan.header));
      for (let offset = 0; isWanted && offset < total; offset += EXPORT_BATCH) {
        const rows = await plan.rows(tx, { offset, limit: EXPORT_BATCH });
        isWanted = await sink.write(rows.map(csvLine).join(""));
      }
    });
  }
}
