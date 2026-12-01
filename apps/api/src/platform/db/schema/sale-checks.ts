import { sql } from "drizzle-orm";
import { check } from "drizzle-orm/pg-core";
import type { AnyPgColumn, CheckBuilder } from "drizzle-orm/pg-core";

// The check constraints of a sale header and of a customer return (docs/06-database-design.md
// §4.7), kept apart from the table definitions in sales.ts so that each file stays short enough to
// read in one go. Each function takes only the columns it reads.

type Columns<Name extends string> = Readonly<Record<Name, AnyPgColumn>>;

/** The money of a sale header. Tax is reserved: version 1 has none. */
export const saleMoneyChecks = (
  table: Columns<
    | "subtotalMinor"
    | "discountMinor"
    | "totalMinor"
    | "exchangeCreditMinor"
    | "exchangeOfReturnId"
    | "taxMinor"
  >,
): CheckBuilder[] => [
  check("sales_subtotal_ck", sql`${table.subtotalMinor} > 0`),
  check(
    "sales_discount_ck",
    sql`${table.discountMinor} >= 0 and ${table.discountMinor} < ${table.subtotalMinor}`,
  ),
  check(
    "sales_total_ck",
    sql`${table.totalMinor} = ${table.subtotalMinor} - ${table.discountMinor}`,
  ),
  check(
    "sales_exchange_credit_ck",
    sql`${table.exchangeCreditMinor} >= 0 and ${table.exchangeCreditMinor} <= ${table.totalMinor}`,
  ),
  check(
    "sales_exchange_return_ck",
    sql`${table.exchangeCreditMinor} = 0 or ${table.exchangeOfReturnId} is not null`,
  ),
  check("sales_tax_ck", sql`${table.taxMinor} = 0`),
];

/** The invoice number, and the three outage columns that are set together or not at all. */
export const saleNumberChecks = (
  table: Columns<
    | "invoiceNo"
    | "invoicePrefix"
    | "invoiceSeq"
    | "paperInvoiceNo"
    | "outageReason"
    | "paperDate"
    | "soldOn"
  >,
): CheckBuilder[] => [
  // Five digits is the least width, not the most: a fixed lpad(…, 5) would cut 100000 to 10000.
  check(
    "sales_invoice_no_ck",
    sql`${table.invoiceNo} = ${table.invoicePrefix} || '-' || lpad(${table.invoiceSeq}::text, greatest(5, length(${table.invoiceSeq}::text)), '0')`,
  ),
  check(
    "sales_outage_ck",
    sql`(${table.paperInvoiceNo} is null) = (${table.outageReason} is null) and (${table.paperInvoiceNo} is null) = (${table.paperDate} is null)`,
  ),
  check(
    "sales_paper_date_ck",
    sql`${table.paperDate} is null or ${table.paperDate} <= ${table.soldOn}`,
  ),
];

/** What a customer return says about the phone and its value. */
export const returnChecks = (
  table: Columns<
    | "verifiedImeiSlot"
    | "valueMinor"
    | "lineAmountMinor"
    | "settlement"
    | "condition"
    | "restocked"
    | "reason"
  >,
): CheckBuilder[] => [
  check("customer_returns_verified_imei_slot_ck", sql`${table.verifiedImeiSlot} in (1, 2)`),
  check(
    "customer_returns_value_ck",
    sql`${table.valueMinor} >= 0 and ${table.valueMinor} <= ${table.lineAmountMinor}`,
  ),
  check("customer_returns_settlement_ck", sql`${table.settlement} in ('refund', 'exchange')`),
  check("customer_returns_condition_ck", sql`${table.condition} in ('good', 'faulty', 'damaged')`),
  // Only a phone in good condition may go straight back on the shelf.
  check(
    "customer_returns_restocked_ck",
    sql`not ${table.restocked} or ${table.condition} = 'good'`,
  ),
  check("customer_returns_reason_ck", sql`btrim(${table.reason}) <> ''`),
];
