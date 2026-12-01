import { defineConfig } from "drizzle-kit";

// Generates SQL migrations from the table definitions. `generate` needs no database.
// `push` is never used: every change reaches a database as a reviewed, committed migration
// (docs/06-database-design.md §8).
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/platform/db/schema/index.ts",
  out: "./drizzle",
  migrations: { schema: "public" },
});
