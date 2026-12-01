import { sql } from "drizzle-orm";
import { bigint, check, date, foreignKey, index, pgTable, text, uuid } from "drizzle-orm/pg-core";

import { users } from "./access.js";
import { createdAt } from "./columns.js";
import { sales } from "./sales.js";

/**
 * The cancellation of a whole sale (docs/06-database-design.md §4.7). One per sale, never changed:
 * its primary key is the sale. Owned by the `sales` module.
 */
export const saleCancellations = pgTable(
  "sale_cancellations",
  {
    saleId: uuid("sale_id").primaryKey(),
    cancelledOn: date("cancelled_on").notNull(),
    reason: text("reason").notNull(),
    // The Cash paid back: what the sale had collected.
    refundedMinor: bigint("refunded_minor", { mode: "bigint" }).notNull(),
    createdAt: createdAt(),
    createdBy: uuid("created_by").notNull(),
  },
  (table) => [
    foreignKey({
      name: "sale_cancellations_sale_id_fk",
      columns: [table.saleId],
      foreignColumns: [sales.id],
    }),
    foreignKey({
      name: "sale_cancellations_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    check("sale_cancellations_reason_ck", sql`btrim(${table.reason}) <> ''`),
    check("sale_cancellations_refunded_ck", sql`${table.refundedMinor} >= 0`),
    index("sale_cancellations_cancelled_on_idx").on(table.cancelledOn),
  ],
);
