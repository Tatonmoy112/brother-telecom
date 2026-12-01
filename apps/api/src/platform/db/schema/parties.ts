import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  integer,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./access.js";
import { citext, createdAt, id, instant } from "./columns.js";

// Suppliers and customers (docs/06-database-design.md §4.3). Owned by the `parties` module.
// Master tables: edited with a version check, deactivated, never deleted.
// A stored mobile number is always the normalised form: 01, an operator digit, eight more digits.

export const suppliers = pgTable(
  "suppliers",
  {
    id: id(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    contactPerson: text("contact_person").notNull().default(""),
    phone: text("phone").notNull(),
    address: text("address").notNull(),
    notes: text("notes").notNull().default(""),
    createdAt: createdAt(),
    createdBy: uuid("created_by"),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    version: integer("version").notNull().default(1),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [
    unique("suppliers_code_uq").on(table.code),
    unique("suppliers_phone_uq").on(table.phone),
    check("suppliers_phone_ck", sql`${table.phone} ~ '^01[3-9][0-9]{8}$'`),
    check("suppliers_address_ck", sql`btrim(${table.address}) <> ''`),
    // The opening-stock import finds a supplier by name, so a name is one supplier (C-33).
    uniqueIndex("suppliers_name_uq").on(sql`lower(btrim(${table.name}))`),
    foreignKey({
      name: "suppliers_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "suppliers_updated_by_fk",
      columns: [table.updatedBy],
      foreignColumns: [users.id],
    }),
  ],
);

export const customers = pgTable(
  "customers",
  {
    id: id(),
    code: text("code").notNull(),
    // Names may repeat; the mobile number is what identifies a customer.
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    email: citext("email"),
    // Empty only when the record is redacted.
    address: text("address").notNull(),
    notes: text("notes").notNull().default(""),
    redactedAt: instant("redacted_at"),
    redactionReason: text("redaction_reason"),
    createdAt: createdAt(),
    createdBy: uuid("created_by"),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    version: integer("version").notNull().default(1),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [
    unique("customers_code_uq").on(table.code),
    unique("customers_phone_uq").on(table.phone),
    check("customers_phone_ck", sql`${table.phone} ~ '^01[3-9][0-9]{8}$'`),
    check(
      "customers_address_ck",
      sql`btrim(${table.address}) <> '' or ${table.redactedAt} is not null`,
    ),
    // A redacted record is inactive, has no email and no notes, and says why.
    check(
      "customers_redaction_ck",
      sql`${table.redactedAt} is null or (not ${table.isActive} and ${table.email} is null and ${table.notes} = '' and btrim(coalesce(${table.redactionReason}, '')) <> '')`,
    ),
    foreignKey({
      name: "customers_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "customers_updated_by_fk",
      columns: [table.updatedBy],
      foreignColumns: [users.id],
    }),
  ],
);
