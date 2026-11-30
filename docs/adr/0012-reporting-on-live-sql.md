# ADR-0012: Reporting on live SQL

**Status:** Accepted (2026-11-29)

## Context

The demo computes every dashboard figure and report in the browser from the full dataset:

- `financialEvents()` in `src/domain/engine.ts` emits one row per sale line (revenue = price − discount, cost, +1 unit), one negative row per customer return and one negative row per line of a cancelled sale, each on its own event date. The Dashboard cards, the Sales report and the Gross Profit report all sum these rows.
- Stock Summary and Stock Aging read devices; the Purchase report reads purchases; the Daily Payment Summary lists payments (`src/features/reports.tsx`).
- After every save, `validateWorkspace()` (`src/domain/validation.ts`) re-checks cross-record totals: device costs sum to the purchase total, sale total equals its lines, device status agrees with documents, and so on.

Production cannot ship the dataset to the browser, and the cost and profit columns must be filtered by permission on the server (ADR-0011). The per-save global validation is replaced by constraints (ADR-0003), which leaves cross-table invariants unchecked unless something else asserts them.

Expected volume is small: one shop, perhaps tens of sales a day and a few thousand devices a year.

## Decision

**Live queries, no pre-aggregation.**

- A SQL view `v_financial_events` reproduces `financialEvents()` exactly: columns `event_on`, `kind` (`sale`, `customer_return`, `return_fee`, `cancellation`), `sale_id`, `sale_line_id`, `device_id`, `variant_id`, `supplier_id`, `customer_id`, `sold_by`, `revenue_minor`, `cost_minor`, `units`.
- Dashboard cards, the Sales report and the Gross Profit report are aggregates over this one view, so they always agree with each other.
- `v_stock_summary` serves Stock Summary and Stock Aging (age = current business date − `acquired_on`; bands from `business_settings.aging_days`).
- The Purchase report reads `purchases` with payment and refund totals from `payment_allocations`.
- The Daily Payment Summary reads `payments`, with per-day totals above the list (contradiction C-15).
- `v_supplier_ledger` and `v_customer_ledger` serve the profile tabs (ADR-0009).
- Stock losses (write-offs via `stock_adjustments.loss_minor`, supplier refunds below cost) are reported as a separate figure and do not alter gross profit on sales.

**Rules**

- The `reporting` module is read-only and uses `db` directly (ADR-0002).
- All filtering, sorting, paging and totals happen in SQL. Totals are `SUM()` over `BIGINT` (ADR-0008).
- Date filters apply to business dates.
- Every report endpoint applies the same permission and field filtering as the screens; exports reuse the same query (ADR-0013).
- Indexes support the common filters: `sales(sold_on)`, `sales(sold_by, sold_on)`, `devices(status, variant_id)`, `payments(paid_on)`.

**Nightly reconciliation job**

- A scheduled job runs each check from the demo's `validation.ts` as a SQL assertion: device costs sum to purchase totals; sale totals equal their lines; every `sold` device has exactly one open sale line; every sale and purchase is fully allocated (the v1 "paid in full" rule); payment allocations do not exceed payment amounts; counters are ahead of the highest issued number.
- Any failure writes a structured error and raises an alert (11). The job never repairs data.

## Consequences

**Good**
- Figures are always current; a sale appears on the dashboard immediately.
- One definition of revenue, cost and profit, in one view, mirrors the confirmed demo logic and can be tested against it row by row.
- No refresh jobs, caches or invalidation to get wrong.
- Integrity problems surface within a day instead of silently.

**Bad**
- Reports compete with sales for the same database. Acceptable at this volume; measured against NFR-PERF.
- Views couple reporting to the schema (see ADR-0002).
- An invariant broken at 10:00 is not noticed until the nightly run; the job can also be triggered manually.

## Alternatives considered

- **Materialised views or summary tables.** Rejected: staleness and refresh logic with no performance need. Revisit if a report exceeds its NFR-PERF target.
- **Compute in the API in TypeScript from loaded rows**, as the demo does. Rejected: loads far more data than needed and repeats aggregation SQL does well.
- **Separate analytics database or BI tool.** Rejected: out of proportion for one shop.
- **Keep global validation on every write.** Rejected: cost grows with the dataset.

## Related

- ADR-0002, ADR-0003, ADR-0008, ADR-0009, ADR-0013
- Documents 03 (report specifications), 06 (views), 11 (scheduled jobs, alerts)
- FR-RPT and FR-DSH requirements; NFR-PERF category; Q-04, Q-05

## Amendment, 2026-11-30: views and snapshots after the database review

From the database review (D-28).

- The supplier and customer ledger views are not built in version 1: no screen reads them. They return with the deferred credit features (document 06 §9).
- `v_stock_summary` has no age column. Age is the business date supplied by the clock module minus `acquired_on`, computed in the report query, because the database session runs in UTC. The aging boundaries are three integer columns, not an array.
- Reads whose statements must agree (the Dashboard, a report page with its totals, an export) run one after another in a single repeatable-read, read-only transaction. The earlier wording, "in parallel on one snapshot", is not possible on one connection.
- The reconciliation job runs every assertion listed in document 06 §6 (R-01 to R-15, except the off-server digest check R-12) and records each run in `job_runs`.
