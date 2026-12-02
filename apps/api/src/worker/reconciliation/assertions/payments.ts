import { sql } from "drizzle-orm";

import type { Assertion } from "./assertion.js";

/** R-03, R-04, R-09, R-11: every payment is for one document, of the right party, and settles it. */
export const PAYMENT_ASSERTIONS: readonly Assertion[] = [
  {
    id: "R-03",
    clause: "R-03.allocations",
    rule: "For every payment there is exactly one allocation, for the payment's amount.",
    violations: sql`
      SELECT count(*) AS violations
        FROM payments p
        CROSS JOIN LATERAL (
          SELECT count(*) AS rows, coalesce(sum(a.amount_minor), 0) AS minor
            FROM payment_allocations a WHERE a.payment_id = p.id
        ) allocated
       WHERE allocated.rows <> 1 OR allocated.minor <> p.amount_minor`,
  },
  {
    id: "R-04",
    clause: "R-04.sales",
    rule: "For every sale, nothing is due (version 1 has no credit sales).",
    violations: sql`SELECT count(*) AS violations FROM v_sale_settlement WHERE due_minor <> 0`,
  },
  {
    id: "R-04",
    clause: "R-04.purchases",
    rule: "For every purchase, nothing is due (version 1 has no credit purchases).",
    violations: sql`SELECT count(*) AS violations FROM v_purchase_settlement WHERE due_minor <> 0`,
  },
  {
    id: "R-09",
    clause: "R-09.party",
    rule: "For every allocation, the payment's party is the target document's party.",
    violations: sql`
      SELECT count(*) AS violations
        FROM payment_allocations a
        JOIN payments p ON p.id = a.payment_id
        LEFT JOIN sales s ON s.id = coalesce(a.sale_id, a.sale_cancellation_id)
        LEFT JOIN customer_returns r ON r.id = a.customer_return_id
        LEFT JOIN sales rs ON rs.id = r.sale_id
        LEFT JOIN purchases pu ON pu.id = a.purchase_id
        LEFT JOIN supplier_returns sr ON sr.id = a.supplier_return_id
       WHERE p.customer_id IS DISTINCT FROM coalesce(s.customer_id, rs.customer_id)
          OR p.supplier_id IS DISTINCT FROM coalesce(pu.supplier_id, sr.supplier_id)`,
  },
  {
    id: "R-09",
    clause: "R-09.kind",
    rule: "For every allocation, the payment's kind is one allowed for the target document.",
    violations: sql`
      SELECT count(*) AS violations
        FROM payment_allocations a
        JOIN payments p ON p.id = a.payment_id
       WHERE NOT (
               (p.kind = 'sale_receipt' AND a.sale_id IS NOT NULL)
            OR (p.kind = 'customer_refund'
                AND (a.customer_return_id IS NOT NULL OR a.sale_cancellation_id IS NOT NULL))
            OR (p.kind = 'customer_refund_reversal' AND a.customer_return_id IS NOT NULL)
            OR (p.kind IN ('purchase_payment', 'purchase_payment_reversal') AND a.purchase_id IS NOT NULL)
            OR (p.kind IN ('supplier_refund', 'supplier_refund_reversal')
                AND a.supplier_return_id IS NOT NULL))`,
  },
  {
    id: "R-11",
    clause: "R-11.return-value",
    rule: "For every customer return that is not voided, its value is the exchange credit on its replacement sale (0 when there is none) plus the Cash refunded for it.",
    violations: sql`
      SELECT count(*) AS violations
        FROM customer_returns r
       WHERE r.voided_at IS NULL
         AND r.value_minor <>
             (SELECT coalesce(sum(x.exchange_credit_minor), 0)
                FROM sales x WHERE x.exchange_of_return_id = r.id)
           + (SELECT coalesce(sum(CASE WHEN a.payment_kind = 'customer_refund_reversal'
                                       THEN -a.amount_minor ELSE a.amount_minor END), 0)
                FROM payment_allocations a WHERE a.customer_return_id = r.id)`,
  },
  {
    id: "R-11",
    clause: "R-11.refund-has-no-replacement",
    rule: "A customer return that is not voided and is settled by refund has no replacement sale.",
    violations: sql`
      SELECT count(*) AS violations
        FROM customer_returns r
       WHERE r.voided_at IS NULL AND r.settlement = 'refund'
         AND EXISTS (SELECT 1 FROM sales x WHERE x.exchange_of_return_id = r.id)`,
  },
  {
    id: "R-11",
    clause: "R-11.replacement-total",
    rule: "For every replacement sale, its total is its exchange credit plus the Cash received for it.",
    violations: sql`
      SELECT count(*) AS violations
        FROM sales x
       WHERE x.exchange_of_return_id IS NOT NULL
         AND x.total_minor <> x.exchange_credit_minor
             + (SELECT coalesce(sum(a.amount_minor), 0)
                  FROM payment_allocations a WHERE a.sale_id = x.id)`,
  },
];
