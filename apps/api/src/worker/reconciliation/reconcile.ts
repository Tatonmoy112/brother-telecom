import type { Tx } from "../../platform/db/database.js";

import { ASSERTIONS } from "./assertions/index.js";

// The nightly integrity check (docs/06-database-design.md §6, docs/08-lld.md §9). The database
// refuses most wrong data by constraint; these checks cover what a constraint cannot say.

export type Reconciliation = {
  /** How many statements were run. */
  readonly checked: number;
  /** For each check that found something wrong: how many rows. Empty when all is well. */
  readonly failed: Readonly<Record<string, number>>;
  /** The same by clause, for a check that has several. */
  readonly clauses: Readonly<Record<string, number>>;
};

type CountRow = { violations: bigint | number | string } & Record<string, unknown>;

/**
 * Runs every check and reports IDs and counts. It reads only, and returns no row contents: the
 * result is stored in `job_runs.detail` and sent in an alert.
 */
export const reconcile = async (tx: Tx): Promise<Reconciliation> => {
  const failed: Record<string, number> = {};
  const clauses: Record<string, number> = {};

  for (const assertion of ASSERTIONS) {
    const result = await tx.execute<CountRow>(assertion.violations);
    const violations = Number(result.rows[0]?.violations ?? 0);
    if (violations > 0) {
      clauses[assertion.clause] = violations;
      failed[assertion.id] = (failed[assertion.id] ?? 0) + violations;
    }
  }
  return { checked: ASSERTIONS.length, failed, clauses };
};
