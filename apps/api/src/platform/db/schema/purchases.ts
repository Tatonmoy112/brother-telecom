import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./access.js";
import { bytea, createdAt, id, instant } from "./columns.js";
import { suppliers } from "./parties.js";
import { files } from "./system.js";

// The two documents a phone can come from: a purchase or an opening-stock import
// (docs/06-database-design.md §4.6, §4.9). They are defined before `devices`, which refers to both.
// A posted document is never edited: only its void columns, or its outcome for an import, change.

/** The three void columns are set together, with a reason that is not blank. */
const voidedTogether = (table: {
  voidedAt: unknown;
  voidedBy: unknown;
  voidReason: unknown;
}): ReturnType<typeof sql> =>
  sql`(${table.voidedAt} is null) = (${table.voidedBy} is null) and (${table.voidedAt} is null) = (${table.voidReason} is null) and (${table.voidReason} is null or btrim(${table.voidReason}) <> '')`;

export const purchases = pgTable(
  "purchases",
  {
    id: id(),
    purchaseNo: text("purchase_no").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    purchasedOn: date("purchased_on").notNull(),
    billNo: text("bill_no").notNull(),
    notes: text("notes").notNull().default(""),
    subtotalMinor: bigint("subtotal_minor", { mode: "bigint" }).notNull(),
    // Reserved: version 1 has no purchase discount and no extra costs.
    discountMinor: bigint("discount_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    incidentalMinor: bigint("incidental_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    totalMinor: bigint("total_minor", { mode: "bigint" }).notNull(),
    voidedAt: instant("voided_at"),
    voidedBy: uuid("voided_by"),
    voidReason: text("void_reason"),
    createdAt: createdAt(),
    createdBy: uuid("created_by").notNull(),
  },
  (table) => [
    unique("purchases_purchase_no_uq").on(table.purchaseNo),
    // The target of the composite foreign keys that tie a copied supplier to this purchase's.
    unique("purchases_id_supplier_uq").on(table.id, table.supplierId),
    foreignKey({
      name: "purchases_supplier_id_fk",
      columns: [table.supplierId],
      foreignColumns: [suppliers.id],
    }),
    foreignKey({
      name: "purchases_voided_by_fk",
      columns: [table.voidedBy],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "purchases_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    check("purchases_subtotal_ck", sql`${table.subtotalMinor} > 0`),
    check("purchases_discount_ck", sql`${table.discountMinor} = 0`),
    check("purchases_incidental_ck", sql`${table.incidentalMinor} = 0`),
    check(
      "purchases_total_ck",
      sql`${table.totalMinor} = ${table.subtotalMinor} - ${table.discountMinor} + ${table.incidentalMinor}`,
    ),
    check("purchases_void_ck", voidedTogether(table)),
    // A bill number is unique per supplier among purchases in force, so a voided one can be re-entered.
    uniqueIndex("purchases_supplier_bill_uq")
      .on(table.supplierId, sql`lower(btrim(${table.billNo}))`)
      .where(sql`${table.voidedAt} is null`),
    index("purchases_purchased_on_idx").on(table.purchasedOn),
    index("purchases_supplier_purchased_idx").on(table.supplierId, table.purchasedOn),
    // For the "own purchases" row rule of staff (docs/09-security.md §3.4).
    index("purchases_created_by_purchased_idx").on(table.createdBy, table.purchasedOn),
  ],
);

/** One row per import attempt. For opening stock it is also the batch its phones belong to. */
export const importBatches = pgTable(
  "import_batches",
  {
    id: id(),
    // Every attempt has an IMP- number, dry runs and failures included.
    batchNo: text("batch_no").notNull(),
    // The OPN- number, issued only when opening stock is really imported.
    openingNo: text("opening_no"),
    kind: text("kind").notNull(),
    fileName: text("file_name").notNull(),
    fileSha256: bytea("file_sha256").notNull(),
    fileId: uuid("file_id"),
    errorReportFileId: uuid("error_report_file_id"),
    status: text("status").notNull(),
    startedAt: instant("started_at").notNull(),
    completedAt: instant("completed_at"),
    rowCount: integer("row_count").notNull(),
    successCount: integer("success_count").notNull().default(0),
    errorCount: integer("error_count").notNull().default(0),
    warningCount: integer("warning_count").notNull().default(0),
    countedOn: date("counted_on"),
    totalCostMinor: bigint("total_cost_minor", { mode: "bigint" }),
    voidedAt: instant("voided_at"),
    voidedBy: uuid("voided_by"),
    voidReason: text("void_reason"),
    createdAt: createdAt(),
    createdBy: uuid("created_by").notNull(),
  },
  (table) => [
    unique("import_batches_batch_no_uq").on(table.batchNo),
    unique("import_batches_opening_no_uq").on(table.openingNo),
    foreignKey({
      name: "import_batches_file_id_fk",
      columns: [table.fileId],
      foreignColumns: [files.id],
    }),
    foreignKey({
      name: "import_batches_error_report_file_id_fk",
      columns: [table.errorReportFileId],
      foreignColumns: [files.id],
    }),
    foreignKey({
      name: "import_batches_voided_by_fk",
      columns: [table.voidedBy],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "import_batches_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    check(
      "import_batches_kind_ck",
      sql`${table.kind} in ('suppliers', 'catalog', 'customers', 'opening_stock')`,
    ),
    check(
      "import_batches_status_ck",
      sql`${table.status} in ('validated', 'imported', 'failed', 'voided')`,
    ),
    check(
      "import_batches_opening_no_ck",
      sql`${table.openingNo} is null or (${table.kind} = 'opening_stock' and ${table.status} in ('imported', 'voided'))`,
    ),
    // Only an opening-stock import can be undone, and the status and the void details go together.
    check(
      "import_batches_void_ck",
      sql`(${table.status} = 'voided') = (${table.voidedAt} is not null) and (${table.status} <> 'voided' or ${table.kind} = 'opening_stock') and ${voidedTogether(table)}`,
    ),
    // The same file cannot be imported twice. Dry runs, failures and undone imports do not count.
    uniqueIndex("import_batches_imported_file_uq")
      .on(table.kind, table.fileSha256)
      .where(sql`${table.status} = 'imported'`),
  ],
);
