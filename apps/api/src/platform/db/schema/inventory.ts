import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./access.js";
import { variants } from "./catalog.js";
import { createdAt, id, instant } from "./columns.js";
import { suppliers } from "./parties.js";
import { importBatches, purchases } from "./purchases.js";

// Devices and everything that happens to them (docs/06-database-design.md §4.5).
// Owned by the `inventory` module, the only code that writes any column of a device.

// 1000000000 poisha below is the most a single money field may hold (SRS FR-GEN-018).

/** One physical phone. Stock is counted in devices, never in quantities. */
export const devices = pgTable(
  "devices",
  {
    id: id(),
    code: text("code").notNull(),
    variantId: uuid("variant_id").notNull(),
    source: text("source").notNull(),
    // Copied from the purchase for fast filtering. Null only for opening stock of unknown origin.
    supplierId: uuid("supplier_id"),
    purchaseId: uuid("purchase_id"),
    openingBatchId: uuid("opening_batch_id"),
    costMinor: bigint("cost_minor", { mode: "bigint" }).notNull(),
    targetPriceMinor: bigint("target_price_minor", { mode: "bigint" }).notNull(),
    acquiredOn: date("acquired_on").notNull(),
    status: text("status").notNull(),
    condition: text("condition").notNull().default("new"),
    serial: text("serial"),
    notes: text("notes").notNull().default(""),
    lastEventOn: date("last_event_on").notNull(),
    // Incremented on every event; equals the device_version of the phone's latest event.
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    createdBy: uuid("created_by").notNull(),
  },
  (table) => [
    unique("devices_code_uq").on(table.code),
    // The target of the purchase-line foreign key: a line can only point at a phone of its own purchase.
    unique("devices_id_purchase_uq").on(table.id, table.purchaseId),
    foreignKey({
      name: "devices_variant_id_fk",
      columns: [table.variantId],
      foreignColumns: [variants.id],
    }),
    foreignKey({
      name: "devices_supplier_id_fk",
      columns: [table.supplierId],
      foreignColumns: [suppliers.id],
    }),
    foreignKey({
      name: "devices_purchase_id_fk",
      columns: [table.purchaseId],
      foreignColumns: [purchases.id],
    }),
    foreignKey({
      name: "devices_opening_batch_id_fk",
      columns: [table.openingBatchId],
      foreignColumns: [importBatches.id],
    }),
    // The copied supplier cannot differ from the purchase's. Not checked when purchase_id is null,
    // which is the opening-stock case.
    foreignKey({
      name: "devices_purchase_supplier_fk",
      columns: [table.purchaseId, table.supplierId],
      foreignColumns: [purchases.id, purchases.supplierId],
    }),
    foreignKey({
      name: "devices_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    // `is true` matters: with a null in it the bare condition would be unknown, and a check passes on unknown.
    check(
      "devices_source_ck",
      sql`((${table.source} = 'purchase' and ${table.purchaseId} is not null and ${table.openingBatchId} is null and ${table.supplierId} is not null) or (${table.source} = 'opening_stock' and ${table.openingBatchId} is not null and ${table.purchaseId} is null)) is true`,
    ),
    check("devices_cost_ck", sql`${table.costMinor} > 0 and ${table.costMinor} <= 1000000000`),
    check(
      "devices_target_price_ck",
      sql`${table.targetPriceMinor} > 0 and ${table.targetPriceMinor} <= 1000000000`,
    ),
    check(
      "devices_status_ck",
      sql`${table.status} in ('in_stock', 'sold', 'quarantined', 'written_off', 'returned_to_supplier', 'voided')`,
    ),
    check("devices_condition_ck", sql`${table.condition} = 'new'`),
    index("devices_status_variant_idx").on(table.status, table.variantId),
    index("devices_variant_id_idx").on(table.variantId),
    index("devices_supplier_status_idx").on(table.supplierId, table.status),
    index("devices_acquired_in_stock_idx")
      .on(table.acquiredOn)
      .where(sql`${table.status} = 'in_stock'`),
    index("devices_purchase_id_idx").on(table.purchaseId),
    index("devices_opening_batch_id_idx").on(table.openingBatchId),
  ],
);

/**
 * The IMEIs of a phone. A row is never deleted; it is released when its purchase is voided or the
 * Owner corrects a mistyped number, and the number is then free to be recorded again.
 */
export const deviceImeis = pgTable(
  "device_imeis",
  {
    id: id(),
    deviceId: uuid("device_id").notNull(),
    slot: smallint("slot").notNull(),
    imei: text("imei").notNull(),
    releasedAt: instant("released_at"),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "device_imeis_device_id_fk",
      columns: [table.deviceId],
      foreignColumns: [devices.id],
    }),
    check("device_imeis_slot_ck", sql`${table.slot} in (1, 2)`),
    check("device_imeis_imei_ck", sql`${table.imei} ~ '^[0-9]{15}$'`),
    // One index covers both slots: an IMEI is unique across every phone, among rows in force.
    uniqueIndex("device_imeis_imei_uq")
      .on(table.imei)
      .where(sql`${table.releasedAt} is null`),
    uniqueIndex("device_imeis_device_slot_uq")
      .on(table.deviceId, table.slot)
      .where(sql`${table.releasedAt} is null`),
  ],
);

/** The history of a phone. Append-only. Its order is `device_version`, assigned under the row lock. */
export const deviceEvents = pgTable(
  "device_events",
  {
    id: id(),
    deviceId: uuid("device_id").notNull(),
    deviceVersion: integer("device_version").notNull(),
    eventOn: date("event_on").notNull(),
    type: text("type").notNull(),
    // Null only for the two events that bring a phone into existence.
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    refType: text("ref_type").notNull(),
    // The document that caused the event. No foreign key: it points at one of several tables.
    refId: uuid("ref_id").notNull(),
    notes: text("notes").notNull().default(""),
    createdAt: createdAt(),
    createdBy: uuid("created_by").notNull(),
  },
  (table) => [
    unique("device_events_device_version_uq").on(table.deviceId, table.deviceVersion),
    foreignKey({
      name: "device_events_device_id_fk",
      columns: [table.deviceId],
      foreignColumns: [devices.id],
    }),
    foreignKey({
      name: "device_events_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    // The device life cycle (SRS §4) as a check: a move the life cycle forbids cannot be recorded,
    // even by a defective service. The same table of moves is `nextDeviceStatus` in @bt/domain, and
    // a test compares the two. `is true` makes a null in the condition a refusal, not a pass.
    check(
      "device_events_move_ck",
      sql`(
        (${table.type} in ('purchased', 'opening_stock') and ${table.fromStatus} is null and ${table.toStatus} = 'in_stock')
        or (${table.type} = 'sold' and ${table.fromStatus} = 'in_stock' and ${table.toStatus} = 'sold')
        or (${table.type} = 'sale_cancelled' and ${table.fromStatus} = 'sold' and ${table.toStatus} = 'in_stock')
        or (${table.type} = 'customer_return' and ${table.fromStatus} = 'sold' and ${table.toStatus} in ('quarantined', 'in_stock'))
        or (${table.type} = 'quarantined' and ${table.fromStatus} = 'in_stock' and ${table.toStatus} = 'quarantined')
        or (${table.type} = 'released' and ${table.fromStatus} = 'quarantined' and ${table.toStatus} = 'in_stock')
        or (${table.type} = 'written_off' and ${table.fromStatus} in ('in_stock', 'quarantined') and ${table.toStatus} = 'written_off')
        or (${table.type} = 'recovered' and ${table.fromStatus} = 'written_off' and ${table.toStatus} = 'quarantined')
        or (${table.type} = 'returned_to_supplier' and ${table.fromStatus} in ('in_stock', 'quarantined') and ${table.toStatus} = 'returned_to_supplier')
        or (${table.type} = 'return_voided' and ${table.fromStatus} in ('quarantined', 'in_stock') and ${table.toStatus} = 'sold')
        or (${table.type} in ('purchase_voided', 'opening_stock_voided') and ${table.fromStatus} = 'in_stock' and ${table.toStatus} = 'voided')
        or (${table.type} = 'supplier_return_voided' and ${table.fromStatus} = 'returned_to_supplier' and ${table.toStatus} in ('in_stock', 'quarantined'))
        or (${table.type} = 'corrected' and ${table.fromStatus} in ('in_stock', 'quarantined') and ${table.toStatus} = ${table.fromStatus})
      ) is true`,
    ),
    check(
      "device_events_ref_type_ck",
      sql`${table.refType} in ('purchase', 'import_batch', 'sale', 'customer_return', 'supplier_return', 'adjustment', 'sale_cancellation', 'correction')`,
    ),
    index("device_events_ref_idx").on(table.refType, table.refId),
    index("device_events_event_on_idx").on(table.eventOn),
  ],
);

/** A stock action on one phone: quarantine, release, write off or recover. */
export const stockAdjustments = pgTable(
  "stock_adjustments",
  {
    id: id(),
    adjustmentNo: text("adjustment_no").notNull(),
    deviceId: uuid("device_id").notNull(),
    adjustedOn: date("adjusted_on").notNull(),
    action: text("action").notNull(),
    fromStatus: text("from_status").notNull(),
    toStatus: text("to_status").notNull(),
    reason: text("reason").notNull(),
    // +cost for a write-off, −cost for a recover, otherwise 0.
    lossMinor: bigint("loss_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    createdAt: createdAt(),
    createdBy: uuid("created_by").notNull(),
  },
  (table) => [
    unique("stock_adjustments_adjustment_no_uq").on(table.adjustmentNo),
    foreignKey({
      name: "stock_adjustments_device_id_fk",
      columns: [table.deviceId],
      foreignColumns: [devices.id],
    }),
    foreignKey({
      name: "stock_adjustments_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    // The action fixes the statuses before and after and the sign of the loss.
    check(
      "stock_adjustments_action_ck",
      sql`(${table.action} = 'quarantine' and ${table.fromStatus} = 'in_stock' and ${table.toStatus} = 'quarantined' and ${table.lossMinor} = 0)
        or (${table.action} = 'release' and ${table.fromStatus} = 'quarantined' and ${table.toStatus} = 'in_stock' and ${table.lossMinor} = 0)
        or (${table.action} = 'write_off' and ${table.fromStatus} in ('in_stock', 'quarantined') and ${table.toStatus} = 'written_off' and ${table.lossMinor} > 0)
        or (${table.action} = 'recover' and ${table.fromStatus} = 'written_off' and ${table.toStatus} = 'quarantined' and ${table.lossMinor} < 0)`,
    ),
    check("stock_adjustments_reason_ck", sql`btrim(${table.reason}) <> ''`),
    index("stock_adjustments_device_id_idx").on(table.deviceId),
    index("stock_adjustments_adjusted_on_idx").on(table.adjustedOn),
  ],
);

/** A stock count session. It never changes a phone's status. */
export const stockVerifications = pgTable(
  "stock_verifications",
  {
    id: id(),
    verificationNo: text("verification_no").notNull(),
    startedAt: instant("started_at").notNull(),
    closedAt: instant("closed_at"),
    // The five counts are null while the session is open and all set when it is closed.
    expectedCount: integer("expected_count"),
    matchedCount: integer("matched_count"),
    missingCount: integer("missing_count"),
    unexpectedCount: integer("unexpected_count"),
    // Phones that had any event after the count started: reported, not counted as missing.
    changedCount: integer("changed_count"),
    notes: text("notes").notNull().default(""),
    createdAt: createdAt(),
    createdBy: uuid("created_by").notNull(),
  },
  (table) => [
    unique("stock_verifications_verification_no_uq").on(table.verificationNo),
    foreignKey({
      name: "stock_verifications_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    check(
      "stock_verifications_counts_ck",
      sql`num_nulls(${table.expectedCount}, ${table.matchedCount}, ${table.missingCount}, ${table.unexpectedCount}, ${table.changedCount}) = case when ${table.closedAt} is null then 5 else 0 end`,
    ),
  ],
);

export const stockVerificationScans = pgTable(
  "stock_verification_scans",
  {
    id: id(),
    verificationId: uuid("verification_id").notNull(),
    // As scanned; for a `missing` row, the phone's IMEI 1.
    imei: text("imei").notNull(),
    // Null only for an IMEI the system has never recorded.
    deviceId: uuid("device_id"),
    result: text("result").notNull(),
    deviceStatus: text("device_status"),
    createdAt: createdAt(),
  },
  (table) => [
    unique("stock_verification_scans_verification_imei_uq").on(table.verificationId, table.imei),
    foreignKey({
      name: "stock_verification_scans_verification_id_fk",
      columns: [table.verificationId],
      foreignColumns: [stockVerifications.id],
    }),
    foreignKey({
      name: "stock_verification_scans_device_id_fk",
      columns: [table.deviceId],
      foreignColumns: [devices.id],
    }),
    check(
      "stock_verification_scans_result_ck",
      sql`${table.result} in ('matched', 'unexpected', 'not_registered', 'changed', 'missing')`,
    ),
    index("stock_verification_scans_device_id_idx").on(table.deviceId),
  ],
);
