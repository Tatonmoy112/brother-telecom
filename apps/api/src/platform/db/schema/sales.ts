import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { users } from "./access.js";
import { createdAt, id, instant } from "./columns.js";
import { devices } from "./inventory.js";
import { customers } from "./parties.js";
import { saleApprovals } from "./sale-approvals.js";
import { returnChecks, saleMoneyChecks, saleNumberChecks } from "./sale-checks.js";
import { files } from "./system.js";

// Sales, their lines and their returns (docs/06-database-design.md §4.7). Owned by the `sales`
// module. A confirmed sale is never edited: its status changes, its lines are closed, and anything
// else is a new document (a return, a cancellation, a replacement sale).

// A sale can replace a returned phone, and a return belongs to a sale: the two tables refer to each
// other. The function is called only when the tables are read, so it can name the later one.
const returnId = (): AnyPgColumn => customerReturns.id;

export const sales = pgTable(
  "sales",
  {
    id: id(),
    // The counter's prefix and value at the time of sale, and the number printed from them.
    invoicePrefix: text("invoice_prefix").notNull(),
    invoiceSeq: bigint("invoice_seq", { mode: "bigint" }).notNull(),
    invoiceNo: text("invoice_no").notNull(),
    soldOn: date("sold_on").notNull(),
    soldBy: uuid("sold_by").notNull(),
    customerId: uuid("customer_id").notNull(),
    // The customer and the business as they were on the day: an invoice never changes afterwards.
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone").notNull(),
    customerAddress: text("customer_address").notNull(),
    customerEmail: text("customer_email"),
    businessSnapshot: jsonb("business_snapshot").notNull(),
    logoFileId: uuid("logo_file_id"),
    subtotalMinor: bigint("subtotal_minor", { mode: "bigint" }).notNull(),
    discountMinor: bigint("discount_minor", { mode: "bigint" }).notNull(),
    totalMinor: bigint("total_minor", { mode: "bigint" }).notNull(),
    status: text("status").notNull(),
    // Set on the replacement sale of an exchange. The link stays when the return is voided.
    exchangeOfReturnId: uuid("exchange_of_return_id"),
    // The part of the return value set against this sale instead of paid in Cash.
    exchangeCreditMinor: bigint("exchange_credit_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    // Null when the seller was an Owner. Stored because the limit and a user's role can change later.
    staffLimitPercent: smallint("staff_limit_percent"),
    approvalId: uuid("approval_id"),
    // The three outage columns are set together, for a sale first written in the paper book.
    paperInvoiceNo: text("paper_invoice_no"),
    outageReason: text("outage_reason"),
    paperDate: date("paper_date"),
    // Reserved: version 1 has no credit sales and no tax.
    dueDate: date("due_date"),
    taxMinor: bigint("tax_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    createdBy: uuid("created_by").notNull(),
  },
  (table) => [
    unique("sales_invoice_seq_uq").on(table.invoicePrefix, table.invoiceSeq),
    unique("sales_invoice_no_uq").on(table.invoiceNo),
    foreignKey({ name: "sales_sold_by_fk", columns: [table.soldBy], foreignColumns: [users.id] }),
    foreignKey({
      name: "sales_customer_id_fk",
      columns: [table.customerId],
      foreignColumns: [customers.id],
    }),
    foreignKey({
      name: "sales_logo_file_id_fk",
      columns: [table.logoFileId],
      foreignColumns: [files.id],
    }),
    foreignKey({
      name: "sales_exchange_of_return_id_fk",
      columns: [table.exchangeOfReturnId],
      foreignColumns: [returnId()],
    }),
    foreignKey({
      name: "sales_approval_id_fk",
      columns: [table.approvalId],
      foreignColumns: [saleApprovals.id],
    }),
    foreignKey({
      name: "sales_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    ...saleMoneyChecks(table),
    ...saleNumberChecks(table),
    check(
      "sales_status_ck",
      sql`${table.status} in ('completed', 'partially_returned', 'returned', 'cancelled')`,
    ),
    check(
      "sales_staff_limit_ck",
      sql`${table.staffLimitPercent} is null or ${table.staffLimitPercent} between 0 and 100`,
    ),
    check("sales_due_date_ck", sql`${table.dueDate} is null`),
    // A return has at most one replacement sale, and an approval serves one sale.
    uniqueIndex("sales_exchange_of_return_uq")
      .on(table.exchangeOfReturnId)
      .where(sql`${table.exchangeOfReturnId} is not null`),
    uniqueIndex("sales_approval_uq")
      .on(table.approvalId)
      .where(sql`${table.approvalId} is not null`),
    // A page of the paper book is entered once. This is also how a paper invoice finds its sale.
    uniqueIndex("sales_paper_invoice_uq")
      .on(sql`lower(btrim(${table.paperInvoiceNo}))`)
      .where(sql`${table.paperInvoiceNo} is not null`),
    index("sales_sold_on_idx").on(table.soldOn),
    // For the "own sales" row rule of staff (docs/09-security.md §3.4).
    index("sales_sold_by_sold_on_idx").on(table.soldBy, table.soldOn),
    index("sales_customer_sold_on_idx").on(table.customerId, table.soldOn),
    index("sales_status_sold_on_idx").on(table.status, table.soldOn),
  ],
);

/** One phone on a sale, with what was true of it on the day. */
export const saleLines = pgTable(
  "sale_lines",
  {
    id: id(),
    saleId: uuid("sale_id").notNull(),
    lineNo: integer("line_no").notNull(),
    deviceId: uuid("device_id").notNull(),
    priceMinor: bigint("price_minor", { mode: "bigint" }).notNull(),
    discountMinor: bigint("discount_minor", { mode: "bigint" }).notNull(),
    // Computed, so it cannot disagree with the price and the discount.
    amountMinor: bigint("amount_minor", { mode: "bigint" })
      .notNull()
      .generatedAlwaysAs(sql`price_minor - discount_minor`),
    costMinor: bigint("cost_minor", { mode: "bigint" }).notNull(),
    targetPriceMinor: bigint("target_price_minor", { mode: "bigint" }).notNull(),
    description: text("description").notNull(),
    imei1: text("imei1").notNull(),
    warrantyText: text("warranty_text").notNull(),
    // Set when the line is returned or its sale cancelled; cleared when that return is voided.
    closedAt: instant("closed_at"),
    closedReason: text("closed_reason"),
    createdAt: createdAt(),
  },
  (table) => [
    unique("sale_lines_sale_line_uq").on(table.saleId, table.lineNo),
    unique("sale_lines_sale_device_uq").on(table.saleId, table.deviceId),
    // The target of the customer-return foreign key: what a return copies cannot differ from its line.
    unique("sale_lines_return_target_uq").on(
      table.id,
      table.saleId,
      table.deviceId,
      table.amountMinor,
    ),
    foreignKey({
      name: "sale_lines_sale_id_fk",
      columns: [table.saleId],
      foreignColumns: [sales.id],
    }),
    foreignKey({
      name: "sale_lines_device_id_fk",
      columns: [table.deviceId],
      foreignColumns: [devices.id],
    }),
    // 1000000000 poisha is the most a single money field may hold (SRS FR-GEN-018).
    check(
      "sale_lines_price_ck",
      sql`${table.priceMinor} > 0 and ${table.priceMinor} <= 1000000000`,
    ),
    check(
      "sale_lines_discount_ck",
      sql`${table.discountMinor} >= 0 and ${table.discountMinor} <= ${table.priceMinor}`,
    ),
    check("sale_lines_cost_ck", sql`${table.costMinor} > 0 and ${table.costMinor} <= 1000000000`),
    check(
      "sale_lines_target_price_ck",
      sql`${table.targetPriceMinor} > 0 and ${table.targetPriceMinor} <= 1000000000`,
    ),
    check("sale_lines_imei1_ck", sql`${table.imei1} ~ '^[0-9]{15}$'`),
    check(
      "sale_lines_closed_ck",
      sql`(${table.closedAt} is null) = (${table.closedReason} is null) and (${table.closedReason} is null or ${table.closedReason} in ('returned', 'cancelled'))`,
    ),
    // A phone can be on only one open line: the last line of defence against selling it twice.
    uniqueIndex("sale_lines_open_device_uq")
      .on(table.deviceId)
      .where(sql`${table.closedAt} is null`),
    index("sale_lines_device_id_idx").on(table.deviceId),
  ],
);

/** A sold phone that came back, for a refund or against a replacement sale. */
export const customerReturns = pgTable(
  "customer_returns",
  {
    id: id(),
    returnNo: text("return_no").notNull(),
    saleId: uuid("sale_id").notNull(),
    saleLineId: uuid("sale_line_id").notNull(),
    deviceId: uuid("device_id").notNull(),
    returnedOn: date("returned_on").notNull(),
    // Which of the phone's IMEIs was entered to confirm it.
    verifiedImeiSlot: smallint("verified_imei_slot").notNull(),
    // The agreed return value: paid out in Cash, or set against the replacement sale.
    valueMinor: bigint("value_minor", { mode: "bigint" }).notNull(),
    settlement: text("settlement").notNull(),
    condition: text("condition").notNull(),
    // True when the phone went straight back to In Stock.
    restocked: boolean("restocked").notNull(),
    lineAmountMinor: bigint("line_amount_minor", { mode: "bigint" }).notNull(),
    feeRetainedMinor: bigint("fee_retained_minor", { mode: "bigint" })
      .notNull()
      .generatedAlwaysAs(sql`line_amount_minor - value_minor`),
    reason: text("reason").notNull(),
    // A voided return stays as a row for history but counts in no figure.
    voidedAt: instant("voided_at"),
    voidedBy: uuid("voided_by"),
    voidReason: text("void_reason"),
    createdAt: createdAt(),
    createdBy: uuid("created_by").notNull(),
  },
  (table) => [
    unique("customer_returns_return_no_uq").on(table.returnNo),
    foreignKey({
      name: "customer_returns_sale_id_fk",
      columns: [table.saleId],
      foreignColumns: [sales.id],
    }),
    foreignKey({
      name: "customer_returns_device_id_fk",
      columns: [table.deviceId],
      foreignColumns: [devices.id],
    }),
    // The sale, the phone and the amount copied onto the return are the line's own.
    foreignKey({
      name: "customer_returns_line_fk",
      columns: [table.saleLineId, table.saleId, table.deviceId, table.lineAmountMinor],
      foreignColumns: [saleLines.id, saleLines.saleId, saleLines.deviceId, saleLines.amountMinor],
    }),
    foreignKey({
      name: "customer_returns_voided_by_fk",
      columns: [table.voidedBy],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "customer_returns_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    ...returnChecks(table),
    check(
      "customer_returns_void_ck",
      sql`(${table.voidedAt} is null) = (${table.voidedBy} is null) and (${table.voidedAt} is null) = (${table.voidReason} is null) and (${table.voidReason} is null or btrim(${table.voidReason}) <> '')`,
    ),
    // A line has at most one return in force; a voided one does not count.
    uniqueIndex("customer_returns_sale_line_uq")
      .on(table.saleLineId)
      .where(sql`${table.voidedAt} is null`),
    index("customer_returns_sale_id_idx").on(table.saleId),
    index("customer_returns_device_id_idx").on(table.deviceId),
    index("customer_returns_returned_on_idx").on(table.returnedOn),
  ],
);
