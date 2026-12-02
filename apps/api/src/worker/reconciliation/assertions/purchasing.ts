import { sql } from "drizzle-orm";

import type { Assertion } from "./assertion.js";

/** R-01: what a purchase or an opening-stock batch says it holds is what its phones add up to. */
export const PURCHASING_ASSERTIONS: readonly Assertion[] = [
  {
    id: "R-01",
    clause: "R-01.purchase-rates",
    rule: "For every purchase that is not voided, the rates of its lines add up to its subtotal.",
    violations: sql`
      SELECT count(*) AS violations
        FROM purchases p
       WHERE p.voided_at IS NULL
         AND p.subtotal_minor <> (SELECT coalesce(sum(l.rate_minor), 0)
                                    FROM purchase_lines l WHERE l.purchase_id = p.id)`,
  },
  {
    id: "R-01",
    clause: "R-01.purchase-costs",
    rule: "For every purchase that is not voided, the costs of its phones add up to its total.",
    violations: sql`
      SELECT count(*) AS violations
        FROM purchases p
       WHERE p.voided_at IS NULL
         AND p.total_minor <> (SELECT coalesce(sum(d.cost_minor), 0)
                                 FROM devices d WHERE d.purchase_id = p.id)`,
  },
  {
    id: "R-01",
    clause: "R-01.opening-costs",
    rule: "For every imported opening-stock batch, the costs of its phones add up to its total cost.",
    violations: sql`
      SELECT count(*) AS violations
        FROM import_batches b
       WHERE b.kind = 'opening_stock' AND b.status = 'imported'
         AND b.total_cost_minor IS DISTINCT FROM
             (SELECT coalesce(sum(d.cost_minor), 0) FROM devices d WHERE d.opening_batch_id = b.id)`,
  },
  {
    id: "R-01",
    clause: "R-01.opening-count",
    rule: "For every imported opening-stock batch, the number of its phones is its success count.",
    violations: sql`
      SELECT count(*) AS violations
        FROM import_batches b
       WHERE b.kind = 'opening_stock' AND b.status = 'imported'
         AND b.success_count <> (SELECT count(*) FROM devices d WHERE d.opening_batch_id = b.id)`,
  },
];
