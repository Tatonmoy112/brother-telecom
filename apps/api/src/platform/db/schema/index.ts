// The database schema as Drizzle table definitions (docs/06-database-design.md §4).
// drizzle-kit generates the SQL migrations from these files. What it cannot express (triggers,
// sequences, trigram indexes, grants, seed rows) is in the hand-written migrations beside them in
// apps/api/drizzle.

export * from "./access.js";
export * from "./settings.js";
export * from "./system.js";
export * from "./parties.js";
export * from "./catalog.js";
export * from "./purchases.js";
export * from "./inventory.js";
export * from "./purchasing.js";
export * from "./sale-approvals.js";
export * from "./sales.js";
export * from "./sale-cancellations.js";
export * from "./payments.js";
