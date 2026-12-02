import { sql } from "drizzle-orm";

import type { Assertion } from "./assertion.js";

/** R-02, R-06, R-08, R-10, R-13, R-14: a sale agrees with its lines, its number and its approval. */
export const SALES_ASSERTIONS: readonly Assertion[] = [
  {
    id: "R-02",
    clause: "R-02.prices",
    rule: "For every sale, the prices of its lines add up to its subtotal.",
    violations: sql`
      SELECT count(*) AS violations
        FROM sales s
       WHERE s.subtotal_minor <> (SELECT coalesce(sum(l.price_minor), 0)
                                    FROM sale_lines l WHERE l.sale_id = s.id)`,
  },
  {
    id: "R-02",
    clause: "R-02.discounts",
    rule: "For every sale, the discounts of its lines add up to its discount.",
    violations: sql`
      SELECT count(*) AS violations
        FROM sales s
       WHERE s.discount_minor <> (SELECT coalesce(sum(l.discount_minor), 0)
                                    FROM sale_lines l WHERE l.sale_id = s.id)`,
  },
  {
    id: "R-06",
    clause: "R-06.status",
    rule: "Sale status agrees with its lines and cancellation.",
    // Cancelled when it has a cancellation; otherwise by how many of its lines are closed.
    violations: sql`
      SELECT count(*) AS violations
        FROM sales s
        CROSS JOIN LATERAL (
          SELECT count(*) AS total, count(l.closed_at) AS closed
            FROM sale_lines l WHERE l.sale_id = s.id
        ) lines
       WHERE s.status <> CASE
               WHEN EXISTS (SELECT 1 FROM sale_cancellations c WHERE c.sale_id = s.id) THEN 'cancelled'
               WHEN lines.closed = 0 THEN 'completed'
               WHEN lines.closed = lines.total THEN 'returned'
               ELSE 'partially_returned'
             END`,
  },
  {
    id: "R-08",
    clause: "R-08.duplicates",
    rule: "Invoice numbers have no duplicate.",
    violations: sql`
      SELECT count(*) AS violations
        FROM (SELECT 1 FROM sales GROUP BY invoice_prefix, invoice_seq HAVING count(*) > 1) repeated`,
  },
  {
    id: "R-08",
    clause: "R-08.gaps",
    rule: "Invoice numbers have no gap within a run: a jump is expected only where an audited change of the counter lies between the two sales.",
    violations: sql`
      SELECT count(*) AS violations
        FROM (
          SELECT s.invoice_seq, s.created_at,
                 lag(s.invoice_seq) OVER run AS previous_seq,
                 lag(s.created_at) OVER run AS previous_at
            FROM sales s
          WINDOW run AS (PARTITION BY s.invoice_prefix ORDER BY s.invoice_seq)
        ) numbered
       WHERE numbered.invoice_seq - numbered.previous_seq > 1
         AND NOT EXISTS (
               SELECT 1 FROM audit_log a
                WHERE a.action = 'settings.invoicing'
                  AND a.occurred_at BETWEEN least(numbered.previous_at, numbered.created_at)
                                        AND greatest(numbered.previous_at, numbered.created_at))`,
  },
  {
    id: "R-10",
    clause: "R-10.net-revenue",
    rule: "For every sale that is not cancelled, net revenue is its total less the value of its returns that are not voided.",
    violations: sql`
      SELECT count(*) AS violations
        FROM sales s
        JOIN v_sale_settlement v ON v.sale_id = s.id
       WHERE NOT EXISTS (SELECT 1 FROM sale_cancellations c WHERE c.sale_id = s.id)
         AND v.net_revenue_minor <> s.total_minor - (
               SELECT coalesce(sum(r.value_minor), 0) FROM customer_returns r
                WHERE r.sale_id = s.id AND r.voided_at IS NULL)`,
  },
  {
    id: "R-10",
    clause: "R-10.cancelled",
    rule: "For every cancelled sale, net revenue is zero.",
    violations: sql`
      SELECT count(*) AS violations
        FROM sale_cancellations c
        JOIN v_sale_settlement v ON v.sale_id = c.sale_id
       WHERE v.net_revenue_minor <> 0`,
  },
  {
    id: "R-13",
    clause: "R-13.below-limit",
    rule: "A sale with a staff price limit that has a line below the limit has an approval.",
    violations: sql`
      SELECT count(*) AS violations
        FROM sales s
       WHERE s.staff_limit_percent IS NOT NULL
         AND s.approval_id IS NULL
         AND EXISTS (
               SELECT 1 FROM sale_lines l
                WHERE l.sale_id = s.id
                  AND l.amount_minor * 100 < l.target_price_minor * (100 - s.staff_limit_percent))`,
  },
  {
    id: "R-13",
    clause: "R-13.approvals",
    rule: "Every approval that was used is referenced by exactly one sale.",
    violations: sql`
      SELECT count(*) AS violations
        FROM sale_approvals a
       WHERE a.used_at IS NOT NULL
         AND (SELECT count(*) FROM sales s WHERE s.approval_id = a.id) <> 1`,
  },
  {
    id: "R-14",
    clause: "R-14.counter",
    rule: "The invoice counter's next value is greater than the highest number issued under its prefix.",
    violations: sql`
      SELECT count(*) AS violations
        FROM document_counters c
       WHERE c.key = 'invoice'
         AND c.next_value <= (SELECT coalesce(max(s.invoice_seq), 0)
                                FROM sales s WHERE s.invoice_prefix = c.prefix)`,
  },
];
