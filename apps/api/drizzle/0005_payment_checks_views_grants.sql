-- Hand-written. What drizzle-kit does not generate for the tables of migration 0004
-- (docs/06-database-design.md §8): the two payment checks that fire at commit, the views every money
-- figure is read from, the trigram search indexes and the grants of the application role.

SET lock_timeout = '5s';
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Payments (06 §4.8). Two rules no CHECK or foreign key can state, because each reads another
-- table. Both are constraint triggers checked at commit, so the payment, its allocation and the
-- document they belong to can be written in any order inside one transaction. Both report as a
-- check violation and name themselves as the constraint, so the API maps them like any other.
-- ---------------------------------------------------------------------------------------------

-- Every payment has an allocation: money never belongs to no document.
CREATE FUNCTION payments_allocated_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM payment_allocations a WHERE a.payment_id = NEW.id) THEN
    RAISE EXCEPTION 'payment % has no allocation', NEW.id
      USING ERRCODE = 'check_violation', TABLE = 'payments', CONSTRAINT = 'payments_allocated_check';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER payments_allocated_check AFTER INSERT ON payments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION payments_allocated_check();
--> statement-breakpoint

-- The payment's party is the document's party: one customer's money cannot settle another
-- customer's sale, nor one supplier's refund another supplier's return.
CREATE FUNCTION payment_allocations_party_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  paid_by record;
  document_customer uuid;
  document_supplier uuid;
BEGIN
  SELECT p.customer_id, p.supplier_id INTO STRICT paid_by FROM payments p WHERE p.id = NEW.payment_id;

  -- Exactly one of the five document columns is set (payment_allocations_one_target_ck).
  -- A cancellation has the ID of its sale.
  IF NEW.sale_id IS NOT NULL OR NEW.sale_cancellation_id IS NOT NULL THEN
    SELECT s.customer_id INTO document_customer
      FROM sales s WHERE s.id = coalesce(NEW.sale_id, NEW.sale_cancellation_id);
  ELSIF NEW.customer_return_id IS NOT NULL THEN
    SELECT s.customer_id INTO document_customer
      FROM customer_returns r JOIN sales s ON s.id = r.sale_id WHERE r.id = NEW.customer_return_id;
  ELSIF NEW.purchase_id IS NOT NULL THEN
    SELECT p.supplier_id INTO document_supplier FROM purchases p WHERE p.id = NEW.purchase_id;
  ELSE
    SELECT r.supplier_id INTO document_supplier
      FROM supplier_returns r WHERE r.id = NEW.supplier_return_id;
  END IF;

  -- A document has a customer or a supplier, never both, and so has a payment: both must agree.
  IF paid_by.customer_id IS DISTINCT FROM document_customer
     OR paid_by.supplier_id IS DISTINCT FROM document_supplier THEN
    RAISE EXCEPTION 'payment % and the document it is allocated to belong to different parties', NEW.payment_id
      USING ERRCODE = 'check_violation', TABLE = 'payment_allocations',
            CONSTRAINT = 'payment_allocations_party_check';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER payment_allocations_party_check AFTER INSERT ON payment_allocations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION payment_allocations_party_check();
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Views (06 §5). Every view runs with the rights of whoever reads it (security_invoker), so a view
-- can never show more than the tables under it would. Every sum is cast back to bigint: PostgreSQL
-- sums bigint into numeric, and money is bigint everywhere.
-- ---------------------------------------------------------------------------------------------

-- One row per revenue event (SRS §13.3). Reports are built from these dated rows, so a return next
-- month reduces next month's figures. A voided return has no rows here.
CREATE VIEW v_financial_events WITH (security_invoker = true) AS
WITH line AS NOT MATERIALIZED (
  SELECT l.id AS sale_line_id, l.sale_id, l.device_id, l.amount_minor, l.cost_minor,
         s.sold_on, s.customer_id, s.sold_by,
         -- The phone's variant and supplier as they are now: a line keeps no copy of them.
         d.variant_id, d.supplier_id
    FROM sale_lines l
    JOIN sales s ON s.id = l.sale_id
    JOIN devices d ON d.id = l.device_id
)
SELECT line.sold_on AS event_on, 'sale'::text AS kind,
       line.sale_id, line.sale_line_id, line.device_id, line.variant_id, line.supplier_id,
       line.customer_id, line.sold_by,
       line.amount_minor AS revenue_minor, line.cost_minor, 1 AS units
  FROM line
UNION ALL
SELECT r.returned_on, 'customer_return',
       line.sale_id, line.sale_line_id, line.device_id, line.variant_id, line.supplier_id,
       line.customer_id, line.sold_by,
       -line.amount_minor, -line.cost_minor, -1
  FROM customer_returns r
  JOIN line ON line.sale_line_id = r.sale_line_id
 WHERE r.voided_at IS NULL
UNION ALL
SELECT r.returned_on, 'return_fee',
       line.sale_id, line.sale_line_id, line.device_id, line.variant_id, line.supplier_id,
       line.customer_id, line.sold_by,
       r.fee_retained_minor, 0::bigint, 0
  FROM customer_returns r
  JOIN line ON line.sale_line_id = r.sale_line_id
 WHERE r.voided_at IS NULL AND r.fee_retained_minor > 0
UNION ALL
SELECT c.cancelled_on, 'cancellation',
       line.sale_id, line.sale_line_id, line.device_id, line.variant_id, line.supplier_id,
       line.customer_id, line.sold_by,
       -line.amount_minor, -line.cost_minor, -1
  FROM sale_cancellations c
  JOIN line ON line.sale_id = c.sale_id;
--> statement-breakpoint

-- Stock losses, reported apart from gross profit (SRS §13.3): a write-off adds the phone's cost, a
-- recover takes it back, and a supplier refund below cost loses the difference.
CREATE VIEW v_stock_losses WITH (security_invoker = true) AS
SELECT a.adjusted_on AS event_on, a.action AS kind, a.device_id, a.loss_minor
  FROM stock_adjustments a
 WHERE a.loss_minor <> 0
UNION ALL
SELECT r.returned_on, 'supplier_return', r.device_id, r.loss_minor
  FROM supplier_returns r
 WHERE r.voided_at IS NULL AND r.loss_minor > 0;
--> statement-breakpoint

-- What each sale took in, gave back and still holds. These are the only definitions of the figures
-- (06 §5, SRS §13.2); in version 1 the amount due is always zero.
CREATE VIEW v_sale_settlement WITH (security_invoker = true) AS
SELECT s.id AS sale_id,
       s.total_minor,
       received.minor AS cash_received_minor,
       credit_in.minor AS exchange_credit_in_minor,
       refunded.minor AS cash_refunded_minor,
       credit_out.minor AS exchange_credit_out_minor,
       collected.minor AS collected_minor,
       events.fees_minor AS fees_retained_minor,
       events.revenue_minor AS net_revenue_minor,
       events.cost_minor,
       events.revenue_minor - events.cost_minor AS gross_profit_minor,
       events.revenue_minor - collected.minor AS due_minor
  FROM sales s
  -- Cash receipts for this sale.
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(a.amount_minor), 0)::bigint AS minor
      FROM payment_allocations a
     WHERE a.sale_id = s.id
  ) received
  -- Cash refunds paid on this sale's returns or on its cancellation, less the reversals of the
  -- refunds of voided returns.
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(CASE WHEN a.payment_kind = 'customer_refund_reversal'
                             THEN -a.amount_minor ELSE a.amount_minor END), 0)::bigint AS minor
      FROM payment_allocations a
     WHERE a.sale_cancellation_id = s.id
        OR a.customer_return_id IN (SELECT r.id FROM customer_returns r WHERE r.sale_id = s.id)
  ) refunded
  -- Credit this sale took over from the return it replaces, while that return is in force.
  CROSS JOIN LATERAL (
    SELECT CASE WHEN EXISTS (SELECT 1 FROM customer_returns r
                              WHERE r.id = s.exchange_of_return_id AND r.voided_at IS NULL)
                THEN s.exchange_credit_minor ELSE 0 END AS minor
  ) credit_in
  -- Credit that this sale's returns in force carried over to their replacement sales: money this
  -- sale no longer holds, though it was never paid back in Cash.
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(x.exchange_credit_minor), 0)::bigint AS minor
      FROM customer_returns r
      JOIN sales x ON x.exchange_of_return_id = r.id
     WHERE r.sale_id = s.id AND r.voided_at IS NULL
  ) credit_out
  CROSS JOIN LATERAL (
    SELECT received.minor + credit_in.minor - refunded.minor - credit_out.minor AS minor
  ) collected
  -- Net revenue is the sum of the sale's financial events, never a second formula.
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(e.revenue_minor), 0)::bigint AS revenue_minor,
           coalesce(sum(e.cost_minor), 0)::bigint AS cost_minor,
           coalesce(sum(e.revenue_minor) FILTER (WHERE e.kind = 'return_fee'), 0)::bigint AS fees_minor
      FROM v_financial_events e
     WHERE e.sale_id = s.id
  ) events;
--> statement-breakpoint

-- What each purchase cost, what was paid and what came back. A voided purchase has total 0, and a
-- voided supplier return changes nothing: each payment is cancelled by its reversal.
CREATE VIEW v_purchase_settlement WITH (security_invoker = true) AS
SELECT p.id AS purchase_id,
       total.minor AS total_minor,
       paid.minor AS paid_minor,
       returned.minor AS returned_minor,
       refunded.minor AS refunded_minor,
       total.minor - returned.minor - (paid.minor - refunded.minor) AS due_minor
  FROM purchases p
  CROSS JOIN LATERAL (
    SELECT CASE WHEN p.voided_at IS NULL THEN p.total_minor ELSE 0 END AS minor
  ) total
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(CASE WHEN a.payment_kind = 'purchase_payment_reversal'
                             THEN -a.amount_minor ELSE a.amount_minor END), 0)::bigint AS minor
      FROM payment_allocations a
     WHERE a.purchase_id = p.id
  ) paid
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(r.amount_minor), 0)::bigint AS minor
      FROM supplier_returns r
     WHERE r.purchase_id = p.id AND r.voided_at IS NULL
  ) returned
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(CASE WHEN a.payment_kind = 'supplier_refund_reversal'
                             THEN -a.amount_minor ELSE a.amount_minor END), 0)::bigint AS minor
      FROM payment_allocations a
      JOIN supplier_returns r ON r.id = a.supplier_return_id
     WHERE r.purchase_id = p.id
  ) refunded;
--> statement-breakpoint

-- The phones the shop holds: In Stock and Quarantined. The status is always selected, so the two
-- values are summed apart (SRS §13.4). There is no age column on purpose: age is counted from the
-- business date the clock module supplies, because this session runs in UTC and would be a day
-- behind until 06:00 in Dhaka.
CREATE VIEW v_stock_summary WITH (security_invoker = true) AS
SELECT d.id AS device_id, d.code AS device_code, d.status, d.source,
       coalesce(p.purchase_no, b.opening_no) AS source_no,
       i.imei AS imei1,
       d.acquired_on, d.cost_minor, d.target_price_minor,
       d.variant_id, v.storage, v.ram, v.color, v.region,
       m.id AS model_id, m.name AS model_name,
       br.id AS brand_id, br.name AS brand_name,
       d.supplier_id, s.name AS supplier_name
  FROM devices d
  JOIN variants v ON v.id = d.variant_id
  JOIN models m ON m.id = v.model_id
  JOIN brands br ON br.id = m.brand_id
  LEFT JOIN suppliers s ON s.id = d.supplier_id
  LEFT JOIN purchases p ON p.id = d.purchase_id
  LEFT JOIN import_batches b ON b.id = d.opening_batch_id
  -- At most one row: the IMEI 1 in force (device_imeis_device_slot_uq).
  LEFT JOIN device_imeis i ON i.device_id = d.id AND i.slot = 1 AND i.released_at IS NULL
 WHERE d.status IN ('in_stock', 'quarantined');
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Search by part of an invoice number or a customer's mobile number (06 §4.7).
-- ---------------------------------------------------------------------------------------------
CREATE INDEX sales_invoice_no_trgm_idx ON sales USING gin (invoice_no gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX sales_customer_phone_trgm_idx ON sales USING gin (customer_phone gin_trgm_ops);
--> statement-breakpoint

-- ---------------------------------------------------------------------------------------------
-- Grants of the application role (06 §8.1). Each table and view is named: nothing by pattern.
-- ---------------------------------------------------------------------------------------------
GRANT SELECT ON
  sale_approvals, sales, sale_lines, customer_returns, sale_cancellations, payments, payment_allocations,
  v_financial_events, v_stock_losses, v_sale_settlement, v_purchase_settlement, v_stock_summary
TO bt_app;
--> statement-breakpoint

-- Append-only: a payment made in error is cancelled by a reversal, never changed.
GRANT INSERT ON payments, payment_allocations, sale_cancellations TO bt_app;
--> statement-breakpoint

-- A confirmed sale: only its status changes, with its version.
GRANT INSERT ON sales TO bt_app;
--> statement-breakpoint
GRANT UPDATE (status, version) ON sales TO bt_app;
--> statement-breakpoint

-- A sale line is closed when it is returned or cancelled, and opened again when that return is voided.
GRANT INSERT ON sale_lines TO bt_app;
--> statement-breakpoint
GRANT UPDATE (closed_at, closed_reason) ON sale_lines TO bt_app;
--> statement-breakpoint

-- A customer return: inserted once; only the void columns may change.
GRANT INSERT ON customer_returns TO bt_app;
--> statement-breakpoint
GRANT UPDATE (voided_at, voided_by, void_reason) ON customer_returns TO bt_app;
--> statement-breakpoint

-- An approval is claimed once, and purged when it expired unused.
GRANT INSERT, DELETE ON sale_approvals TO bt_app;
--> statement-breakpoint
GRANT UPDATE (used_at) ON sale_approvals TO bt_app;
