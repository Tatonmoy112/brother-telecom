import { sql } from "drizzle-orm";

import type { Assertion } from "./assertion.js";

/** Refunds less their reversals, for one kind of document column of an allocation. */
const VOIDED_PHONE_HAS_REASON = sql`
  (EXISTS (SELECT 1 FROM purchases p WHERE p.id = d.purchase_id AND p.voided_at IS NOT NULL)
   OR EXISTS (SELECT 1 FROM import_batches b WHERE b.id = d.opening_batch_id AND b.status = 'voided'))`;

/** R-16, R-17: a void leaves nothing behind. Money is reversed, phones and numbers are released. */
export const VOID_ASSERTIONS: readonly Assertion[] = [
  {
    id: "R-16",
    clause: "R-16.refunds-reversed",
    rule: "For every voided return, the refunds paid on it equal the reversals recorded on it.",
    violations: sql`
      SELECT count(*) AS violations
        FROM customer_returns r
       WHERE r.voided_at IS NOT NULL
         AND 0 <> (SELECT coalesce(sum(CASE WHEN a.payment_kind = 'customer_refund_reversal'
                                            THEN -a.amount_minor ELSE a.amount_minor END), 0)
                     FROM payment_allocations a WHERE a.customer_return_id = r.id)`,
  },
  {
    id: "R-16",
    clause: "R-16.replacement-cancelled",
    rule: "For every voided return that has a replacement sale, that sale is cancelled.",
    violations: sql`
      SELECT count(*) AS violations
        FROM customer_returns r
        JOIN sales x ON x.exchange_of_return_id = r.id
       WHERE r.voided_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM sale_cancellations c WHERE c.sale_id = x.id)`,
  },
  {
    id: "R-16",
    clause: "R-16.line-reopened",
    rule: "For every voided return, its sale line is open, or was closed again by something else: a later return that is not voided, or a cancellation.",
    violations: sql`
      SELECT count(*) AS violations
        FROM customer_returns r
        JOIN sale_lines l ON l.id = r.sale_line_id
       WHERE r.voided_at IS NOT NULL
         AND l.closed_reason = 'returned'
         AND NOT EXISTS (SELECT 1 FROM customer_returns later
                          WHERE later.sale_line_id = l.id AND later.voided_at IS NULL)`,
  },
  {
    id: "R-17",
    clause: "R-17.purchase-phones",
    rule: "For every voided purchase, every phone on it has status voided.",
    violations: sql`
      SELECT count(*) AS violations
        FROM purchases p JOIN devices d ON d.purchase_id = p.id
       WHERE p.voided_at IS NOT NULL AND d.status <> 'voided'`,
  },
  {
    id: "R-17",
    clause: "R-17.purchase-payments",
    rule: "For every voided purchase, its payments equal its reversals.",
    violations: sql`
      SELECT count(*) AS violations
        FROM purchases p
       WHERE p.voided_at IS NOT NULL
         AND 0 <> (SELECT coalesce(sum(CASE WHEN a.payment_kind = 'purchase_payment_reversal'
                                            THEN -a.amount_minor ELSE a.amount_minor END), 0)
                     FROM payment_allocations a WHERE a.purchase_id = p.id)`,
  },
  {
    id: "R-17",
    clause: "R-17.supplier-return-refunds",
    rule: "For every voided supplier return, its refunds equal its reversals.",
    violations: sql`
      SELECT count(*) AS violations
        FROM supplier_returns r
       WHERE r.voided_at IS NOT NULL
         AND 0 <> (SELECT coalesce(sum(CASE WHEN a.payment_kind = 'supplier_refund_reversal'
                                            THEN -a.amount_minor ELSE a.amount_minor END), 0)
                     FROM payment_allocations a WHERE a.supplier_return_id = r.id)`,
  },
  {
    id: "R-17",
    clause: "R-17.opening-phones",
    rule: "For every voided opening-stock batch, every phone of it has status voided.",
    violations: sql`
      SELECT count(*) AS violations
        FROM import_batches b JOIN devices d ON d.opening_batch_id = b.id
       WHERE b.status = 'voided' AND d.status <> 'voided'`,
  },
  {
    id: "R-17",
    clause: "R-17.voided-imeis-released",
    rule: "Every IMEI row of a voided phone is released.",
    violations: sql`
      SELECT count(*) AS violations
        FROM devices d JOIN device_imeis i ON i.device_id = d.id
       WHERE ${VOIDED_PHONE_HAS_REASON} AND i.released_at IS NULL`,
  },
  {
    id: "R-17",
    clause: "R-17.voided-has-reason",
    rule: "No phone has status voided unless its purchase or its opening-stock batch is voided.",
    violations: sql`
      SELECT count(*) AS violations
        FROM devices d
       WHERE d.status = 'voided' AND NOT ${VOIDED_PHONE_HAS_REASON}`,
  },
  {
    id: "R-17",
    clause: "R-17.released-has-reason",
    rule: "No IMEI row is released unless its phone is voided or a correction event exists for the phone.",
    violations: sql`
      SELECT count(*) AS violations
        FROM device_imeis i JOIN devices d ON d.id = i.device_id
       WHERE i.released_at IS NOT NULL
         AND d.status <> 'voided'
         AND NOT EXISTS (SELECT 1 FROM device_events e
                          WHERE e.device_id = d.id AND e.type = 'corrected')`,
  },
];
