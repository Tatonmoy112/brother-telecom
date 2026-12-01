import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./access.js";
import { createdAt, id, instant } from "./columns.js";
import { files } from "./system.js";

// Settings and numbering (docs/06-database-design.md §4.2).

/** The shop's settings: exactly one row. */
export const businessSettings = pgTable(
  "business_settings",
  {
    // A boolean key that must be true: a second row is impossible.
    id: boolean("id").primaryKey(),
    name: text("name").notNull(),
    address: text("address").notNull().default(""),
    phone: text("phone").notNull().default(""),
    logoFileId: uuid("logo_file_id"),
    currency: text("currency").notNull(),
    timezone: text("timezone").notNull(),
    warrantyText: text("warranty_text").notNull(),
    termsText: text("terms_text").notNull(),
    lowStockThreshold: integer("low_stock_threshold").notNull().default(3),
    staffPriceLimitPercent: integer("staff_price_limit_percent").notNull().default(0),
    // Three columns, not an array: an array element can be null and slip past a comparison check.
    agingDays1: integer("aging_days_1").notNull().default(30),
    agingDays2: integer("aging_days_2").notNull().default(60),
    agingDays3: integer("aging_days_3").notNull().default(90),
    version: integer("version").notNull().default(1),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
  },
  (table) => [
    check("business_settings_single_row_ck", sql`${table.id}`),
    foreignKey({
      name: "business_settings_logo_file_id_fk",
      columns: [table.logoFileId],
      foreignColumns: [files.id],
    }),
    foreignKey({
      name: "business_settings_updated_by_fk",
      columns: [table.updatedBy],
      foreignColumns: [users.id],
    }),
    check("business_settings_currency_ck", sql`${table.currency} = 'BDT'`),
    check("business_settings_timezone_ck", sql`${table.timezone} = 'Asia/Dhaka'`),
    check("business_settings_low_stock_ck", sql`${table.lowStockThreshold} >= 0`),
    check(
      "business_settings_price_limit_ck",
      sql`${table.staffPriceLimitPercent} between 0 and 100`,
    ),
    check(
      "business_settings_aging_ck",
      sql`0 < ${table.agingDays1} and ${table.agingDays1} < ${table.agingDays2} and ${table.agingDays2} < ${table.agingDays3}`,
    ),
  ],
);

/**
 * The gapless invoice counter: one row. Its row lock is what makes invoice numbers gapless.
 * Every other display code comes from a sequence, created in the hand-written migration.
 */
export const documentCounters = pgTable(
  "document_counters",
  {
    key: text("key").primaryKey(),
    prefix: text("prefix").notNull(),
    nextValue: bigint("next_value", { mode: "bigint" }).notNull(),
    // A minimum width: number 100000 is printed in full.
    padWidth: integer("pad_width").notNull(),
  },
  (table) => [
    check("document_counters_key_ck", sql`${table.key} = 'invoice'`),
    check("document_counters_prefix_ck", sql`${table.prefix} ~ '^[A-Z0-9-]{1,10}$'`),
    check("document_counters_next_value_ck", sql`${table.nextValue} > 0`),
  ],
);

/** The suggestion lists for ROM, RAM, colour and region. Replaced as a whole list. */
export const attributeValues = pgTable(
  "attribute_values",
  {
    id: id(),
    list: text("list").notNull(),
    value: text("value").notNull(),
    sortOrder: integer("sort_order").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    check("attribute_values_list_ck", sql`${table.list} in ('storage', 'ram', 'color', 'region')`),
    check(
      "attribute_values_value_ck",
      sql`${table.value} = btrim(${table.value}) and ${table.value} <> ''`,
    ),
    uniqueIndex("attribute_values_list_value_uq").on(table.list, sql`lower(${table.value})`),
  ],
);
