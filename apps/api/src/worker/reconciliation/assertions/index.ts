import type { Assertion } from "./assertion.js";
import { INVENTORY_ASSERTIONS } from "./inventory.js";
import { PAYMENT_ASSERTIONS } from "./payments.js";
import { PURCHASING_ASSERTIONS } from "./purchasing.js";
import { SALES_ASSERTIONS } from "./sales.js";
import { VOID_ASSERTIONS } from "./voids.js";

/**
 * Every reconciliation check the nightly job runs, in the order of document 06 §6. R-12 (the
 * audit digest) is not here: it is compared off the server (docs/11-deployment-operations.md §5.4).
 */
export const ASSERTIONS: readonly Assertion[] = [
  ...PURCHASING_ASSERTIONS,
  ...SALES_ASSERTIONS,
  ...PAYMENT_ASSERTIONS,
  ...INVENTORY_ASSERTIONS,
  ...VOID_ASSERTIONS,
].sort((left, right) => (left.clause < right.clause ? -1 : 1));
