import type { ErrorCode } from "@bt/contracts";

/**
 * What to tell the user when the database refuses a duplicate (docs/08-lld.md §1.5).
 *
 * These constraints are the last line behind a check the service makes first; two requests at the
 * same moment can both pass that check, and then the constraint decides. A unique constraint that
 * is not listed here is answered as a defect. The names are checked against the migrated database
 * by `test/platform/unique-constraints.test.ts`.
 */
export const UNIQUE_CONSTRAINT_CODES = {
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
} as const satisfies Record<string, ErrorCode>;

/** The code for a unique constraint, or `undefined` when the constraint is not a known one. */
export const codeForUniqueConstraint = (constraint: string | undefined): ErrorCode | undefined =>
  constraint !== undefined && Object.hasOwn(UNIQUE_CONSTRAINT_CODES, constraint)
    ? UNIQUE_CONSTRAINT_CODES[constraint as keyof typeof UNIQUE_CONSTRAINT_CODES]
    : undefined;
