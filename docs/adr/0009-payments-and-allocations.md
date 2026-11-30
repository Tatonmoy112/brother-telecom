# ADR-0009: Payments and allocations

**Status:** Accepted (2026-11-29)

## Context

The demo has one polymorphic `Payment` record (`src/domain/types.ts`) used for five kinds of money movement. Every payment carries `allocations`, `openingAllocation` and `advance` even when they are meaningless for its kind, plus optional `supplierId`, `saleId`, `customerId`, `returnId`, `customerAllocations` and `receipt`. Alongside it:

- the sale row stores `received`, `tendered`, `method` and `paymentMode`;
- a stored supplier ledger (`LedgerEntry`) and a derived-but-persisted customer ledger (`CustomerLedgerEntry`) use opposite sign conventions;
- `purchase.credits` accumulates supplier-return credits.

After the client's update (commit `b3c3323`) everything is paid in full immediately, so most of this is dormant: `pay`, `collectCustomer` and `amendPurchase` are blocked, and credit sales are rejected. But the fixed decision D-10 says credit sales, customer collections, supplier dues and advances must be able to return **without a schema redesign**.

## Decision

**Two tables**

- `payments`: one row per movement of money. Columns: `payment_no`, `paid_on`, `direction` (`in`, `out`), `kind` (`sale_receipt`, `customer_refund`, `purchase_payment`, `supplier_refund`), exactly one of `customer_id` or `supplier_id`, `method` (fixed to `cash` in v1), `amount_minor > 0`, `notes`.
- `payment_allocations`: what a payment settles. Columns: `payment_id`, exactly one of `sale_id`, `purchase_id`, `customer_return_id`, `supplier_return_id`, and `amount_minor > 0`.

**Derived, never stored**

- Amount collected on a sale = sum of allocations of `in` payments to the sale, minus allocations of `out` payments to it and its returns.
- Outstanding on a sale or purchase = document total, minus return value, minus net allocations.
- Party ledgers are views `v_supplier_ledger` and `v_customer_ledger` over documents, returns and payments, with one sign convention (positive = owed to the shop for customers, owed by the shop for suppliers).
- There are no ledger tables, no `received`, `due` or `credits` columns.

**V1 rule lives in services, not in the schema**

- `SalesService.confirm` records one `sale_receipt` for the full total with one allocation to the sale.
- `PurchasingService.create` records one Cash `purchase_payment` for the full total with one allocation to the purchase.
- Returns and cancellations record a `customer_refund` or `supplier_refund` allocated to the return (or to the sale, for a cancellation).
- `payments` has no public write endpoint in v1; only these services call `PaymentsService.record()` and `allocate()`.

**Seams reserved for deferred features**

| Deferred feature | How it returns |
|---|---|
| Credit sale | Receipt for less than the total; nullable `sales.due_date` already exists |
| Customer collection | New endpoint creating a `sale_receipt` with allocations to one or more sales |
| Supplier dues, later payment | `purchase_payment` for less than the total, then further payments with allocations |
| Supplier advance | A payment whose allocations sum to less than its amount |
| Opening balance | A new `kind` value (`opening`) |
| Purchase discount, extra costs | `purchases.discount_minor`, `incidental_minor` exist with `CHECK (= 0)` in v1; `devices.cost_minor` is separate from the line rate |
| Supplier return as credit | New value in `supplier_returns.settlement` (v1 allows only `refund`) |

**Payment method.** Every payment is Cash (decision D-15, contradiction C-23, 2026-11-30). `payments.method` is kept with `CHECK (method = 'cash')` so another method can be allowed later; there is no `payment_methods` table and no reference or details column. This supersedes the earlier text here about a methods table and optional provider details, and makes contradictions C-03 and C-04 no longer applicable.

## Consequences

**Good**
- Bringing back credit and dues means relaxing a service rule and adding endpoints and screens; no table changes and no data migration.
- One sign convention and no stored balances removes the class of "ledger does not match documents" bugs the demo's `validation.ts` exists to catch.
- The Daily Payment Summary is a direct query on `payments`.

**Bad**
- Balances cost a join and an aggregate on every read. Fine at this volume; an index on each allocation target covers it.
- "Every sale is fully paid" is not guaranteed by a constraint. The nightly reconciliation job asserts it (ADR-0012).
- The model is more general than v1 needs, which is some unused surface to test.

## Alternatives considered

- **Port the demo's `Payment` shape.** Rejected: sparse columns, embedded arrays and a per-kind interpretation of each field.
- **Payment columns on the sale and purchase rows (v1-only model).** Simplest today. Rejected: partial payments and collections would need new tables and a data migration, contrary to D-10.
- **Stored ledger tables updated in the transaction.** Rejected: a second copy of the truth that can drift.
- **Full double-entry accounting.** Rejected: the product is explicitly not an accounting system (old spec, out of scope).

## Related

- ADR-0002, ADR-0003, ADR-0012
- Documents 06 (tables and views), 08, 13 (post-v1 roadmap)
- FR-PAY, FR-SAL, FR-PUR and FR-RET requirements; Q-03, Q-07

## Amendment, 2026-11-30: allocation integrity

A design review found that the statement "in v1 every payment has exactly one allocation for its full amount" was not enforced by the schema: a payment could have had several allocations, or one pointing at another party's document, and reconciliation would only have caught a wrong sum.

The v1 schema now enforces it (document 06 §4.8): one allocation per payment, amount and kind tied to the payment by a composite foreign key, the target column tied to the kind by a CHECK, and the party checked by a deferred constraint trigger. Reconciliation assertion R-09 repeats the party and kind checks nightly.

Consequence for the deferred features: introducing part payments needs a migration that relaxes two of these constraints (document 06 §9). That is intended. A constraint that is right for v1 is not left out because a later version will loosen it.

## Amendment, 2026-11-30: exchange credit

An exchange is now one command that settles only the difference (decision D-19, contradiction C-24). The agreed return value of the old phone is set against the replacement sale as **exchange credit**, stored in `sales.exchange_credit_minor`; it is not a payment, because no money moves for it. A `sale_receipt` or a `customer_refund` is recorded only for the difference.

Consequences: "collected" on a sale is Cash received plus exchange credit minus Cash refunded; the Daily Payment Summary lists only real Cash; reconciliation assertion R-11 checks that every return value equals credit plus Cash refunded and every replacement total equals credit plus Cash received. The alternative of recording a full refund and a full receipt was rejected because it shows Cash movements that never happened.

## Amendment, 2026-11-30: exchange credit leaves the original sale

The database review (D-28) found the "collected" formula of the previous amendment wrong for the **original** sale of an exchange: the credit was added to the replacement sale but never taken off the sale it came from, so that sale showed a negative amount due and reconciliation R-04 would fail on the first exchange. Corrected definition (document 06 §5): collected = Cash received + exchange credit in − Cash refunded − exchange credit out, where "out" is the credit that this sale's returns carried to replacement sales. Amount due = net revenue − collected. The two deferred constraint triggers on payments are kept: they are what stops a payment being recorded against another party's document.
