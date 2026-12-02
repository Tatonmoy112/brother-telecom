import { lt } from "drizzle-orm";

import type { Clock } from "../clock/clock.js";
import { subtractDays } from "../clock/shop-time.js";
import type { Database } from "../db/database.js";
import { idempotencyKeys } from "../db/schema/index.js";

/**
 * Deletes idempotency keys older than the retention period (docs/08-lld.md §9) and returns how
 * many. A key that old can no longer be a retry of anything: the web application reuses a key only
 * while its form is open. The records the commands created are not touched.
 */
export const purgeIdempotencyKeys = async (
  database: Database,
  clock: Clock,
  retentionDays: number,
): Promise<number> => {
  if (!Number.isInteger(retentionDays) || retentionDays < 1) {
    throw new RangeError("The retention period is a whole number of days, at least one.");
  }
  const cutoff = subtractDays(clock.now(), retentionDays);
  const result = await database.transaction(
    (tx) => tx.delete(idempotencyKeys).where(lt(idempotencyKeys.createdAt, cutoff)),
    { timeouts: "job" },
  );
  return result.rowCount ?? 0;
};
