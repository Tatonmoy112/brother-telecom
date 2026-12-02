import type { SQL } from "drizzle-orm";

/**
 * One reconciliation check, or one clause of a check that has several
 * (docs/06-database-design.md §6).
 */
export type Assertion = {
  /** The ID in document 06 §6, such as `R-05`. */
  readonly id: string;
  /** The ID and a short name for the clause, unique in the list: `R-05.open-lines`. */
  readonly clause: string;
  /** What must be true, in the words of document 06 §6. */
  readonly rule: string;
  /**
   * One statement that returns, as `violations`, how many rows break the rule. Zero means the
   * check passes. It takes no parameters and reads only: the same statement, with its `count(*)`
   * replaced by the columns wanted, is how a developer finds the rows.
   */
  readonly violations: SQL;
};
