# ADR-0008: Money and time

**Status:** Accepted (2026-11-29)

## Context

**Money.** The demo stores every amount as an integer number of poisha (1/100 taka), enforced with `Number.isSafeInteger`, and splits totals with an integer `distribute()` that hands out the remainder one poisha at a time (`src/domain/engine.ts`). Inputs are converted with `Math.round(value * 100)`. One place breaks the rule: report totals divide by 100, re-sum as floats and multiply back (`src/features/reports.tsx`), which can pick up rounding error.

**Time.** The demo stores only `YYYY-MM-DD` strings. There are no timestamps anywhere, including the audit log, whose date is always "today" rather than the transaction date. Events on the same day are ordered only by array position. "Today" is computed in Asia/Dhaka (`src/domain/customers.ts`).

**Backdating.** Rules are uneven (contradiction C-14): sales and cancellations are always today; purchases, returns, adjustments and supplier returns can be backdated by anyone allowed to perform them, limited only by "not in the future" and "not before the device's latest event".

## Decision

**Money**

- Every amount is a `BIGINT` count of poisha in a column suffixed `_minor` (for example `total_minor`), with a CHECK for its sign rule (`>= 0` or `> 0`).
- The API sends and receives money as JSON integers in poisha. No decimals cross the wire.
- All arithmetic is integer. Proportional splits use the ported `distribute()` in `packages/domain`. Report totals are `SUM()` over `BIGINT` in SQL.
- Conversion to and from taka happens only at the edge: the money input component and the formatter (`৳` on screen, `BDT` on invoices and exports, as the demo).
- Currency is fixed to BDT; there is no currency column.

**Time**

- Every transactional row has a **business date** column of type `DATE` (for example `sold_on`, `purchased_on`, `returned_on`), meaning the shop-local calendar day in Asia/Dhaka. Reports group and filter on business dates.
- Every row has `created_at TIMESTAMPTZ` and `created_by`; master tables also have `updated_at`. These record when and by whom the row was actually written and are never user-supplied.
- Same-day ordering uses `created_at`.
- The API obtains "now" and "today" only from the injectable `ClockService` (`clock` module), so tests can fix the date. The database session runs in UTC; nothing depends on the server's time zone.

**Backdating (one rule)**

1. No business date may be in the future.
2. Sales and sale cancellations are always dated today; the API ignores any other date.
3. A user who is not the Owner may only use today for anything they are allowed to enter.
4. The Owner may backdate purchases, customer returns, supplier returns and adjustments.
5. No transaction on a device may be dated before that device's latest event, and a return may not be dated before its sale.

## Consequences

**Good**
- Totals are exact; the float path in the demo's reports is gone.
- Reports stay correct across midnight and server moves, because the business date is stored, not derived from a timestamp.
- Audit and device history have true ordering and a real time of entry, separate from the claimed business date, which makes backdated entries visible.

**Bad**
- Two date concepts per row must be explained to developers and kept apart in queries.
- Rule 3 is stricter than the demo for staff with purchase entry, who could previously backdate a purchase.
- `BIGINT` arrives from the driver as a string or `bigint`; a mapping layer converts to `number` after a safe-range check (amounts are far below 2^53).

## Alternatives considered

- **`NUMERIC(14,2)` in taka.** Rejected: invites decimal handling in JavaScript and diverges from the confirmed integer rules and tests.
- **Floating point.** Rejected outright.
- **Timestamps only, deriving the business date on read.** Rejected: backdated entries need a stored date, and derived dates depend on time-zone handling in every query.
- **Dates only, as the demo.** Rejected: no ordering within a day and no trustworthy audit time (contradiction C-07).
- **Keep the demo's uneven backdating.** Rejected: it lets a non-owner move a purchase into a past period.

## Related

- ADR-0010, ADR-0012
- Documents 03 (date rules), 06 (column conventions), 08
- FR-PUR, FR-SAL, FR-RET and FR-INV requirements; contradiction C-14 in document 14
