import { ERROR_CATALOGUE } from "@bt/contracts";
import { describe, expect, it } from "vitest";

import { UNIQUE_CONSTRAINT_CODES } from "../../src/platform/errors/unique-constraints.js";
import { app } from "../support/database.js";

// The table of document 08 §1.5 names constraints of the database. If a migration renames one, the
// API would silently start answering 500 for a duplicate: this test fails first.

const uniqueNamesInDatabase = async (): Promise<ReadonlySet<string>> => {
  const result = await app.query<{ name: string }>(
    `select c.relname as name
       from pg_index i
       join pg_class c on c.oid = i.indexrelid
       join pg_namespace n on n.oid = c.relnamespace
      where i.indisunique and n.nspname = 'public'`,
  );
  return new Set(result.rows.map((row) => row.name));
};

describe("the unique-constraint table", () => {
  it("names only unique constraints and indexes that exist in the migrated database", async () => {
    const real = await uniqueNamesInDatabase();
    const missing = Object.keys(UNIQUE_CONSTRAINT_CODES).filter((name) => !real.has(name));

    expect(missing).toEqual([]);
  });

  it("answers each with a code of the catalogue that is not a server failure", () => {
    for (const code of Object.values(UNIQUE_CONSTRAINT_CODES)) {
      expect(ERROR_CATALOGUE[code].status).toBeGreaterThanOrEqual(400);
      expect(ERROR_CATALOGUE[code].status).toBeLessThan(500);
    }
  });

  it("holds exactly the constraints of document 08 §1.5", () => {
    expect(UNIQUE_CONSTRAINT_CODES).toEqual({
      device_imeis_imei_uq: "IMEI_EXISTS",
      customers_phone_uq: "CUSTOMER_MOBILE_EXISTS",
      suppliers_phone_uq: "SUPPLIER_MOBILE_EXISTS",
      suppliers_name_uq: "SUPPLIER_NAME_EXISTS",
      purchases_supplier_bill_uq: "BILL_EXISTS",
      sales_invoice_no_uq: "INVOICE_NUMBER_IN_USE",
      sales_invoice_seq_uq: "INVOICE_NUMBER_IN_USE",
      sales_paper_invoice_uq: "PAPER_INVOICE_EXISTS",
      sale_lines_open_device_uq: "DEVICE_NOT_AVAILABLE",
      sales_approval_uq: "APPROVAL_INVALID",
      sales_exchange_of_return_uq: "LINE_NOT_RETURNABLE",
      supplier_returns_device_uq: "INVALID_DEVICE_STATE",
      customer_returns_sale_line_uq: "LINE_NOT_RETURNABLE",
      import_batches_imported_file_uq: "IMPORT_DUPLICATE",
      users_login_uq: "LOGIN_EXISTS",
      brands_name_uq: "BRAND_EXISTS",
      models_brand_name_uq: "MODEL_EXISTS",
      variants_combination_uq: "VARIANT_EXISTS",
      variants_code_uq: "VARIANT_CODE_EXISTS",
    });
  });
});
