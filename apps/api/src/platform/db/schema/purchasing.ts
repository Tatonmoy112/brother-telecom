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
import { createdAt, id, instant } from "./columns.js";
import { devices } from "./inventory.js";
import { suppliers } from "./parties.js";
import { purchases } from "./purchases.js";

// Purchase lines and supplier returns (docs/06-database-design.md §4.6). Both refer to a device,
// so they are defined after `devices`. Owned by the `purchasing` module.

/** One row per phone on a purchase. Written after the phone it refers to. */
export const purchaseLines = pgTable(
  "purchase_lines",
  {
    id: id(),
    purchaseId: uuid("purchase_id").notNull(),
    lineNo: integer("line_no").notNull(),
    deviceId: uuid("device_id").notNull(),
    // The values at purchase. They never change, whatever the phone's target price becomes later.
    rateMinor: bigint("rate_minor", { mode: "bigint" }).notNull(),
    targetPriceMinor: bigint("target_price_minor", { mode: "bigint" }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    unique("purchase_lines_purchase_line_uq").on(table.purchaseId, table.lineNo),
    unique("purchase_lines_device_uq").on(table.deviceId),
    foreignKey({
      name: "purchase_lines_purchase_id_fk",
      columns: [table.purchaseId],
      foreignColumns: [purchases.id],
    }),
    // A line can only point at a phone of the same purchase.
    foreignKey({
      name: "purchase_lines_device_purchase_fk",
      columns: [table.deviceId, table.purchaseId],
      foreignColumns: [devices.id, devices.purchaseId],
    }),
    check(
      "purchase_lines_rate_ck",
      sql`${table.rateMinor} > 0 and ${table.rateMinor} <= 1000000000`,
    ),
    check(
      "purchase_lines_target_price_ck",
      sql`${table.targetPriceMinor} > 0 and ${table.targetPriceMinor} <= 1000000000`,
    ),
  ],
);

/** A phone sent back to its supplier for a refund. */
export const supplierReturns = pgTable(
  "supplier_returns",
  {
    id: id(),
    returnNo: text("return_no").notNull(),
    deviceId: uuid("device_id").notNull(),
    // Null when the phone came from opening stock.
    purchaseId: uuid("purchase_id"),
    supplierId: uuid("supplier_id").notNull(),
    returnedOn: date("returned_on").notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    // The phone's cost at the time of the return.
    costMinor: bigint("cost_minor", { mode: "bigint" }).notNull(),
    // The stock loss of a refund below cost. Computed, so it cannot be mistyped.
    lossMinor: bigint("loss_minor", { mode: "bigint" })
      .notNull()
      .generatedAlwaysAs(sql`cost_minor - amount_minor`),
    settlement: text("settlement").notNull(),
    reason: text("reason").notNull(),
    // The phone's status before the return, which a same-day void restores.
    fromStatus: text("from_status").notNull(),
    voidedAt: instant("voided_at"),
    voidedBy: uuid("voided_by"),
    voidReason: text("void_reason"),
    createdAt: createdAt(),
    createdBy: uuid("created_by").notNull(),
  },
  (table) => [
    unique("supplier_returns_return_no_uq").on(table.returnNo),
    foreignKey({
      name: "supplier_returns_device_id_fk",
      columns: [table.deviceId],
      foreignColumns: [devices.id],
    }),
    foreignKey({
      name: "supplier_returns_purchase_id_fk",
      columns: [table.purchaseId],
      foreignColumns: [purchases.id],
    }),
    foreignKey({
      name: "supplier_returns_supplier_id_fk",
      columns: [table.supplierId],
      foreignColumns: [suppliers.id],
    }),
    // A purchased phone goes back to the supplier it was bought from.
    foreignKey({
      name: "supplier_returns_purchase_supplier_fk",
      columns: [table.purchaseId, table.supplierId],
      foreignColumns: [purchases.id, purchases.supplierId],
    }),
    foreignKey({
      name: "supplier_returns_voided_by_fk",
      columns: [table.voidedBy],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "supplier_returns_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    check(
      "supplier_returns_amount_ck",
      sql`${table.amountMinor} > 0 and ${table.amountMinor} <= ${table.costMinor}`,
    ),
    check("supplier_returns_cost_ck", sql`${table.costMinor} > 0`),
    check("supplier_returns_settlement_ck", sql`${table.settlement} = 'refund'`),
    check("supplier_returns_reason_ck", sql`btrim(${table.reason}) <> ''`),
    check(
      "supplier_returns_from_status_ck",
      sql`${table.fromStatus} in ('in_stock', 'quarantined')`,
    ),
    check(
      "supplier_returns_void_ck",
      sql`(${table.voidedAt} is null) = (${table.voidedBy} is null) and (${table.voidedAt} is null) = (${table.voidReason} is null) and (${table.voidReason} is null or btrim(${table.voidReason}) <> '')`,
    ),
    // A phone has at most one supplier return in force; a voided one does not count.
    uniqueIndex("supplier_returns_device_uq")
      .on(table.deviceId)
      .where(sql`${table.voidedAt} is null`),
    index("supplier_returns_supplier_id_idx").on(table.supplierId),
    index("supplier_returns_purchase_id_idx").on(table.purchaseId),
    index("supplier_returns_returned_on_idx").on(table.returnedOn),
  ],
);
