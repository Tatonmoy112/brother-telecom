import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  foreignKey,
  index,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { AnyPgColumn, IndexBuilder } from "drizzle-orm/pg-core";

import { users } from "./access.js";
import { createdAt, id } from "./columns.js";
import { customers, suppliers } from "./parties.js";
import { purchases } from "./purchases.js";
import { supplierReturns } from "./purchasing.js";
import { saleCancellations } from "./sale-cancellations.js";
import { customerReturns, sales } from "./sales.js";

// Money in and out, and the document each payment is for (docs/06-database-design.md §4.8).
// Owned by the `payments` module. Both tables are append-only: a payment made in error is cancelled
// by a reversal of the same amount and date, never changed.

export const payments = pgTable(
  "payments",
  {
    id: id(),
    paymentNo: text("payment_no").notNull(),
    paidOn: date("paid_on").notNull(),
    direction: text("direction").notNull(),
    kind: text("kind").notNull(),
    // Exactly one of the two parties.
    customerId: uuid("customer_id"),
    supplierId: uuid("supplier_id"),
    // Every payment is Cash (C-23). Another method is allowed later by changing one constraint.
    method: text("method").notNull().default("cash"),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    notes: text("notes").notNull().default(""),
    createdAt: createdAt(),
    createdBy: uuid("created_by").notNull(),
  },
  (table) => [
    unique("payments_payment_no_uq").on(table.paymentNo),
    // The target of the allocation foreign key: an allocation copies the kind and the amount.
    unique("payments_id_kind_amount_uq").on(table.id, table.kind, table.amountMinor),
    foreignKey({
      name: "payments_customer_id_fk",
      columns: [table.customerId],
      foreignColumns: [customers.id],
    }),
    foreignKey({
      name: "payments_supplier_id_fk",
      columns: [table.supplierId],
      foreignColumns: [suppliers.id],
    }),
    foreignKey({
      name: "payments_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    check("payments_party_ck", sql`num_nonnulls(${table.customerId}, ${table.supplierId}) = 1`),
    // The kind fixes the direction the money moves. This is also the list of kinds.
    check(
      "payments_kind_direction_ck",
      sql`(${table.direction} = 'in' and ${table.kind} in ('sale_receipt', 'supplier_refund', 'customer_refund_reversal', 'purchase_payment_reversal'))
        or (${table.direction} = 'out' and ${table.kind} in ('customer_refund', 'purchase_payment', 'supplier_refund_reversal'))`,
    ),
    check(
      "payments_kind_party_ck",
      sql`(${table.kind} in ('sale_receipt', 'customer_refund', 'customer_refund_reversal') and ${table.customerId} is not null)
        or (${table.kind} in ('purchase_payment', 'purchase_payment_reversal', 'supplier_refund', 'supplier_refund_reversal') and ${table.supplierId} is not null)`,
    ),
    check("payments_method_ck", sql`${table.method} = 'cash'`),
    check("payments_amount_ck", sql`${table.amountMinor} > 0`),
    index("payments_paid_on_direction_idx").on(table.paidOn, table.direction),
    index("payments_customer_paid_on_idx").on(table.customerId, table.paidOn),
    index("payments_supplier_paid_on_idx").on(table.supplierId, table.paidOn),
  ],
);

/** One small index per document column of an allocation, over the rows that use that column. */
const documentIndex = (name: string, column: AnyPgColumn): IndexBuilder =>
  index(name)
    .on(column)
    .where(sql`${column} is not null`);

/**
 * The document a payment is for. In version 1 every payment has exactly one allocation, for its full
 * amount; the table exists so that part payments can be introduced later.
 */
export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: id(),
    paymentId: uuid("payment_id").notNull(),
    // Copies of the payment's kind and amount, held equal to it by the composite foreign key.
    paymentKind: text("payment_kind").notNull(),
    // Exactly one of the five documents.
    saleId: uuid("sale_id"),
    purchaseId: uuid("purchase_id"),
    customerReturnId: uuid("customer_return_id"),
    supplierReturnId: uuid("supplier_return_id"),
    saleCancellationId: uuid("sale_cancellation_id"),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    unique("payment_allocations_payment_uq").on(table.paymentId),
    foreignKey({
      name: "payment_allocations_payment_fk",
      columns: [table.paymentId, table.paymentKind, table.amountMinor],
      foreignColumns: [payments.id, payments.kind, payments.amountMinor],
    }),
    foreignKey({
      name: "payment_allocations_sale_id_fk",
      columns: [table.saleId],
      foreignColumns: [sales.id],
    }),
    foreignKey({
      name: "payment_allocations_purchase_id_fk",
      columns: [table.purchaseId],
      foreignColumns: [purchases.id],
    }),
    foreignKey({
      name: "payment_allocations_customer_return_id_fk",
      columns: [table.customerReturnId],
      foreignColumns: [customerReturns.id],
    }),
    foreignKey({
      name: "payment_allocations_supplier_return_id_fk",
      columns: [table.supplierReturnId],
      foreignColumns: [supplierReturns.id],
    }),
    foreignKey({
      name: "payment_allocations_sale_cancellation_id_fk",
      columns: [table.saleCancellationId],
      foreignColumns: [saleCancellations.saleId],
    }),
    check(
      "payment_allocations_one_target_ck",
      sql`num_nonnulls(${table.saleId}, ${table.purchaseId}, ${table.customerReturnId}, ${table.supplierReturnId}, ${table.saleCancellationId}) = 1`,
    ),
    // Each kind of payment is for one kind of document; only a customer refund has two.
    check(
      "payment_allocations_target_kind_ck",
      sql`(${table.paymentKind} = 'sale_receipt' and ${table.saleId} is not null)
        or (${table.paymentKind} = 'customer_refund' and (${table.customerReturnId} is not null or ${table.saleCancellationId} is not null))
        or (${table.paymentKind} = 'customer_refund_reversal' and ${table.customerReturnId} is not null)
        or (${table.paymentKind} in ('purchase_payment', 'purchase_payment_reversal') and ${table.purchaseId} is not null)
        or (${table.paymentKind} in ('supplier_refund', 'supplier_refund_reversal') and ${table.supplierReturnId} is not null)`,
    ),
    check("payment_allocations_amount_ck", sql`${table.amountMinor} > 0`),
    documentIndex("payment_allocations_sale_id_idx", table.saleId),
    documentIndex("payment_allocations_purchase_id_idx", table.purchaseId),
    documentIndex("payment_allocations_customer_return_id_idx", table.customerReturnId),
    documentIndex("payment_allocations_supplier_return_id_idx", table.supplierReturnId),
    documentIndex("payment_allocations_sale_cancellation_id_idx", table.saleCancellationId),
  ],
);
