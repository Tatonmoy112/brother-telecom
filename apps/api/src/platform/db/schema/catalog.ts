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

// Brands, models and variants (docs/06-database-design.md §4.4). Owned by the `catalog` module.

export const brands = pgTable(
  "brands",
  {
    id: id(),
    name: text("name").notNull(),
    createdAt: createdAt(),
    createdBy: uuid("created_by"),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    version: integer("version").notNull().default(1),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [
    uniqueIndex("brands_name_uq").on(sql`lower(btrim(${table.name}))`),
    foreignKey({
      name: "brands_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "brands_updated_by_fk",
      columns: [table.updatedBy],
      foreignColumns: [users.id],
    }),
  ],
);

export const models = pgTable(
  "models",
  {
    id: id(),
    brandId: uuid("brand_id").notNull(),
    name: text("name").notNull(),
    notes: text("notes").notNull().default(""),
    imageFileId: uuid("image_file_id"),
    createdAt: createdAt(),
    createdBy: uuid("created_by"),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    version: integer("version").notNull().default(1),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [
    foreignKey({
      name: "models_brand_id_fk",
      columns: [table.brandId],
      foreignColumns: [brands.id],
    }),
    foreignKey({
      name: "models_image_file_id_fk",
      columns: [table.imageFileId],
      foreignColumns: [files.id],
    }),
    uniqueIndex("models_brand_name_uq").on(table.brandId, sql`lower(btrim(${table.name}))`),
    foreignKey({
      name: "models_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "models_updated_by_fk",
      columns: [table.updatedBy],
      foreignColumns: [users.id],
    }),
  ],
);

/** One sellable combination of a model: ROM, RAM, colour and optional region. */
export const variants = pgTable(
  "variants",
  {
    id: id(),
    modelId: uuid("model_id").notNull(),
    storage: text("storage").notNull(),
    ram: text("ram").notNull(),
    color: text("color").notNull(),
    // Empty means "not specified". It is a value like any other, so it cannot repeat.
    region: text("region").notNull().default(""),
    code: text("code"),
    suggestedPriceMinor: bigint("suggested_price_minor", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    createdAt: createdAt(),
    createdBy: uuid("created_by"),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
    version: integer("version").notNull().default(1),
    isActive: boolean("is_active").notNull().default(true),
  },
  (table) => [
    foreignKey({
      name: "variants_model_id_fk",
      columns: [table.modelId],
      foreignColumns: [models.id],
    }),
    check(
      "variants_trimmed_ck",
      sql`${table.storage} = btrim(${table.storage}) and ${table.ram} = btrim(${table.ram}) and ${table.color} = btrim(${table.color}) and ${table.region} = btrim(${table.region})`,
    ),
    check("variants_suggested_price_ck", sql`${table.suggestedPriceMinor} >= 0`),
    uniqueIndex("variants_combination_uq").on(
      table.modelId,
      sql`lower(${table.storage})`,
      sql`lower(${table.ram})`,
      sql`lower(${table.color})`,
      sql`lower(${table.region})`,
    ),
    uniqueIndex("variants_code_uq")
      .on(sql`lower(${table.code})`)
      .where(sql`${table.code} is not null`),
    foreignKey({
      name: "variants_created_by_fk",
      columns: [table.createdBy],
      foreignColumns: [users.id],
    }),
    foreignKey({
      name: "variants_updated_by_fk",
      columns: [table.updatedBy],
      foreignColumns: [users.id],
    }),
  ],
);
