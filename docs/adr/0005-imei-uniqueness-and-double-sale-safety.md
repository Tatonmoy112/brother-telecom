# ADR-0005: IMEI uniqueness and double-sale safety

**Status:** Accepted (2026-11-29)

## Context

Stock is individual phones identified by IMEI. The demo enforces two rules in application code only:

- An IMEI must be 15 digits with a valid Luhn check digit and unique across **both** IMEI slots of **every** device ever recorded, including sold and returned ones (`src/domain/engine.ts`, purchase branch; re-checked in `src/domain/validation.ts`).
- A device can be sold only while it is In Stock (`engine.ts`, sale branch).

The demo's protection against two people acting at once is a comparison of the whole `localStorage` snapshot, which only works between tabs of one browser. In production two staff on two computers can confirm a sale of the same phone within milliseconds, or enter the same IMEI on two purchases. The old spec lists "simultaneous sale" and "duplicate IMEI" as acceptance scenarios.

## Decision

**IMEI uniqueness**

- IMEIs live in a child table `device_imeis (device_id, slot, imei)` with primary key `(device_id, slot)`, `slot IN (1, 2)`, `UNIQUE(imei)` and `CHECK (imei ~ '^\d{15}$')`.
- Rows in `device_imeis` are never deleted or changed, so the unique index covers all history and both slots with one constraint.
- The Luhn check is a pure function in `packages/domain`, run in the web form and in the API before insert.
- A unique violation is translated to HTTP 409 with the demo's duplicate-IMEI message and the offending IMEI.

**Double-sale safety** (three layers)

1. **Row lock.** `SalesService.confirm` runs `SELECT … FROM devices WHERE id = ANY($1) ORDER BY id FOR UPDATE`, then checks every row has `status = 'in_stock'` before writing. Ordering by `id` prevents deadlocks between two multi-phone invoices.
2. **Guarded update.** The status change is `UPDATE devices SET status = 'sold', version = version + 1 WHERE id = … AND status = 'in_stock'`; an unexpected row count aborts the transaction.
3. **Constraint backstop.** `sale_lines` has a partial unique index on `(device_id) WHERE closed_at IS NULL`. A line is closed (`closed_at`, `closed_reason` of `returned` or `cancelled`) when the device comes back, which lets the same phone be resold later.

The same lock-then-check pattern applies to customer return, cancellation, supplier return and adjustment: every operation that changes a device's status locks the device row before reading its status.

**Lock order** for all transactions is defined once, in document 06 §7: idempotency key, then the existing document being changed (if any), then device rows in `id` order, then counter rows in a fixed order with `payment` last. (Amended 2026-11-30: an earlier version of this ADR stated devices before the document row, which contradicted documents 06 and 08 and could have produced deadlocks between a return and a cancellation.)

Isolation is READ COMMITTED. A lost race returns HTTP 409 "device is no longer in stock"; the web app refreshes the picker.

## Consequences

**Good**
- A duplicate IMEI or a double sale is impossible even if application code has a bug, because the database refuses it.
- The second seller gets a clear, immediate error instead of a corrupt invoice.
- Global IMEI search is one indexed lookup on `device_imeis`.

**Bad**
- IMEIs are a join away from `devices`; list queries need the join or a view.
- A mistyped IMEI cannot be fixed by editing the row, because rows are immutable. Correction goes through a supplier return or write-off of the wrong device and a new entry. `[ASSUMED Q-24]`
- Sales of many phones hold several row locks for the length of the transaction; bounded by invoice size.

## Alternatives considered

- **Two columns `imei1`, `imei2` on `devices` with two unique indexes.** Rejected: does not stop device A's IMEI 1 equalling device B's IMEI 2 without a trigger.
- **Application check only** (`SELECT` then `INSERT`). Rejected: two concurrent requests both pass the check.
- **SERIALIZABLE isolation with retries.** Rejected: explicit locks give the same safety with predictable errors and no retry loop.
- **Optimistic `version` check only, no lock.** Rejected as the sole mechanism: correct, but the loser finds out late, after other work in the transaction; kept as layer 2.
- **Advisory locks keyed by IMEI.** Rejected: row locks already express the intent and are released with the transaction.

## Related

- ADR-0003, ADR-0004, ADR-0006, ADR-0007
- Documents 06 (constraints), 08 (lock order per command), 10 (concurrency tests)
- FR-INV, FR-PUR and FR-SAL requirements; Q-09 (IMEI 2 capture)
