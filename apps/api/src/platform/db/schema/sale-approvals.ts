import { sql } from "drizzle-orm";
import { foreignKey, index, pgTable, uuid } from "drizzle-orm/pg-core";

import { users } from "./access.js";
import { bytea, createdAt, id, instant } from "./columns.js";

/**
 * The Owner's approval of one staff sale below the price limit (docs/06-database-design.md §4.7,
 * docs/09-security.md §3.6). Owned by the `sales` module.
 */
export const saleApprovals = pgTable(
  "sale_approvals",
  {
    id: id(),
    approvedBy: uuid("approved_by").notNull(),
    // The seller the approval was given to.
    requestedBy: uuid("requested_by").notNull(),
    // SHA-256 of the sale it applies to: customer, devices, prices, discount.
    requestHash: bytea("request_hash").notNull(),
    expiresAt: instant("expires_at").notNull(),
    // Set once, by `UPDATE … WHERE used_at IS NULL`, in the transaction that confirms the sale.
    usedAt: instant("used_at"),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "sale_approvals_approved_by_fk",
      columns: [table.approvedBy],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "sale_approvals_requested_by_fk",
      columns: [table.requestedBy],
      foreignColumns: [users.id],
    }),
    // For the purge of approvals that expired unused. Used approvals are kept.
    index("sale_approvals_expires_at_idx")
      .on(table.expiresAt)
      .where(sql`${table.usedAt} is null`),
  ],
);
