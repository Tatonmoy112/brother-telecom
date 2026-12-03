# 08. Low-level design

This document specifies how each command is implemented in the API: the service method, the order of checks, the locks, the writes and the errors. It turns the requirements in [03-srs.md](03-srs.md) into steps against the tables in [06-database-design.md](06-database-design.md) behind the endpoints in [07-api-specification.md](07-api-specification.md). Module boundaries are in [05-architecture.md](05-architecture.md) Part B.

The demo's rule engine (`src/domain/engine.ts`) is the behavioural reference; each command below names the demo case it replaces.

## 1. Shared building blocks

### 1.1 Pure domain functions (`packages/domain`)

No I/O, no clock. Errors are returned as typed `DomainError(code, path?)`.

| Function | Signature | Source in demo | Behaviour |
|---|---|---|---|
| `normalizeMobile` | `(input: string) => string` | `customers.ts` | SRS FR-GEN-007 |
| `isValidMobile` | `(normalised: string) => boolean` | `customers.ts` | `^01[3-9]\d{8}$` |
| `isValidImei` | `(imei: string) => boolean` | `engine.ts` | 15 digits and Luhn |
| `parseMoney` | `(input: string) => bigint` | new (replaces the demo's `round(value × 100)` in `ui.tsx`) | Trims; must match `^\d{1,13}(\.\d{1,2})?$`; returns whole poisha by string arithmetic (integer part × 100 + padded fraction). Throws `MONEY_INVALID` otherwise. Accepts `0.01`, `0.10`, `1.05`, `1.99`, `100000.50`; rejects `1.005`, `1,000`, `-5`, `1e3`, empty. Never passes through a JavaScript `number` |
| `formatMoney` | `(minor: bigint, style: 'screen' \| 'document') => string` | `engine.ts`, `invoice-document.ts` | `৳ 1,10,000.00` / `BDT 110,000.00` |
| `allocate` | `(total: bigint, weights: bigint[]) => bigint[]` | `engine.ts` `distribute` | SRS §13.1 |
| `priceSale` | `(lines: {priceMinor}[], discountMinor) => {lines: {discountMinor, amountMinor}[], subtotalMinor, totalMinor}` | `engine.ts` sale case | Validates discount < subtotal; calls `allocate` |
| `nextDeviceStatus`, `eventTypeFor` | `(from: DeviceStatus, trigger: DeviceTrigger) => DeviceStatus`; `(trigger) => DeviceEventType` | `engine.ts` adjust and others | The state machine of SRS §4 as one table of moves; throws `INVALID_DEVICE_STATE`. Each trigger has one fixed result per starting status, so a supplier-return void is two triggers, `supplier_return_voided_to_stock` and `supplier_return_voided_to_quarantine`, both recorded as the event `supplier_return_voided` |
| `saleStatusAfter` | `(lines: {closedReason}[]) => SaleStatus` | `engine.ts` | SRS §10.4 |
| `assertDateAllowed` | `({date, today, canBackdate, lastEventOn?}) => void` | `engine.ts` | FR-GEN-004 to 006. The service passes `canBackdate` (true for an Owner); the function knows nothing about roles. Rules are reported in order: not a date or in the future, backdating without the right, before the device's latest event |
| `isBusinessDate`, `compareDates`, `addDays`, `daysBetween`, `latestDate` | on `YYYY-MM-DD` strings | new | Calendar arithmetic with no clock and no time zone (ADR-0008). "Today" is always passed in |
| `variantDescription` | `({model, storage, color, region, ram}) => string` | `engine.ts` | `Model · ROM / Colour / Region / RAM`, skipping empty parts |
| `settleExchange` | `(returnValueMinor, replacementTotalMinor) => {creditMinor, customerPaysMinor, shopPaysMinor}` | new | FR-RET-007; the three worked examples of SRS §11.2 |
| `linesBelowStaffLimit` | `(lines: {amountMinor, targetPriceMinor}[], limitPercent) => number[]` | new | FR-SAL-033, in whole-number arithmetic; returns the positions of the failing lines |
| `formatInvoiceNo` | `(prefix, sequence: bigint) => string` | `engine.ts` sale case | FR-SAL-017. Five digits is the minimum width; a longer number is never cut |
| `outageSaleDate` | `({paperDate, today, deviceLastEventOn}) => BusinessDate` | new | FR-SAL-028: the paper date, or the earliest later date the rules allow |
| `buildInvoiceDocument` | `(sale, lines, payments, returns, cancellation) => InvoiceDocument` | `lib/invoice-document.ts` | The JSON of document 07 §3.3. Built with the sales module, when the invoice type exists in `packages/contracts` |
| `ageBand` | `(ageDays, boundaries) => string` | `reports.tsx` | SRS §13.4 |

### 1.2 Infrastructure services

| Service | Method | Behaviour |
|---|---|---|
| `Db` | `transaction(fn, options?)` | Runs `fn(tx)` in a `READ COMMITTED` transaction; rolls back on any thrown error and passes that error on unchanged; retries up to 3 times on deadlock or serialisation failure (four attempts in all, so `fn` must be safe to run again). `options.timeouts` is `'import'` or `'job'`, the longer limits of document 06 §7.1; `options.relaxedDurability` is for the writes whose loss costs nothing. While the connection is lent out the helper listens for errors on it, because the server can end it at any moment and an unheard error would stop the process. Idempotent commands use `Idempotency.run` instead, which wraps this. On a lost connection, a server shutdown (`57P01`) or a read-only node (`25006`) the connection is destroyed; the command is retried once only when it carries an idempotency key, otherwise the request ends with `503` (document 06 §7.1). A timeout is never retried |
| `Db` | connection `options` | Every connection the pool opens carries the session settings of document 06 §7.1 (`lock_timeout`, `statement_timeout`, `idle_in_transaction_session_timeout`, `transaction_timeout`, `timezone`), defined once as constants beside the pool |
| `Db` | `snapshot(fn)` | Runs `fn(tx)` in one `REPEATABLE READ, READ ONLY` transaction with the longer read timeout. At most 3 run at once; a further one waits up to 10 seconds, then `503`, so reports can never take the connections commands need. Used by the Dashboard, reports and exports, whose statements must agree with each other |
| `Clock` | `now()`, `today()` | Instant, and business date in Asia/Dhaka. A command reads `today()` once, at its start, and passes that date to every step |
| `Numbering` | `nextInvoice(tx)` | `UPDATE document_counters SET next_value = next_value + 1 WHERE key = 'invoice' RETURNING prefix, next_value − 1, pad_width`. Gapless; always the last lock of a command (document 06 §7). The number is padded to at least `pad_width` digits and never cut (`String.padStart`), so number 100000 prints as `BT-100000` |
| `Numbering` | `nextCode(tx, kind)`, `reserveCodes(tx, kind, n)` | Every other display code: `nextval` of that code's sequence (document 06 §4.2), formatted with its prefix. `reserve` takes `n` values in one statement. No lock, no ordering rule; may be called at any point of a command. `kind` is one of the eleven of SRS FR-GEN-016; the printed form is `formatDocumentCode` in `packages/domain` (six digits is a minimum, never a cut). `reserveCodes` takes at most 5,000, the largest import |
| `Audit` | `record(tx, {action, entityType, entityId?, reference, reason?, before?, after?}, source?)` | `AuditService` in the `audit` module, the only writer of `audit_log`. Inserts one row inside the caller's transaction with actor, request ID and IP from the request context. Work outside a request (a worker job, the recovery tool) passes `source: {requestId, actorId?}`; without it the call is refused. `action` is `thing.verb` in lower case. `before` and `after` are stored as plain JSON (`bigint` money as a number, instants as ISO text); a value that has no faithful JSON form is refused, and so is any key, at any depth, that names a password, secret, token, one-time code or backup code (document 09 §7) |
| `Idempotency` | `run(key, route, requestHash, fn)` | Owns the transaction for every idempotent command. `requestHash` is SHA-256 over the method, the resolved path with its IDs, the query string and the body (for an upload, the file's own hash). Steps: (1) `BEGIN`; (2) `INSERT INTO idempotency_keys … ON CONFLICT (user_id, key) DO NOTHING RETURNING key`, which waits if another transaction holds the same key; (3) if no row was returned, the key already exists and is committed (at most 3 requests per user may wait on one key, counted in the API process; more get `RATE_LIMITED`): `SELECT` it, return the stored status and body when route and hash match, otherwise `IDEMPOTENCY_CONFLICT`, and end; (4) otherwise call `fn(tx)`; (5) `UPDATE` the key row with the status and response; (6) `COMMIT`. If `fn` throws, the transaction rolls back and the reservation disappears with it, so the user can correct the request and send the same key again. A missing header is `IDEMPOTENCY_KEY_REQUIRED`. **As built** (`platform/idempotency`): the hash is taken over the body in a canonical form (object keys sorted at every depth), written with the method, path and sorted query as one JSON list, so no character can move between the parts. `fn` returns `{status, body}`; the body is stored as plain JSON and a value that is not (a `bigint`) fails the command. The result says whether it was a replay, and the controller sends the status it carries, so a replay answers exactly as the first time. A duplicate waits by a lock, so it waits at most `lock_timeout` (5 seconds) and is then answered `BUSY`. After a lost connection the whole run is tried once more: a first attempt that had committed is then replayed from its key; a timeout is never tried again. `readIdempotentRequest(request)` reads the user, the header, the route pattern and the hash, and is called after the body has been validated |
| `RequestContext` | `user`, `permissions`, `requestId`, `ip` | `requestId` and `ip` are set by the first middleware for every request, signed in or not, and held in an `AsyncLocalStorage`, so they follow the work without being passed along; `user` and `permissions` are added by the session guard, which names the user once with `setRequestActor`; from then on the audit writer and the request's log line carry that user. `ip` is the address the one trusted proxy reported (document 09 §2.5) |

**Lock order.** Every command below takes locks in the order defined in [06-database-design.md](06-database-design.md) §7: idempotency key, the one existing row the command changes, devices by ID, the invoice counter. The step tables are written in that order. A change that would lock in another order is a design change and needs that section updated first.

**Nothing slow inside a transaction.** Password hashing, object-storage calls and file parsing happen before `BEGIN` or after `COMMIT` (document 06 §7.1). `Idempotency.run` is entered only after the body has been parsed and validated by its schema.

**Find or create.** Where a purchase or an import creates a brand, model or variant that does not exist yet, the insert is `INSERT … ON CONFLICT (<its unique index>) DO NOTHING RETURNING *`; when nothing is returned, another request created the row a moment earlier and it is selected and used. A user never sees `BRAND_EXISTS` for something they did not type twice. This does **not** apply to a new customer or supplier: if another request has just created one with the same mobile, the unique index refuses the second (`CUSTOMER_MOBILE_EXISTS`, `SUPPLIER_MOBILE_EXISTS`) and the user picks the existing profile, as SRS FR-SAL-004 and FR-PUR-002 require.

**Used once.** An approval, an authenticator step, a backup code and a sign-in challenge are each marked used by a conditional `UPDATE … WHERE <not yet used>`; when no row is updated the request is refused.

### 1.3 Inventory primitives (the only writers of device status)

| Method | Steps |
|---|---|
| `lockDevices(tx, ids)` | `SELECT … FROM devices WHERE id = ANY($1) ORDER BY id FOR NO KEY UPDATE`, in chunks of 500 for a bulk command. Fails with `NOT_FOUND` if any is missing. Document rows (`lockSale` and the others of document 06 §7 step 1) are locked the same way |
| `transitionMany(tx, devices, trigger, on, ref)` | The set-based form of `transition`, for commands that move many phones the same way (a sale, a cancellation, a purchase void, an import undo): one `UPDATE devices SET status = $to, last_event_on = $on, version = version + 1 WHERE id = ANY($1) AND status = $from RETURNING id, version`, which must return every ID, and one multi-row insert of the events; chunks of 500. Undoing a 5,000-phone import is 20 statements, not 10,000 |
| `transition(tx, device, trigger, on, ref)` | `to = nextDeviceStatus(device.status, trigger)`; `UPDATE devices SET status = to, last_event_on = on, version = version + 1 WHERE id = $1 AND status = $from RETURNING version`, which must change one row (otherwise `INVALID_DEVICE_STATE`); insert the `device_events` row with `device_version` = the returned version |
| `createDevices(tx, source, rows)` | Bulk insert `devices` (status `in_stock`, `version` 1, `source` and its parent ID, `acquired_on` per row), `device_imeis`, `device_events` (`purchased` or `opening_stock`, `device_version` 1). Rows are inserted in chunks of 500. A unique violation on `device_imeis.imei` is rethrown as `IMEI_EXISTS` with the line's path |

### 1.4 Payment primitives

| Method | Steps |
|---|---|
| `record(tx, {kind, party, amountMinor, paidOn, target})` | Every payment is Cash (C-23), so there is no method argument and the `method` column takes its default; `Numbering.next(tx, 'payment')`; inserts `payments` and one `payment_allocations` row for the full amount, copying the payment's kind. Before inserting it checks that the kind is allowed for the target and that the party equals the target document's party; the database repeats both checks (document 06 §4.8) |
| `collectedForSale(tx, saleId)` | The `collected_minor` column of `v_sale_settlement` (document 06 §5): Σ Cash receipts allocated to the sale + its own `exchange_credit_minor` − Σ Cash refunds allocated to its returns and cancellation (less their reversals) − Σ exchange credit that its returns carried over to replacement sales. Voided returns and their credit are not counted |

### 1.5 Error mapping

One exception filter converts errors to the problem format. The conversion itself is a pure function, `toProblem(error, requestId)` in `platform/errors`, which also says how to log the error and whether to alert; the body is built from the catalogue alone, so nothing of the original error can reach a response. The log line for a failure of the system holds the error's type, its call sites and, for a database error, the SQLSTATE, the constraint, the table and the statement with its placeholders. It never holds a database error's own message or detail, nor the parameters of a query, because those quote the values a user sent. What a user caused is not logged a second time: the request's own line carries the error code.

| Source | Result |
|---|---|
| `DomainError(code, path)` | Status and message from SRS §15 |
| Zod validation failure | `422 VALIDATION_FAILED` with one entry per field. An entry carries the error code its schema names (for example `IMEI_INVALID`), otherwise `VALIDATION_FAILED`; the schema library's own wording is never sent |
| PostgreSQL unique violation (`23505`) | Mapped by constraint name, table below. A name not in the table is `500` and an alert |
| PostgreSQL check or foreign-key violation (`23514`, `23503`) | `500` and an alert: a rule reached the database without being caught by the service, which is a defect |
| Deadlock or serialisation failure | The transaction is retried up to 3 times, then `409` |
| Lock wait timed out (`55P03`) | `409 BUSY`: another user is changing the same record; the screen offers "Try again" |
| Statement, idle-transaction or transaction timed out (`57014`, `25P03`, `25P04`) | `503` and an alert. Never retried, although the last two also close the connection |
| Connection lost, shutdown or read-only node | Retried once for a keyed command, otherwise `503` (§1.2) |
| The pool gives no connection within 5 seconds | `503` and an alert: every connection is busy |
| An error of the framework itself: no such route, an unreadable body, a body over 1 MB | `404 NOT_FOUND`, `400 BAD_REQUEST`, `413 PAYLOAD_TOO_LARGE`, in the same problem format |
| Anything else | `500` with the request ID; details only in logs |

Unique constraints and their error codes. The names are those of document 06 and are asserted by the schema test (TC-DB-01).

| Constraint | Code |
|---|---|
| `device_imeis_imei_uq` | `IMEI_EXISTS` |
| `customers_phone_uq` | `CUSTOMER_MOBILE_EXISTS` |
| `suppliers_phone_uq` | `SUPPLIER_MOBILE_EXISTS` |
| `suppliers_name_uq` | `SUPPLIER_NAME_EXISTS` |
| `purchases_supplier_bill_uq` | `BILL_EXISTS` |
| `sales_invoice_no_uq`, `sales_invoice_seq_uq` | `INVOICE_NUMBER_IN_USE` |
| `sales_paper_invoice_uq` | `PAPER_INVOICE_EXISTS` |
| `sale_lines_open_device_uq` | `DEVICE_NOT_AVAILABLE` |
| `sales_approval_uq` | `APPROVAL_INVALID` |
| `sales_exchange_of_return_uq` | `LINE_NOT_RETURNABLE` |
| `supplier_returns_device_uq` | `INVALID_DEVICE_STATE` |
| `customer_returns_sale_line_uq` | `LINE_NOT_RETURNABLE` |
| `import_batches_imported_file_uq` | `IMPORT_DUPLICATE` |
| `users_login_uq` | `LOGIN_EXISTS` |
| `brands_name_uq` | `BRAND_EXISTS` |
| `models_brand_name_uq` | `MODEL_EXISTS` |
| `variants_combination_uq` | `VARIANT_EXISTS` |
| `variants_code_uq` | `VARIANT_CODE_EXISTS` |

### 1.6 Presenters and field visibility

Each read endpoint has a presenter with two views: base and `cost.view`. A view defines the columns selected, the keys that may be used to sort and filter, and the figures in `summary`; a sort or filter key outside the caller's view is rejected by the request schema as unknown. The repository query is built from the chosen set, so restricted columns are not read from the database for a user who may not see them. Row rules (own sales by `sold_by`, own purchases by `created_by`, hidden device statuses) are `WHERE` conditions added by the repository from the request context, never filters applied after the query. In the base view a device's timeline leaves out events into or out of a hidden status and `corrected` events, so a phone back in stock does not show staff that it was once written off or sent to a supplier.

## 2. Purchasing

### 2.1 `PurchasingService.create` — API-PUR-02

Replaces demo cases `purchaseEntry` and `purchase`.

```mermaid
sequenceDiagram
    participant C as Controller
    participant S as PurchasingService
    participant P as Parties
    participant K as Catalog
    participant I as Inventory
    participant M as Payments
    participant N as Numbering
    C->>S: create(cmd)
    S->>S: 1. pre-checks (no DB)
    S->>P: 2. resolveSupplier
    S->>K: 3. resolveVariant per line
    S->>N: 4. purchase number, device codes
    S->>S: 5. insert purchase
    S->>I: 6. createDevices
    S->>S: 6a. insert purchase lines
    S->>M: 7. record purchase_payment (cash)
    S->>S: 8. audit
```

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `purchase.create` | `FORBIDDEN` |
| 1 | Pre-checks without the database: 1–200 lines; `assertDateAllowed(purchasedOn)`; bill number not blank; every `imei1` (and `imei2` if given) passes `isValidImei`; no IMEI repeated within the request; rate ≥ 1; target price ≥ 1 | `DATE_INVALID`, `BACKDATE_NOT_ALLOWED`, `IMEI_INVALID`, `IMEI_EXISTS` (path of the second occurrence), `VALIDATION_FAILED` |
| 2 | `Parties.resolveSupplier(tx, ref)`. `{id}`: load; must be active. `{new}`: needs `catalog.manage`; normalise and validate mobile; look up by mobile → if found, `SUPPLIER_MOBILE_EXISTS`; look up by name → an inactive match is `SUPPLIER_INACTIVE`, an active match with another mobile is `SUPPLIER_NAME_EXISTS`; otherwise insert with a `SUP-` code and audit | `SUPPLIER_INACTIVE`, `OWNER_REQUIRED_FOR_NEW_MASTER`, `MOBILE_INVALID`, `SUPPLIER_MOBILE_EXISTS`, `SUPPLIER_NAME_EXISTS` |
| 3 | `Catalog.resolveVariant(tx, ref)` per line, memoised within the request so a new product typed on several rows is created once. `{id}`: load variant, model, brand; all must be active. `{new}`: find brand by name, model by name within brand, variants by storage + RAM + colour (+ region if given). One match → use it. Several matches and no region → `VARIANT_AMBIGUOUS`. No match → needs `catalog.manage`; create the missing brand, model, variant, each audited | `CATALOG_INACTIVE`, `VARIANT_AMBIGUOUS`, `OWNER_REQUIRED_FOR_NEW_MASTER` |
| 4 | `subtotal = Σ rate`; `total = subtotal` | |
| 5 | `Numbering.next('purchase')`; `Numbering.reserve('device', n)` once for all lines. Insert `purchases` | `BILL_EXISTS` (unique index) |
| 6 | `Inventory.createDevices` with `purchase_id`, `supplier_id`, `cost_minor = rate_minor`, `acquired_on = purchasedOn`, `last_event_on = purchasedOn` | `IMEI_EXISTS` (unique index) |
| 6a | Insert `purchase_lines`, each pointing at its device. The lines come after the devices because the line's foreign key references the device | |
| 7 | `Payments.record({kind: 'purchase_payment', amount: total, paidOn: purchasedOn, target: purchase})` | |
| 8 | `Audit.record('purchase.create', …, after: {purchaseNo, supplier, total, deviceCount})` | |

This command locks no existing row and takes no counter: its devices are new rows and all its codes come from sequences.

### 2.2 `PurchasingService.returnDevice` — API-PUR-05

Replaces demo case `supplierReturn`.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `inventory.adjust` | `FORBIDDEN` |
| 1 | `Inventory.lockDevices([id])`; load its supplier and, if it has one, its purchase. A device with no supplier is refused | `NOT_FOUND`, `SUPPLIER_UNKNOWN` |
| 2 | Status must be `in_stock` or `quarantined` | `INVALID_DEVICE_STATE` |
| 3 | `assertDateAllowed(returnedOn, …, device.last_event_on)`; reason not blank; `0 < amount ≤ device.cost_minor` | `DATE_*`, `REFUND_EXCEEDS_COST` |
| 4 | `Numbering.next('supplier_return')`; insert `supplier_returns` (`cost_minor` = device cost, settlement `refund`, `from_status` = the device's status now) | |
| 5 | `Inventory.transition(device, 'supplier_return', returnedOn, ref)` | |
| 6 | `Payments.record({kind: 'supplier_refund', party: supplier, amount, paidOn: returnedOn, target: supplierReturn})` | |
| 7 | Audit `supplier_return.create` with reason | |

The stock loss (FR-PUR-015) needs no extra write: `supplier_returns.loss_minor` is a generated column read by `v_stock_losses`.

### 2.3 `PurchasingService.void` — API-PUR-06

New in production (C-35). Undoes a purchase on the day it was entered, so a wrong cost, supplier or phone list can be corrected by entering the purchase again.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `inventory.adjust`, step-up. Idempotency | `FORBIDDEN`, `STEP_UP_REQUIRED` |
| 1 | Lock the `purchases` row (the command's one existing row). Not voided; the business date of its `created_at` in Asia/Dhaka equals today | `NOT_FOUND`, `PURCHASE_NOT_VOIDABLE` |
| 2 | `Inventory.lockDevices(all devices of the purchase)`. Each must be `in_stock` with `version = 1`: nothing has happened to it since it was received | `PURCHASE_NOT_VOIDABLE` (naming the phones) |
| 3 | Reason not blank | `VALIDATION_FAILED` |
| 4 | `UPDATE purchases SET voided_at = now(), voided_by, void_reason WHERE id = $1 AND voided_at IS NULL`; one row required | |
| 5 | For each device: `Inventory.transition(device, 'purchase_voided', purchased_on, ref)` → `voided`; `UPDATE device_imeis SET released_at = now() WHERE device_id = ANY($1) AND released_at IS NULL` | |
| 6 | `Payments.record({kind: 'purchase_payment_reversal', party: supplier, amount: total, paidOn: purchased_on, target: purchase})` | |
| 7 | Audit `purchase.void` with the reason and `after: {purchaseNo, total, deviceCount}` | |

A supplier or catalog item created inline with the purchase stays; it is master data and may be deactivated separately.

### 2.4 `PurchasingService.voidReturn` — API-PUR-07

New in production (C-35). Undoes a supplier return on the day it was entered.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `inventory.adjust`, step-up. Idempotency | `FORBIDDEN`, `STEP_UP_REQUIRED` |
| 1 | Read the return to learn its device; `Inventory.lockDevices([device])`; read the return again. It must not be voided, must have been entered today, and the device must be `returned_to_supplier` with this return's event as its latest | `NOT_FOUND`, `SUPPLIER_RETURN_NOT_VOIDABLE` |
| 2 | Reason not blank | `VALIDATION_FAILED` |
| 3 | `UPDATE supplier_returns SET voided_at = now(), … WHERE id = $1 AND voided_at IS NULL`; one row required | `SUPPLIER_RETURN_NOT_VOIDABLE` |
| 4 | `Inventory.transition(device, trigger, returned_on, ref)` → the return's `from_status`, where the trigger is `supplier_return_voided_to_stock` or `supplier_return_voided_to_quarantine` according to that status | |
| 5 | `Payments.record({kind: 'supplier_refund_reversal', party: supplier, amount: the refund, paidOn: returned_on, target: supplierReturn})` | |
| 6 | Audit `supplier_return.void` with the reason | |

The stock loss of a return below cost needs no write: `v_stock_losses` leaves out voided returns. `returnDevice` (§2.2) stores the device's status before the return in `supplier_returns.from_status`.

## 3. Sales

```mermaid
classDiagram
    class SalesController {
        +preview(body)
        +confirm(body, idempotencyKey)
        +get(id)
        +invoice(id)
        +return(id, body)
        +cancel(id, body)
    }
    class SalesService {
        +preview(cmd) InvoiceDocument
        +confirm(cmd) SaleConfirmed
        +returnLine(saleId, cmd)
        +cancel(saleId, cmd)
        -prepare(tx, cmd, lock) PreparedSale
    }
    class SalesRepository {
        +insertSale(tx, sale, lines)
        +lockSale(tx, id)
        +closeLine(tx, lineId, reason)
        +setStatus(tx, id, status)
        +findVisible(ctx, id)
    }
    class InvoicePresenter {
        +fromSale(saleId) InvoiceDocument
        +fromPrepared(p) InvoiceDocument
    }
    class InventoryService
    class PaymentsService
    class PartiesService
    class NumberingService
    SalesController --> SalesService
    SalesService --> SalesRepository
    SalesService --> InvoicePresenter
    SalesService --> InventoryService
    SalesService --> PaymentsService
    SalesService --> PartiesService
    SalesService --> NumberingService
```

### 3.1 `SalesService.prepare` (shared by preview and confirm)

Replaces demo cases `saleEntry` and `sale` up to the point of saving.

| Step | Detail | Errors |
|---|---|---|
| 1 | 1–50 lines; no `deviceId` repeated | `DEVICE_DUPLICATED` |
| 2 | Sale date: `today` (read once for the whole command), unless `outage` is present. Then the caller must be Owner; `outage.paperDate ≤ today`; paper number and reason not blank. The **sale date** of an outage sale is fixed after the devices are read in step 5: the latest of `paperDate`, `today − 7` and each device's `last_event_on`. Normally that is the paper date itself. It is the one date used for the sale, its device events and its payment; `paper_date` keeps what was written on paper | `FORBIDDEN`, `DATE_INVALID` |
| 3 | Approval, when the request carries `approvalId`: load the `sale_approvals` row, with `FOR UPDATE` when `lock` is true. This is the command's one existing row and is locked before the devices. It must be unused, unexpired, requested by this seller, and its `request_hash` must equal the hash of this request | `APPROVAL_INVALID` |
| 4 | Customer. `{id}`: load; active and not redacted; name, valid mobile and address present. `{new}`: normalise and validate; mobile must not exist. In preview nothing is inserted; in confirm the customer is inserted with a `CUS-` code (a sequence, so no lock) and audited. An exchange calls `prepare` from §3.6 with the original sale's customer | `CUSTOMER_INACTIVE`, `CUSTOMER_INCOMPLETE`, `MOBILE_INVALID`, `CUSTOMER_MOBILE_EXISTS` |
| 5 | Devices: `Inventory.lockDevices` when `lock` is true, plain read otherwise. Each must be `in_stock`; sale date ≥ `device.last_event_on` (an outage sale's date is moved forward to satisfy this, step 2, so it is never refused for it) | `DEVICE_NOT_AVAILABLE` (path of the line), `DATE_BEFORE_DEVICE_EVENT` |
| 6 | `priceSale(lines, discountMinor)` | `DISCOUNT_TOO_LARGE` |
| 6a | Staff price limit (seller is not an Owner): `staffLimitPercent` = the setting now. For each line, `amount × 100 ≥ target_price × (100 − staffLimitPercent)`, in integer arithmetic. If any line fails and step 3 found no valid approval → `PRICE_BELOW_LIMIT` with the failing lines. For an Owner `staffLimitPercent` is null | `PRICE_BELOW_LIMIT` |
| 7 | Build line snapshots: cost, target price, `variantDescription`, IMEI 1, warranty text from settings | |
| 8 | Build header snapshots: customer; business name, address, phone, warranty, terms; logo file ID | |

Returns a `PreparedSale` holding everything needed to insert.

### 3.2 `SalesService.preview` — API-SAL-02

Runs `prepare(lock = false)` in a read-only transaction and returns `InvoicePresenter.fromPrepared` with `invoiceNo: null`, `preview: true`. Writes nothing, takes no locks, uses no counter, needs no idempotency key.

### 3.3 `SalesService.confirm` — API-SAL-03

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `sales.create`. `Idempotency.run` reserves the key and opens the transaction | `FORBIDDEN` |
| 1 | `prepare(lock = true)` (lock order: the approval row if any, then devices by ID) | as §3.1 |
| 2 | `Numbering.nextInvoice()` → prefix, sequence and `invoiceNo`. This is the last lock taken | `INVOICE_NUMBER_IN_USE` (only if the counter was mis-set; guarded by settings validation) |
| 3 | If there is an approval: `UPDATE sale_approvals SET used_at = now() WHERE id = $1 AND used_at IS NULL`, one row required, and the approver must still be active and hold `sales.refund`. Insert `sales` (`invoice_prefix`, `invoice_seq`, `invoice_no`, `sold_on` = the sale date, `sold_by = user`, `staff_limit_percent`, `approval_id`, status `completed`, and for an outage sale `paper_invoice_no`, `paper_date` and `outage_reason`) and `sale_lines` | `APPROVAL_INVALID`, `DEVICE_NOT_AVAILABLE` (partial unique index backstop), `PAPER_INVOICE_EXISTS` (unique index) |
| 4 | For each device: `Inventory.transition(device, 'sale', saleDate, ref)` | |
| 5 | `Payments.record({kind: 'sale_receipt', party: customer, amount: total, paidOn: the sale date, target: sale})` | |
| 6 | Audit `sale.confirm` with `after: {invoiceNo, customer, total, deviceCount}` | |
| 7 | Return `{id, invoiceNo, invoice}` | |

Concurrency outcome: two confirmations containing the same device queue on that device's row lock in step 1. The second sees status `sold`, fails with `DEVICE_NOT_AVAILABLE`, and rolls back before taking an invoice number.

### 3.3a `SalesService.approve` — API-SAL-07

Called from the seller's session. The body names an Owner and carries that Owner's password and authenticator code, plus the sale request.

| Step | Detail | Errors |
|---|---|---|
| 1 | Rate limit: 10 approval requests per 10 minutes per seller. A seller with 3 failed approvals in the last 15 minutes (`login_attempts` with `source = 'approval'` and `requested_by` = the seller) is refused | `RATE_LIMITED`, `APPROVAL_BLOCKED` |
| 2 | Authenticate the named approver without creating a session: the password (hashing semaphore; verified before any transaction is opened) and the authenticator code (a backup code is not accepted here). The approver must be active and hold `sales.refund`. **Failure accounting differs from sign-in:** a failed approval inserts a `login_attempts` row with `source = 'approval'` and `requested_by` = the seller, and a `security_events` row `approval_failed`. It is not counted toward the approver's per-address refusal (§6.1 step 4), so a seller cannot shut the Owner out; it is counted toward the approver's all-address total, which only delays an Owner | `AUTH_INVALID`, `CODE_ALREADY_USED` |
| 3 | Run `prepare` for the sale without locks, to confirm it is otherwise valid | as §3.1 |
| 4 | Insert `sale_approvals` with `request_hash` = SHA-256 over customer, device IDs, prices and discount in canonical order, `expires_at = now + 5 min` | |
| 5 | Audit `sale.approve` with actor = the approver, and the seller, phones, prices and target prices in `after` | |

`confirm` then locks the approval row first (§3.1 step 3), marks it used with a conditional update and stores `sales.approval_id`; the unique index `sales_approval_uq` is the backstop against one approval serving two sales.

### 3.4 `SalesService.returnLine` — API-RET-01

Replaces demo case `customerReturn`.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `sales.refund`. Idempotency | `FORBIDDEN` |
| 1 | `lockSale(saleId)`; status must be `completed` or `partially_returned` | `NOT_FOUND`, `LINE_NOT_RETURNABLE` |
| 2 | Load the line; it must belong to the sale and have `closed_at is null` | `LINE_NOT_RETURNABLE` |
| 3 | `Inventory.lockDevices([line.device_id])`; status must be `sold` | `INVALID_DEVICE_STATE` |
| 4 | `verifyImei` equals one of the device's rows in `device_imeis`; remember its slot for `verified_imei_slot` | `IMEI_MISMATCH` |
| 5 | `assertDateAllowed(returnedOn, …, device.last_event_on)`; `returnedOn ≥ sale.sold_on`; `returnedOn ≥` latest payment or return date on the sale | `DATE_*`, `DATE_BEFORE_SETTLEMENT` |
| 6 | `0 ≤ value ≤ line.amount_minor`, and `value > 0` unless `line.amount_minor = 0` | `REFUND_EXCEEDS_LINE` |
| 7 | `value ≤ Payments.collectedForSale(saleId)` | `REFUND_EXCEEDS_COLLECTED` |
| 8 | `Numbering.next('customer_return')`; insert `customer_returns` (`line_amount_minor` copied; `settlement = 'refund'`, `condition`, `restocked`). `restock` with a condition other than good is refused → `RESTOCK_NOT_ALLOWED` | |
| 9 | `closeLine(line, 'returned')`; `setStatus(sale, saleStatusAfter(lines))` | |
| 10 | `Inventory.transition(device, restock ? 'customer_return_restock' : 'customer_return', returnedOn, ref)` → `in_stock` or `quarantined` | |
| 11 | If `value > 0`: `Payments.record({kind: 'customer_refund', party: customer, amount: value, paidOn: returnedOn, target: customerReturn})` | |
| 12 | Audit `customer_return.create` with reason | |

### 3.5 `SalesService.cancel` — API-RET-02

Replaces demo case `cancelSale`.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `sales.refund`. Idempotency | `FORBIDDEN` |
| 1 | `lockSale(saleId)` | `NOT_FOUND` |
| 2 | `exchange_of_return_id` must be null | `EXCHANGE_NOT_CANCELLABLE` |
| 3 | Status must be `completed` | `SALE_NOT_CANCELLABLE` |
| 4 | `Inventory.lockDevices(all line devices)`; all must be `sold` | `SALE_NOT_CANCELLABLE` |
| 5 | Reason not blank; `today ≥` latest payment date on the sale | `VALIDATION_FAILED`, `DATE_BEFORE_SETTLEMENT` |
| 6 | `refunded = Payments.collectedForSale(saleId)`; insert `sale_cancellations` | |
| 7 | Close every line as `cancelled`; `setStatus(sale, 'cancelled')` | |
| 8 | For each device: `Inventory.transition(device, 'sale_cancelled', today, ref)` → `in_stock` | |
| 9 | If `refunded > 0`: `Payments.record({kind: 'customer_refund', …, amount: refunded, target: cancellation})` | |
| 10 | Audit `sale.cancel` with reason | |

### 3.6 `SalesService.exchange` and `exchangePreview` — API-RET-03, API-RET-04

New in production (C-24). The demo did this as a `customerReturn` followed by a separate `sale`.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `sales.refund`. `Idempotency.run` (confirm only) | `FORBIDDEN` |
| 1 | `lockSale(saleId)` (plain read in preview); status `completed` or `partially_returned` | `NOT_FOUND`, `LINE_NOT_RETURNABLE` |
| 2 | Load the line to return; it must belong to the sale and be open | `LINE_NOT_RETURNABLE` |
| 3 | `Inventory.lockDevices([returned device, …replacement devices])` in one statement (plain read in preview). Returned device must be `sold`; each replacement `in_stock`; the returned device may not be among the replacements | `INVALID_DEVICE_STATE`, `DEVICE_NOT_AVAILABLE`, `DEVICE_DUPLICATED` |
| 4 | Return checks as §3.4 steps 4 to 7, with `returnedOn = today` | as §3.4 |
| 5 | `prepare` for the replacement lines with the original sale's customer (must still be active and complete) → `T` | as §3.1 |
| 6 | Domain `settleExchange(V, T)` → `{credit: min(V, T), customerPays: max(0, T − V), shopPays: max(0, V − T)}` | |
| 7 | Preview ends here: return the settlement and `InvoicePresenter.fromPrepared` | |
| 8 | `Numbering.nextInvoice()` for the replacement sale (the last lock); the `RET-` and `PAY-` numbers come from sequences | |
| 9 | Insert `customer_returns` (`settlement = 'exchange'`, condition, restocked); close the original line; update the original sale's status | |
| 10 | Insert the replacement `sales` row (`exchange_of_return_id`, `exchange_credit_minor = credit`) and its lines | `DEVICE_NOT_AVAILABLE` (index backstop) |
| 11 | Device transitions: returned device → `quarantined` or `in_stock`; replacements → `sold` | |
| 12 | Exactly one of: `Payments.record({kind: 'sale_receipt', amount: customerPays, target: replacement sale})` when `customerPays > 0`; `Payments.record({kind: 'customer_refund', amount: shopPays, target: customerReturn})` when `shopPays > 0`; nothing when both are 0 | |
| 13 | Audit `sale.exchange` with reason and `after: {returnNo, invoiceNo, returnValue, replacementTotal, credit, customerPays, shopPays}` | |

`settleExchange` is a pure function in `packages/domain` and carries the three worked examples of SRS §11.2 as unit tests. `Payments.collectedForSale` counts the credit as collected on the replacement sale and as no longer collected on the original sale (§1.4), so after an exchange both sales have `due = 0`.

### 3.7 `SalesService.voidReturn` — API-RET-05

New in production (C-34). Undoes a return on the day it was entered, so that a mistyped value, condition or destination can be corrected by entering the return again.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `sales.refund`, step-up. Idempotency | `FORBIDDEN`, `STEP_UP_REQUIRED` |
| 1 | Read the return without a lock to learn its sale and, for an exchange, its replacement sale. Lock those `sales` rows in one statement, ordered by ID. Read the return again: it must not be voided | `NOT_FOUND`, `RETURN_NOT_VOIDABLE` |
| 2 | Entered today: the business date of the return's `created_at` in Asia/Dhaka equals today | `RETURN_NOT_VOIDABLE` |
| 3 | `Inventory.lockDevices([returned device, …replacement devices])`. The returned device's latest event (`device_version = devices.version`) must be this return's event: nothing has happened to the phone since. For an exchange, the replacement sale must be `completed` and each of its devices `sold` | `RETURN_NOT_VOIDABLE` |
| 4 | Reason not blank | `VALIDATION_FAILED` |
| 5 | `UPDATE customer_returns SET voided_at = now(), voided_by, void_reason WHERE id = $1 AND voided_at IS NULL`; one row required | `RETURN_NOT_VOIDABLE` |
| 6 | Reopen the sale line (`closed_at` and `closed_reason` to null); `setStatus(original sale, saleStatusAfter(lines))` | |
| 7 | `Inventory.transition(returned device, 'return_voided', return.returned_on, ref)` → `sold`. The event carries the return's own date, so the phone's latest date does not move forward and the return can be entered again with the right date | |
| 8 | If Cash was refunded on the return: `Payments.record({kind: 'customer_refund_reversal', party: customer, amount: that refund, paidOn: the refund's date, target: customerReturn})`. The refund and its reversal fall on the same day, so that day's Cash total is what it was before the mistake | |
| 9 | Exchange only, the replacement sale is withdrawn: insert `sale_cancellations` for it (`cancelled_on` = today, reason "Exchange voided: " + the reason, `refunded_minor` = the Cash received on it); close its lines as `cancelled`; status `cancelled`; each replacement device `Inventory.transition(device, 'sale_cancelled', today, ref)` → `in_stock`; if Cash was received, `Payments.record({kind: 'customer_refund', amount: that Cash, paidOn: today, target: cancellation})` | |
| 10 | Audit `customer_return.void` with the reason and `after: {returnNo, invoiceNo, value, refundReversed, replacementInvoiceNo}` | |

After a void, both sales have `due = 0` again: the voided return and its exchange credit are counted nowhere (document 06 §5), the refund is cancelled by its reversal, and the replacement sale's receipt by its refund. A replacement sale cannot be cancelled on its own (§3.5 step 2); this is the one path that withdraws it, together with the return that created it.

## 4. Inventory

### 4.1 `InventoryService.adjust` — API-INV-09

Replaces demo case `adjust`.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `inventory.adjust`. Idempotency | `FORBIDDEN` |
| 1 | `lockDevices([id])` | `NOT_FOUND` |
| 2 | `to = nextDeviceStatus(device.status, action)` | `INVALID_DEVICE_STATE` |
| 3 | `assertDateAllowed(adjustedOn, …, device.last_event_on)`; reason not blank | `DATE_*`, `VALIDATION_FAILED` |
| 4 | `loss = action == 'write_off' ? cost : action == 'recover' ? −cost : 0` | |
| 5 | `Numbering.next('adjustment')`; insert `stock_adjustments` | |
| 6 | `transition(device, action, adjustedOn, ref)` | |
| 7 | Audit `device.adjust` with reason | |

### 4.2 Stock verification — API-INV-11 to 15

| Method | Steps |
|---|---|
| `start` | Insert `stock_verifications` with a `VER-` number |
| `setScans(id, imeis)` | Lock the `stock_verifications` row (`FOR UPDATE`); it must still be open. Split and de-duplicate input (at most 20,000 IMEIs); delete and re-insert the session's scan rows: for each IMEI look up `device_imeis`; result `matched` if the device is `in_stock`, `unexpected` if it exists in another status (store that status), `not_registered` otherwise. A device with any event created after the session's `started_at` is `changed` instead, whatever its status: it was sold, bought, returned or adjusted during the count, so it is neither missing nor unexpected. Return counts (matched counts distinct devices, so a phone scanned by both IMEIs counts once), the missing list (in-stock devices with no matched scan) and the unexpected list |
| `close(id)` | Lock the row; it must still be open. Store the missing devices as rows with result `missing` (In Stock devices with no matched scan and no event since the start); fill the five counts; set `closed_at`; audit `verification.close`. A closed session is read-only |

No method touches `devices`.

### 4.3 Queries

| Query | Design |
|---|---|
| IMEI check for the purchase scan (API-INV-16) | Domain `isValidImei` first; then `SELECT 1 FROM device_imeis WHERE imei = $1` (unique index). Returns only `valid` and `available`: no device, cost or supplier. Rate limited per user |
| Scan on New sale (API-INV-08 with `imei`) | `SELECT … FROM device_imeis JOIN devices … WHERE imei = $1 AND status = 'in_stock'` (unique index), returning the same shape as the last level of the cascade |
| Device list (API-INV-01) | One query joining `devices`, `device_imeis` (slot 1), `variants`, `models`, `brands` and, with `cost.view`, `suppliers`. Filters become indexed predicates. Search `q` matches model name, device code or IMEI (trigram) |
| IMEI search (API-INV-02) | A full 15-digit input uses `WHERE imei = $1` (unique index). A shorter input uses `WHERE imei LIKE '%' \|\| $1 \|\| '%' LIMIT 7` (trigram GIN index). Both are joined to device and variant and match either slot. Input must be 3–15 digits. Hidden statuses excluded for users without `cost.view` |
| Sellable options (API-INV-08) | `SELECT DISTINCT <next level>` over in-stock devices matching the chosen levels, excluding the IDs in `exclude`. At the last level returns `deviceId`, IMEI 1 and target price |
| Stock overview (API-INV-06) | `GROUP BY model` over devices matching the filters; `low` flag from `count(*) filter (where status = 'in_stock') <= low_stock_threshold` |

### 4.4 `InventoryService.correct` — API-INV-17

New in production (C-36). Corrects what was recorded about a phone that has never been sold.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `inventory.adjust`, step-up. Idempotency | `FORBIDDEN`, `STEP_UP_REQUIRED` |
| 1 | `lockDevices([id])`. Status `in_stock` or `quarantined`; no `sale_lines` row exists for the device, open or closed | `NOT_FOUND`, `DEVICE_NOT_CORRECTABLE` |
| 2 | At least one of `imei1`, `imei2`, `variantId` differs from the stored value; reason not blank. Each new IMEI passes `isValidImei`; the two IMEIs differ; IMEI 1 cannot be removed, IMEI 2 can (`null`) | `VALIDATION_FAILED`, `IMEI_INVALID` |
| 3 | New variant, if given: it, its model and its brand are active | `CATALOG_INACTIVE` |
| 4 | For each changed slot: release the row in force (`UPDATE device_imeis SET released_at = now() WHERE device_id = $1 AND slot = $2 AND released_at IS NULL`), then insert the new row | `IMEI_EXISTS` (unique index) |
| 5 | `Inventory.applyCorrection(tx, device, {variantId})`: `UPDATE devices SET variant_id = …, version = version + 1 RETURNING version`; insert a `device_events` row of type `corrected` (status unchanged, `event_on` = the device's `last_event_on`, `ref_type` `correction`) | |
| 6 | Audit `device.correct` with the reason, `before` and `after` limited to the changed fields | |

Cost, supplier, the acquired date and the target price recorded at purchase are never touched here. The cost and supplier of an opening-stock phone are corrected by a command of the `imports` module (§8.3), which owns the batch total that has to follow; it calls the same primitive `Inventory.applyCorrection` with `{costMinor, supplierId}`, so `inventory` remains the only module that writes a device. Every lookup by IMEI in this document reads rows in force (`released_at IS NULL`), so the old number no longer finds the phone and may be recorded on another one.

### 4.5 Target price — API-INV-18, API-INV-19

New in production (C-37). Both belong to `inventory`, which owns the phones; the variant only selects which phones.

| Method | Steps |
|---|---|
| `setTargetPrice(deviceId, price)` | Guard `inventory.adjust`, step-up, idempotency. `lockDevices([id])`; status `in_stock` or `quarantined` (`INVALID_DEVICE_STATE`); price ≥ 1; `UPDATE devices SET target_price_minor` (no status event, no version change); audit `device.target_price` with old and new price |
| `setVariantTargetPrice(variantId, price)` | Same guards. Select the IDs of the variant's devices that are `in_stock` or `quarantined`; `lockDevices` on them in ID order; re-check status under the lock and skip any that has just been sold; one `UPDATE` for the rest; one audit entry `variant.target_price` with the new price, the count and, per device, the old price. Returns the number changed. At most 2,000 devices in one command |
| `variantUsage(variantId)` (API-INV-20) | `{unsold, sold}`: counts of the variant's devices by status group. Read by the variant-edit and price-change dialogs, so `catalog` never has to count phones |

A sale stores the target price it read under its own device lock (§3.1 step 7), so a price change that commits after a sale never alters that sale's below-target flag or price-limit check.

## 5. Master data

All master-data updates follow one pattern:

1. Guard by permission.
2. Validate the body with the `contracts` schema; normalise (trim, mobile).
3. `UPDATE … SET …, version = version + 1, updated_at = now(), updated_by = $user WHERE id = $id AND version = $ifMatch RETURNING *`.
4. Zero rows: load the row; if it does not exist `NOT_FOUND`, otherwise `STALE_VERSION`.
5. Unique violation → the matching `*_EXISTS` code.
6. Audit `<entity>.update` with `before` and `after` limited to changed fields.

Creates insert with a display code from `Numbering` where the entity has one, and audit `<entity>.create`.

| Service method | Extra rules |
|---|---|
| `Parties.saveSupplier` | Name, mobile, address required |
| `Parties.saveCustomer` | Name, mobile, address required; email format; changing `isActive` needs role Owner. Saving a redacted customer with an address clears `redacted_at` and `redaction_reason` and switches the customer on, unless the same save says `isActive` false (Owner only) |
| `Parties.redactCustomer` | Owner only; reason required. One `UPDATE` with the usual `version` condition: address `''`, email null, notes `''`, `is_active = false`, `redacted_at = now()`, `redaction_reason = $reason`, `version = version + 1`, `updated_at`, `updated_by`. Audit `customer.redact` with `after: {fields: ['address', 'email', 'notes'], reason}` and no `before` values |
| `Catalog.saveBrand / saveModel / saveVariant` | ROM, RAM, colour required for a variant. Changing an existing variant's ROM, RAM, colour or region, or moving it to another model, always needs step-up (no count is taken here: `catalog` does not read `inventory`). The dialog shows how many unsold and sold phones the edit renames, from `Inventory.variantUsage` (API-INV-20) |
| `Settings.updateBusiness` | `logoFileId` must reference an image file |
| `Settings.updateInvoicing` | Prefix pattern (upper-case letters, digits, hyphen; at most 10); staff price limit 0 to 100; `nextInvoiceNumber`: lock the `invoice` counter row, then check `SELECT max(invoice_seq) FROM sales WHERE invoice_prefix = $newPrefix` (unique index) is below the new next number; otherwise `INVOICE_NUMBER_IN_USE`. The audit entry `settings.invoicing` records the old and new prefix and number; it marks the start of a new run for R-08 |
| `Settings.updateInventory` | Threshold ≥ 0; three increasing positive boundaries; suggestion lists replaced as a whole (delete and insert in the same transaction) |
| `Iam.saveUser` | Before a change that removes an owner (role change or deactivation): `SELECT … WHERE role = 'owner' AND is_active ORDER BY id FOR NO KEY UPDATE`, then count again after the lock; `LAST_OWNER` if none would remain. Deactivation deletes the user's sessions in the same transaction. A change of role to `owner` clears `paused_until`. Staff may hold only `sales.create` and `purchase.create`. A login already taken is `LOGIN_EXISTS` |

**Settings as built** (`modules/settings`; API-SET-01 to 05).

- **One row, one version.** The three sections share `business_settings.version`. `GET /settings` returns it (also as `ETag`); every edit needs it in `If-Match` (`IF_MATCH_REQUIRED`, `STALE_VERSION`), and every edit that changes anything raises it, whatever it changes: also a change of a suggestion list or of the invoice counter, which are other tables.
- **An edit** is marked `@StepUp()` and runs in one transaction: read the settings, compare the version, work out what differs from what is stored (`changeOf`). If nothing differs, the settings are returned as they are and nothing is written. Otherwise `UPDATE business_settings … WHERE id AND version = $ifMatch` (zero rows: `STALE_VERSION`), then the section's own work, then the audit entry with only the changed fields. The answer is all settings.
- **Bodies** hold only the fields to change, at least one, and no others: `currency`, `timezone`, payment methods (C-23) and custom attribute names (C-12) are refused as unknown fields.
- **Invoicing.** The staff price limit is edited here, with the warranty text and the terms. The prefix is accepted in either letter case and stored in upper case. A change of prefix or next number is made by `changeInvoiceCounter` in `platform/numbering`, which owns the counter: it locks the counter row (`FOR NO KEY UPDATE`, the last lock of the transaction, as for a sale), reads `max(invoice_seq)` for the new prefix, answers `in_use` (`409 INVOICE_NUMBER_IN_USE`, everything rolled back) unless the new next number is above it, and writes the row. What is not given stays: a new prefix alone keeps the next number, and is checked with it. The number may be moved back as far as the numbers used allow.
- **Audit.** `settings.business`; `settings.inventory`; `settings.invoicing` **only** when the prefix or the next number changed, with the old and new `invoicePrefix` and `nextInvoiceNumber` as the counter held them under the lock; a change of warranty text, terms or staff price limit is `settings.invoice_terms`. R-08 (document 06 §6) reads `settings.invoicing` as the start of a new run of numbers, so an entry of that name for a changed warranty text would let a real gap pass. One request that changes both writes both entries.
- **Inventory.** The three boundaries are sent together as `agingDays`. A suggestion list that is named is replaced as a whole (delete and insert, `sort_order` from the order given); a list that is not named is untouched; a value may be in a list once, whatever its letter case (`422`, not silently dropped).
- **Lengths:** name 1 to 120, phone up to 30, address up to 250, warranty text and terms up to 2,000 characters each; a suggestion 1 to 40 characters, at most 50 in a list.
- **Lookups** (`GET /lookups`, any signed-in user): the business name, the four lists and `Clock.today()`. Nothing else of the settings. Each list is joined by `mergeSuggestions` (`packages/domain`): the stored list as it is, then the values in use on active variants that it does not hold, compared trimmed and without regard to letter case, each once (of two spellings, the first in text order), ordered as text. The values come from `VariantsService.usedAttributeValues(tx)` of the catalog, read in the same snapshot as the settings; the settings module does not read `variants` (document 05 B.3: `settings` may ask `catalog`). "Active" is the variant's own switch, whatever the state of its model and brand. `GET /settings` and the inventory edit are not joined: they show and store only what the Owner listed.
- **The logo.** `PATCH /settings/business` takes `logoFileId`: an ID for which `FilesService.isImage(tx, id, 'logo')` is true, or `null`. Any other ID (a product image, an import file, an unknown one) answers `422` on `logoFileId`. The settings module asks the files module and does not read `files` itself. A replaced logo's file stays: an old invoice keeps the logo it was issued with.

**Brands as built** (`modules/catalog`; API-CAT-01 to 03). The other master records of the catalog and the parties follow the same shape.

- **Create.** Order: parse the body, read the idempotency key, then `Idempotency.run`: insert the brand (active, version 1, `created_by` and `updated_by` the acting user), audit `brand.create` with `after: {name}`. The service makes no check of its own for the name: `brands_name_uq` on `lower(btrim(name))` decides, also between two requests at the same moment, and its refusal is answered `409 BRAND_EXISTS` with nothing written.
- **Edit.** One transaction: read the brand (`NOT_FOUND`); compare the version with `If-Match` (`IF_MATCH_REQUIRED`, `STALE_VERSION`); work out what would change; if nothing would, answer with the brand as it is and write nothing. Otherwise `UPDATE … WHERE id = $id AND version = $ifMatch` (zero rows: `STALE_VERSION`), then audit `brand.update` with `before` and `after` of the changed fields only. A change of only the letter case of a name is a change. The audit reference is the brand's name after the edit.
- **Switching off.** A brand that has models can be switched off; its models and variants are left as they are. That an inactive brand cannot be used on a new purchase (FR-CAT-006) is checked by purchasing.
- **List.** The controller chooses the view by the caller (`purchase.create`, or role Owner) and parses the query with that view's schema, so the names view has no `includeInactive` at all. Both read the same query in a snapshot: by `lower(btrim(name))`, then `id`; `q` matches part of the name in any letter case, with `%`, `_` and `\` as ordinary characters. `modelCount` counts every model of the brand, active or not, as the demo's Brands tab does.
- **Never deleted.** There is no route that deletes, and the application's database role has no `DELETE` on `brands`.

**Models as built** (`modules/catalog`; API-CAT-04 to 07). The same shape as brands, with these additions.

- **The brand.** Create and edit read the brand through the catalog's own repository: it must exist and be active, otherwise `422` on `brandId`. On edit the check is made only when the brand changes, so a model of a switched-off brand can still be renamed, pictured or switched off, and naming its present brand in the body is no change. A model can be moved to another brand; `models_brand_name_uq` on `(brand_id, lower(btrim(name)))` decides whether the name is free there (`409 MODEL_EXISTS`), as it does for a create and a rename.
- **The image.** `imageFileId` is an ID for which `FilesService.isImage(tx, id, 'product_image')` is true, or `null`; anything else (a logo, an import file, an unknown ID) answers `422` on `imageFileId`. Checked only when it changes. The catalog asks the files module and does not read `files`. A replaced image's file stays.
- **Edit.** As for a brand: read (`NOT_FOUND`), compare the version, work out the change, write nothing when there is none, otherwise the versioned `UPDATE` and the audit entry. `imageFileId: null` removes the image; a field left out keeps its value.
- **Audit.** `model.create` with `after: {brand, name, notes, imageFileId}`; `model.update` with the changed fields only. The brand is recorded by its name (`brand`), before and after, not by its ID. The reference is the model's name after the change.
- **List and detail.** One view: every caller holds `purchase.create` and a model has no cost field. The list joins the brand, filters by `brandId` and `includeInactive`, searches the model's name and the brand's name, and orders by `lower(btrim(name))` of the model, or of the brand and then the model. `variantCount` counts every variant, active or not. The detail answers the same fields with `ETag`.
- **Switching off** a model leaves its variants as they are (FR-CAT-006 is checked by purchasing).
- **Shared with other lists:** `searchPattern` in `platform/db` builds the `LIKE` pattern of every `q` (users, audit, brands, models); `flagFilterSchema` in the contracts is the value of every yes-or-no query parameter.
- **Not built yet:** the available count in the list and the cards of the detail (document 07 §2.5).

**Variants as built** (`modules/catalog`; API-CAT-08 to 10, and the variant table of API-CAT-06). The same shape as models, with these additions.

- **The model.** Create reads the model through the catalog's own repository: it must exist and be active, otherwise `422` on `modelId`. On edit the check is made only when the model changes, so a variant of a switched-off model can still be edited.
- **Uniqueness.** The service makes no check of its own. `variants_combination_uq` on the model and the lower-cased ROM, RAM, colour and region decides whether the combination is free (`409 VARIANT_EXISTS`), for a create, a change of an attribute and a move to another model; `variants_code_uq` on the lower-cased code decides for the code (`409 VARIANT_CODE_EXISTS`). Variants without a code do not collide. An empty code is stored as `NULL`.
- **Edit and step-up.** One transaction: read the variant (`NOT_FOUND`); compare the version (`STALE_VERSION`); work out what would change; if nothing would, answer with the variant as it is and write nothing. If `modelId`, `storage`, `ram`, `color` or `region` is among the changed fields, a change of letter case only included, apply the step-up rule (`STEP_UP_REQUIRED`); then check a new model; then the versioned `UPDATE` and the audit entry. The route is not marked `@StepUp()`, because whether the rule applies depends on what the edit changes. The rule itself is one function, `assertSteppedUp(user, now)` in `modules/iam/guards/step-up.guard.ts`, which the guard of the marked routes uses too.
- **Money.** `suggestedPriceMinor` is `bigint` poisha in the service and the repository and a JSON number in the answer (`toWireMoney`).
- **Audit.** `variant.create` with `after: {model, storage, ram, color, region, code, suggestedPriceMinor}`; `variant.update` with the changed fields only. The model is recorded by its name (`model`), not by its ID. The reference is the variant's code when it has one, otherwise `variantDescription` of the variant after the change.
- **List.** One view: a variant has no cost field. The query joins the model and the brand, filters by `modelId` and `includeInactive`, and searches the brand's name, the model's name, the four attributes and the code. Order: brand, model, then ROM, RAM, colour and region, each lower-cased and compared as text (`128 GB` comes before `64 GB`), then `id`. `sort=-model` reverses the brand and the model only; `sort=code` orders by the lower-cased code with `NULL` as PostgreSQL places it (last ascending, first descending).
- **Model detail.** `ModelsService.find` adds `variants`: every variant of the model in the attribute order above, without the model and brand names.
- **Never deleted.** There is no route that deletes, and the application's database role has no `DELETE` on `variants`.
- **Used values.** `usedAttributeValues(tx)` gives the ROM, RAM, colour and region values of the active variants to the settings module for the lookups (FR-CAT-007; "Settings as built", Lookups).
- **Not built yet:** the count of phones an edit renames (API-INV-20, with inventory).

**Suppliers as built** (`modules/parties`; API-SUP-01 to 04, 08, 09). The same shape as brands, with these additions.

- **Create.** Inside `Idempotency.run`: take the next code with `nextCode(tx, 'supplier')` (a sequence, so a refused create leaves a gap in the codes, which FR-GEN-016 allows), insert the supplier (active, version 1), audit `supplier.create` with `after: {name, contactPerson, phone, address, notes}`. The service makes no check of its own for the mobile or the name: `suppliers_phone_uq` and `suppliers_name_uq` (on `lower(btrim(name))`) decide, also between two requests at the same moment. When both are taken the answer names one of them, whichever index PostgreSQL checks first.
- **The mobile.** The contract's `mobileSchema` normalises and then checks it, so the service and the database only ever see the stored form. A supplier's own mobile typed another way is therefore no change.
- **Edit.** As for a brand: read (`NOT_FOUND`), compare the version, work out the change, write nothing when there is none, otherwise the versioned `UPDATE` and the audit entry `supplier.update` with the changed fields only. The code is not a field of the body.
- **Audit.** The reference is the supplier's code. The entries hold the values, as document 09 §8 lays down for master data.
- **List.** `status` becomes a predicate on `is_active`, or none. `q` matches part of the name, the mobile or the address in any letter case; when the text is three or more digits once `normalizeMobile` has removed separators and the country code, the mobile is also matched against that form. Order: `lower(btrim(name))`, or the code by its length and then its text (so `SUP-1000000` comes after `SUP-999999`), then `id`.
- **Lookup.** The same query with `is_active` fixed to true and four columns answered. It has its own contract schema, so `status` and `sort=code` are refused there like unknown keys.
- **Views.** `GET` routes need `cost.view` and answer every field. Create and edit need `catalog.manage`; their answer is built by `savedViewFor(actor, record)`: every field for an Owner or a holder of `cost.view`, otherwise the lookup's fields with `isActive` and `version`.
- **Export** (API-SUP-09). `SuppliersService.export` gives `CsvExporter` (§7) its plan: the count and the batches come from the list's own filter and order (`selectionOf` in the repository, so the file and the screen cannot disagree), the columns are Supplier, Mobile, Address and Status, the file is `suppliers-<today>.csv`, and the audit entry is `supplier.export` with entity type `supplier`, no reference, and `after: {filters, rows}`. The route is declared before `:id` and needs `cost.view`, step-up, the export limit and the download check.
- **Never deleted.** There is no route that deletes, and the application's database role has no `DELETE` on `suppliers`.
- **Not built yet:** the cards and tabs of the profile (document 07 §2.3); `Parties.resolveSupplier` for purchases (§2.1), with purchasing.

**Customers as built** (`modules/parties`; API-CUS-01 to 04, 07, 08). The same shape as suppliers, with these differences.

- **One view.** The four routes of the list, the record, create and edit need `sales.create` and answer every field, `redactedAt` included; the reason of a redaction is answered by none. `CustomersService` takes only the caller's ID and role.
- **Create.** Inside `Idempotency.run`: `nextCode(tx, 'customer')`, insert (active, version 1), audit `customer.create` with `after: {name, phone, email, address, notes}`. Only `customers_phone_uq` can refuse; there is no unique index on the name.
- **Email.** The contract trims it, limits it to 254 characters and checks the basic format; `null` is "none". In an edit, a field left out keeps the email and `null` removes it, so the service does not read the email with `??`.
- **Edit.** Read (`NOT_FOUND`); compare the version (`STALE_VERSION`); for a redacted customer the edit is a restore (below); work out the changed fields; none: answer the customer and write nothing; `isActive` among them and the caller not an Owner: `FORBIDDEN`, the whole edit; then the versioned `UPDATE` and the audit entry `customer.update` with the changed fields only. The role is checked after the read because only a change of the switch needs it.
- **Redact** (`CustomersService.redact`, inside `Idempotency.run`; route `@OwnerOnly() @StepUp()`, which replaces the controller's `sales.create`). Read (`NOT_FOUND`); compare the version from `If-Match` (`STALE_VERSION`); already redacted: answer the customer, write nothing; otherwise the one `UPDATE` of the table above with the version condition (zero rows: `STALE_VERSION`), and the audit entry `customer.redact` with the reason in the entry's `reason` and `after: {fields: ['address', 'email', 'notes'], reason}`. The former values are never read into the entry. Two redactions at the same moment: one writes, the other is `412`.
- **Restore.** In `update`, when `redacted_at` is set: the caller must be an Owner (`FORBIDDEN`) and the body must name `address` (`VALIDATION_FAILED` on `address`). The new values are those of an edit with `isActive` true unless the body says false; `updateCustomer` sets `redacted_at` and `redaction_reason` to `NULL` in every edit, so an edited customer is never redacted. The audit entry is `customer.restore` with the changed fields, which include `isActive` when it changes. No step-up: document 09 §2.6 asks for it on redaction, not on a customer edit.
- **Audit.** The reference is the customer's code. The entries of a create, an edit and a restore hold the values, personal details included, as document 09 §8 lays down for master data; the entry of a redaction holds field names only, and earlier entries are not touched (SRS FR-CUS-007).
- **List.** As for suppliers, through the shared `matchingParty` (`repositories/party-search.ts`): name, mobile and address, and the mobile also in its normalised form. Names repeat, so the `id` that ends every order is what keeps pages stable.
- **Never deleted.** There is no route that deletes, and the application's database role has no `DELETE` on `customers`.
- **Export** (API-CUS-07). As for suppliers: `CustomersService.export` gives `CsvExporter` (§7) its plan, the count and the batches come from the list's own `selectionOf`, the columns are Customer, Mobile, Address and Status, the file is `customers-<today>.csv`, and the audit entry is `customer.export` with entity type `customer`, no reference, and `after: {filters, rows}`. Status is `Redacted` when `redacted_at` is set, otherwise `Active` or `Inactive`. The route is declared before `:id` with `@Requires("cost.view")`, which replaces the controller's `sales.create`, and with step-up, the export limit and the download check. What an entry keeps of the filters is one function for both lists (`services/described-filters.ts`).
- **Not built yet:** the cards and tabs of the profile (document 07 §2.4); `Parties.resolveCustomer` for a sale (§3.1), with sales, which is also where a redacted customer is refused a sale.

**Files as built** (`modules/files`; API-SET-06, 07; ADR-0014; document 09 §5).

- **Storage.** `StoragePort` (`put`, `get`, `delete`), provided under the token `STORAGE`. The S3 adapter uses the five `S3_*` settings with path-style addresses, two attempts and a ten-second limit on each request; it creates a missing bucket at the first write only when `NODE_ENV` is not `production`. Tests replace it with storage in memory.
- **The image rule** (`services/image.ts`, a pure function of the bytes and the purpose). The header is read first, which decodes no pixels: the format must be PNG, JPEG or WebP as `sharp` finds it from the content (so an SVG, a GIF or a renamed file is refused), one frame, at most 4,096 pixels on a side. Then the picture is decoded, turned upright by the camera's note, scaled down to 1,024 pixels on its longer side if it is a logo, and encoded again in the same format. Metadata and anything after the end of the picture do not survive. A refusal answers `422` on `file`.
- **Upload.** `FilesInterceptor` reads at most 2 MB of a part (`413 PAYLOAD_TOO_LARGE` beyond). The route is declared `@RequiresAny("settings.manage", "catalog.manage")`; the service then asks for the permission of the purpose. Order: the permission, the image rule, the SHA-256 of the re-encoded bytes, `storage.put` under `images/<purpose>/<sha256>.<ext>` (before any transaction), then one transaction: `INSERT INTO files … ON CONFLICT DO NOTHING`, select the row by purpose and hash, audit `file.upload` (purpose, type, size) when the row is new. The same picture uploaded again gives the same file. The name the browser sent is used nowhere. A storage failure answers `503` and writes no row.
- **Serving images.** `GET /files/{id}`: signed in; `assertSameOriginFetch` (`platform/http`) refuses a request without `Sec-Fetch-Site: same-origin`; the row must be an image and not deleted, and its object must exist (`404` otherwise). The answer carries the stored content type, `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=31536000, immutable` and the length.
- **Not built yet:** serving import files (Owner, password re-entry, attachment), which answers `404` until the imports module adds it; the removal of files nothing refers to.

**`Iam.saveUser` and the other user-management commands as built** (`UsersService`, `UserCredentialsService`, `services/user-changes.ts`; API-AUTH-05 to 09 and 17).

- **Password in every request.** Each changing request carries `currentPassword`, checked by `PasswordReentry.confirm` before anything else (§6.2a). The routes are not marked `@StepUp()`: the ten-minute window does not open them. A right password does count as a re-entry for the session, because it is the same check.
- **Create.** Order: parse the body, read the idempotency key, check `currentPassword`, check the password rule of document 09 §2.2 against the new user's login and name (refusals on `temporaryPassword`), hash, then `Idempotency.run`: insert the user with `must_change_password` and `temp_password_expires_at = now + 72 h`, insert the staff permissions, audit `user.create`. A repeat of an answered request therefore still needs the right password. Only create carries an idempotency key; the other commands are safe to repeat.
- **Permissions.** Staff hold `sales.create`, and `purchase.create` when `allowPurchaseEntry` is on. An Owner holds no rows. The API has no field that grants anything else. A change of role to Owner deletes the user's rows; to staff writes the staff set; the purchase switch inserts or deletes only `purchase.create`, so a permission given to an account by data is kept.
- **Edit.** One transaction: read the user (`NOT_FOUND`); compare the version with `If-Match` (`STALE_VERSION`); work out what would change; if nothing would, answer with the user as it is and write nothing. If the edit takes an active Owner away, lock the active Owner rows as above and refuse with `LAST_OWNER` when the user is the only one in the locked list. Then the `UPDATE … WHERE id = $id AND version = $ifMatch` (zero rows: `STALE_VERSION`), the permission rows, and the audit entry.
- **Sessions.** A change of role, active or purchase entry deletes all the user's sessions in the same transaction (document 09 §2.4). A change of name alone does not.
- **Audit.** One entry per edit, named by its most important change: `user.role_change`, else `user.deactivate` or `user.activate`, else `user.permission_change`, else `user.update`. `before` and `after` hold only the changed fields.
- **Reset password.** Not on oneself (`422` on `id`). Password rule against the target's login and name; hash; then one transaction: the hash, `must_change_password`, `temp_password_expires_at = now + 72 h`, `password_changed_at`; delete the target's sessions; audit `user.password_reset`. The version is not raised: a password is not a field of the edit form. An Owner's authenticator is left alone.
- **Release.** Clears `paused_until` and audits `user.release`. An account that is not paused is answered the same and nothing is written. The failures already counted are not erased: the right password signs in, and one more wrong one pauses the account again.
- **An Owner may switch off or demote themselves** when another active Owner remains; their own session ends with the change. "Active Owner" means role Owner and active, whether or not an authenticator is set up.

## 6. Access

**Building blocks** (`modules/iam/services`, built before any route). `PasswordHasher`: `hash`, `verify`, `verifyDummy`, `needsRehash`, behind one limiter of 4 running and 20 waiting. `newSessionToken()` and `hashToken(pepper, token)`. `SESSION_LIFETIMES`, `sessionExpiresAt(role, createdAt)` and `isSessionLive(session, role, now)`, the pure rule the session guard applies: live while before the absolute expiry and used within the idle time of the role the user has now. `assertPasswordAllowed` in `packages/domain` and `loginSchema` in `packages/contracts` hold the password and login rules.

### 6.1 Sign-in — API-AUTH-01, API-AUTH-10

| Step | Detail |
|---|---|
| 1 | Origin check. Client address = the single value the proxy placed in `X-Forwarded-For` |
| 2 | Throttling, from `login_attempts` (09 §2.5): this address has 20 **failed** attempts in 15 minutes → `429`. Successful sign-ins are not counted. Password longer than 128 characters → `AUTH_INVALID` without hashing |
| 3 | Load user by login. Count failures in the last 15 minutes for (user, address) and for the user across addresses |
| 4 | Refuse without checking the password when: (user, address) has 5 failures with `source = 'sign_in'` (failed approvals sent by a seller are not counted here); or the user is staff and `paused_until > now`. Verify against a dummy hash so timing matches. → `AUTH_INVALID` |
| 5 | Take a slot in the hashing semaphore (4 running, 20 waiting, else `429`). For an Owner with 30 or more recent failures, wait 3 seconds first. Verify the argon2id hash, or a dummy hash when no user was found |
| 6 | On failure: insert a `login_attempts` row; insert `security_events` (`login_failed`, with `user_id` only when the login matched a user; the typed login is never stored); if a staff account reaches 30 failures set `paused_until = now + 15 min` and raise `account_paused`. → `AUTH_INVALID` |
| 7 | Not active, or the temporary password has expired → as step 6 |
| 8 | **Staff:** create the session (step 10). **Owner without a confirmed authenticator:** create a session limited to enrolment (API-AUTH-14, 15) and password change. **Owner with one:** return `{ codeRequired: true, pendingToken }`; the pending token is random and its keyed hash is stored in `login_challenges` with the client address and a 5-minute expiry. It is not a session |
| 9 | API-AUTH-10: load the challenge by token hash; it must be unexpired, unconsumed and from the same address. Check the code against the decrypted secret for the current step ± 1 and claim the step with `UPDATE user_totp SET last_used_step = $s WHERE user_id = $u AND coalesce(last_used_step, 0) < $s` (no row updated = the code was right but its step was already used: `CODE_ALREADY_USED`, which is **not** counted as a failure, because the password and the code were both correct and the Owner only has to wait for the next code); or claim a backup code with `UPDATE user_backup_codes SET used_at = now() WHERE user_id = $u AND code_hash = $h AND used_at IS NULL`. A wrong code counts as step 6. On success the challenge is consumed with `UPDATE … WHERE consumed_at IS NULL` |
| 10 | Create a random 256-bit token; store `HMAC-SHA-256(SESSION_TOKEN_PEPPER, token)` in `sessions` with the role's absolute expiry; set the cookie `__Host-bt_session` (name and attributes are constants); insert a successful `login_attempts` row; audit `auth.login`. If the address is new for this Owner, raise `new_address` |
| 11 | Return the user, permissions and `mustChangePassword`. The answer does not carry the security notice: the web application reads it with API-AUTH-18 after an Owner signs in and whenever it loads, so there is one way to read it and sign-in does no more work (decided 2026-12-02) |

**As built** (`modules/iam`). Steps 2 to 8 are in `SignInService.signIn`, step 9 in `SignInVerifyService.verify`, and steps 10 and 11 in `SessionIssuer.issue`, which both of them end in.

- The request body is checked only for the presence of both values (`loginRequestSchema`). A login that cannot exist and a password that is too long are refused by sign-in itself with `AUTH_INVALID`, like every other refusal; a schema that judged them would answer differently.
- A refused attempt (step 4) is recorded as an attempt too, with the security event `login_refused`; a failed one as `login_failed`. The event's detail holds the reason: `unknown_login`, `wrong_password`, `inactive`, `temp_password_expired`, `paused` or `too_many_failures`.
- The `429` of step 2 writes nothing: a flood from one address must not fill the tables.
- A successful attempt is recorded when the session is created (step 10), not when an Owner is asked for the code.
- `new_address` is raised for an Owner who has signed in before and never from this address; not for the very first sign-in. "Before" reaches back 90 days, which is how long a successful sign-in is kept in `login_attempts` (document 06 §4.1): after more than 90 days away, a sign-in is treated like a first one.
- The attempt and event rows are written without waiting for a standby (06 §7.1); the session, the successful attempt and the audit entry are one ordinary transaction.
- The session cookie's `Expires` is the session's absolute expiry.

**Step 9 as built.**

- The request body is checked only for the presence of `pendingToken` and `code`. Six digits are treated as an authenticator code; anything else is read as a backup code, in any letter case, with spaces and hyphens ignored.
- The limits of steps 2 to 5 apply to the second step as well: the address limit (`429`), five failures for the account from the address, and the 3-second delay for an Owner with 30 recent failures. Without them the six digits could be guessed without end.
- A refusal is recorded like a refusal of the first step: a failed `login_attempts` row and a `login_failed` event whose detail holds the reason, `challenge_invalid` (unknown, expired, used, from another address, or the user is no longer an active Owner with an authenticator), `wrong_code`, or `secret_unreadable` (the stored secret does not open under the current `TOTP_ENCRYPTION_KEY`); `login_refused` with `too_many_failures`. The user is named when the pending token belonged to one.
- A wrong code does not use the challenge up: the Owner may try again with the same pending token until it expires or the fifth failure.
- The claim of the code, the consumption of the challenge, the session, the successful attempt and the audit entry are one transaction. When two requests race for one challenge, the loser's transaction is undone, so a backup code it had claimed is not spent.
- The audit entry `auth.login` of a second step carries `after: { signedInWith: "authenticator" | "backup_code" }`, so the Owner can see when a backup code was used. The code itself is recorded nowhere.

### 6.2 Session guard (every request)

Compute `HMAC-SHA-256(SESSION_TOKEN_PEPPER, token)` of the cookie token; load the session and user by that value in one query; reject if missing, past absolute expiry, idle longer than the role's idle timeout (Owner 30 minutes, staff 2 hours), or the user is inactive. Update `last_seen_at` at most once a minute. If `must_change_password` is set, allow only sign-out, `GET /auth/me` and the password change (`PASSWORD_CHANGE_REQUIRED` otherwise). An Owner without a confirmed authenticator is allowed only enrolment (`SECOND_FACTOR_REQUIRED` otherwise).

Downloads (exports, files, invoice data) additionally require `Sec-Fetch-Site: same-origin`.

**As built.** The guard is registered for every route (`APP_GUARD`). A route is marked with `@Public()`, `@AllowedBeforePasswordChange()` or `@AllowedBeforeSecondFactor()` (`platform/access`); a route with no marking needs a signed-in user with nothing left to do first, so a forgotten marking closes a route and never opens one. A cookie value that does not have the shape of a token is refused without a database query. The guard names the user in the request context (audit entries, the log line) and attaches them to the request for `@CurrentUser()`. When both restrictions apply, the password change is asked for first. An Owner without a confirmed authenticator may also sign out and read `GET /auth/me`, so that the web application can show the enrolment screen.

**Three guards, in this order, for every request** (`modules/iam/guards`): the session guard (who is it), the permission guard of §6.3 (may they), and the step-up guard of §6.2a (was the password entered recently enough). A user who may not do something is therefore told `FORBIDDEN` and is not asked for a password first.

**Origin check.** An Express middleware placed before the body is read: a request that is not `GET`, `HEAD` or `OPTIONS` must carry an `Origin` header exactly equal to `APP_BASE_URL`; otherwise `403 FORBIDDEN`, and a `forbidden` security event with the reason and the method. It applies to sign-in and to every other route, public or not.

### 6.2a Step-up guard — API-AUTH-11

`POST /auth/step-up` verifies the password (same hashing semaphore as sign-in) and sets `sessions.stepped_up_at = now()` and `step_up_failures = 0`. A wrong password increments `sessions.step_up_failures`; at five the session is deleted and the user signs in again. These failures write no `login_attempts` row, so mistyping at re-entry can never refuse the Owner's sign-in. A route marked ⚿ is refused with `STEP_UP_REQUIRED` unless `stepped_up_at` is within the last 10 minutes. The guard runs after the permission guard and before the idempotency reservation, so a refused request reserves no key and can be repeated with the same one.

**Asked every time.** User management (API-AUTH-06 to 09 and API-AUTH-17) does not rely on the 10-minute window: each request carries `currentPassword`, which is verified and counted exactly as a re-entry. An Owner who re-entered the password for a refund and stepped away has therefore not left user creation or password resets open.

**As built** (`PasswordReentry`, `StepUpGuard`).

- A route is marked `@StepUp()`. The guard reads `stepped_up_at` from the session row the session guard loaded for this request; nothing is cached between requests.
- `POST /auth/step-up` answers 204. A wrong password answers `422 VALIDATION_FAILED` on the field `password` and leaves an earlier re-entry of the session valid. The fifth wrong one deletes the session in the same transaction that counts it and answers `401 AUTH_REQUIRED`; the dead cookie is refused from then on.
- The count is raised by one conditional statement (`step_up_failures = step_up_failures + 1 … RETURNING`), so several wrong passwords sent at the same moment are each counted and the session ends once.
- The verification goes through the same hashing limit as sign-in (`429` beyond it).
- `PasswordReentry.confirm(user, password, field)` is the one implementation, used by step-up, by the password change, and by the requests that carry the password every time. It is `check` (verify, and count a wrong one) followed by `succeed` (record the re-entry and reset the count). A request that must prove more than the password (the replacement of an authenticator, §6.2b) calls `check`, then `fail` or `succeed` itself, so that a right password does not wipe the count while the rest is still wrong.

### 6.2a-1 Changing one's own password — API-AUTH-04

| Step | Detail |
|---|---|
| 1 | Guard: signed in. Allowed while `must_change_password` is set, and for an Owner who has no authenticator yet |
| 2 | Check `currentPassword` as a re-entry (§6.2a): a wrong one is counted in the session and the fifth ends it. `422` on `currentPassword` |
| 3 | `newPassword` equal to `currentPassword` → `VALIDATION_FAILED` on `newPassword`: a temporary password cannot be "changed" to itself |
| 4 | The password rule of document 09 §2.2 (`assertPasswordAllowed`): length → `VALIDATION_FAILED`; the login name, the display name, the shop's name or a common password → `PASSWORD_TOO_COMMON`; both on `newPassword` |
| 5 | Hash the new password, outside any transaction |
| 6 | One transaction: `UPDATE users SET password_hash, must_change_password = false, temp_password_expires_at = NULL WHERE id = $u AND password_hash = $old` (no row = the password was changed by another request meanwhile, refused); delete the user's other sessions; give this session a new token and set `stepped_up_at`; audit `auth.password_change` |
| 7 | Set the session cookie with the new token; return the user with `mustChangePassword: false` |

### 6.2a-2 Own sessions — API-AUTH-12, 13

`GET /auth/sessions` returns the user's sessions that are still live (not past their absolute end, not idle too long for the user's role), the most recently used first, with `isCurrent` on the one the request came in on. A token or its hash is never part of it. `DELETE /auth/sessions` (⚿) deletes every session of the user but this one, returns how many, and writes the audit entry `auth.sessions_ended`.

### 6.2b Second factor — API-AUTH-14 to 17

| Method | Steps |
|---|---|
| `enrol` | Owner only (`FORBIDDEN` for staff). Generate a 160-bit secret; store it encrypted with `confirmed_at` null (replacing any unconfirmed one); return the secret and the `otpauth://` URI once. When a confirmed authenticator already exists (a new phone), the request must carry `currentPassword` and a current authenticator code or a backup code; the old secret keeps working until the new one is confirmed, and confirmation replaces it and all old backup codes |
| `confirm` | Check a code against the stored secret; set `confirmed_at`; generate 10 backup codes (each 10 random characters), store their keyed hashes (key derived from `TOTP_ENCRYPTION_KEY`, not the session secret), return them once; audit `auth.totp_enrolled` |
| `regenerateBackupCodes` | ⚿. Owner with a confirmed authenticator (`SECOND_FACTOR_REQUIRED` otherwise). Lock the `user_totp` row, delete the old set, create a new one, return it once; audit `auth.backup_codes_regenerated`. The lock makes two requests at the same moment leave one set |
| `resetTotp(userId)` | ⚿, `users.manage`, not on oneself. Delete the target's `user_totp` and backup codes and all their sessions; audit `user.totp_reset`; the target must enrol again at next sign-in |

**As built** (`SecondFactorService`, Part 6c: `enrol` for a first enrolment and `confirm`).

- Codes are RFC 6238 with HMAC-SHA-1, 6 digits and a 30-second step, computed with the platform's own cryptography (`services/totp.ts`) and proved against the RFC's published values. The `otpauth://` URI names the issuer "Brother Telecom" and the Owner's login name.
- The stored secret is nonce (12 bytes), ciphertext and tag (16 bytes). The user's ID is bound in as associated data, so a stored value copied onto another user's row does not open.
- A backup code is 10 characters from capital letters and digits without `0`, `O`, `1`, `I` and `L`.
- `confirm` uses up the step of the code that completed enrolment, so the same code cannot then sign in. It confirms only the secret the code was checked against: of two confirmations at the same moment one succeeds and one set of backup codes exists.
- A wrong code at `confirm`, or a `confirm` with no enrolment started, answers `422 VALIDATION_FAILED` on the field `code`. These are not counted or throttled: the secret being confirmed was just shown to that same session, so guessing its code gains nothing.
- Both routes are marked for an Owner who has no authenticator yet, and not for a user who must first change the password: the password change comes first.
- **`resetTotp` as built:** the acting user's password is in the request (not the ten-minute window). Refused on oneself and for a staff account (`422` on `id`). It deletes the target's `user_totp` row, backup codes, pending sign-in challenges and sessions in one transaction, so a sign-in that was waiting for its code cannot be finished. For an Owner who has no authenticator yet it only ends the sessions.
- **Replacing a confirmed authenticator, as built** (FR-AUTH-024; `SecondFactorService`, `services/second-factor-proof.ts`). The new secret waits in `user_totp.pending_secret_encrypted` (document 06 §4.1); sign-in never reads it.
  - **Start** (`enrol` with a confirmed authenticator): both `currentPassword` and `code` are required (`422` on the missing field). The password is checked with `PasswordReentry.check`, which counts a wrong one but does not yet forget earlier mistakes. The code is judged exactly as at sign-in (`readProof`): six digits against the confirmed secret, within one step either way; anything else as a backup code. In one transaction the proof is used up (`claimProof`: the step, or the backup code) and the new secret stored as pending, in place of an earlier pending one. A wrong code is counted in the session with `PasswordReentry.fail`, like a wrong password; only when both were right does `succeed` reset the count and record the re-entry. So five wrong codes end the session however right the password, and codes cannot be guessed without end. A code whose step was already used answers `CODE_ALREADY_USED` and is not counted. The start writes no audit entry, as the start of an enrolment writes none.
  - **Finish** (`confirm`): the code is checked against the pending secret. One transaction: `UPDATE user_totp SET secret_encrypted = $p, pending_secret_encrypted = NULL, pending_created_at = NULL, confirmed_at = now, last_used_step = $step WHERE user_id = $u AND pending_secret_encrypted = $p` (zero rows: another request confirmed or replaced it, answered as a wrong code); the ten new backup codes replace the old set; the Owner's other sessions are deleted; audit `auth.totp_replaced`. A code of the old authenticator does not confirm.
  - A pending secret does not expire: it can only have been created with the password and a code, and starting again replaces it. `resetTotp` and the recovery tool delete the row, and the pending secret with it.

### 6.2c Owner recovery tool

A command in the API image, run on the server with the application database role: `owner:recover --login <name> --operator <name>`. It refuses unless the named account is an active Owner. In one transaction it sets a random temporary password (printed once to the operator's terminal), `must_change_password`, `temp_password_expires_at = now + 72 h`; deletes the account's `user_totp`, backup codes and sessions; and writes an audit entry `auth.owner_recovered` with the operator's name as the reason. The entry appears in every Owner's security notice. The identity check that precedes it is in document 09 §2.1 and is a human procedure, not something the tool can verify.

**As built** (`modules/iam/recover-owner.ts`, entry file `src/recover-owner.ts`). The command is `node dist/recover-owner.js --login <name> --operator <name>`, also the package script `owner:recover`. It is plain functions with their own database pool, like the first-Owner command; the web application has no route to it.

- It refuses, and changes nothing, unless the login names an active Owner (`not_an_active_owner`; also for a staff account, an Owner who is switched off and an unknown login) and the operator's name is 1 to 80 characters (`operator_required`). The account is read again inside the transaction.
- The temporary password is 20 random characters of the backup-code alphabet (no look-alike letters). It is hashed before the transaction, written once to the terminal (standard output), and never to the log or the audit entry.
- One transaction: the hash, `must_change_password`, `temp_password_expires_at = now + 72 h`, `password_changed_at`, `updated_by` null; delete `user_totp` (with a pending secret), the backup codes, the pending sign-in challenges and the sessions; audit `auth.owner_recovered` with no actor, the operator's name as `reason`, and a request ID `recover-<id>`. If the audit entry cannot be written nothing is changed.
- It does not touch the role, the active flag or anything else of the account.

### 6.2d Security notice — API-AUTH-18, 19

The notice shows an Owner what happened in the shop that they must know about, since they last acknowledged it. It is built from `audit_log` (actions `user.create` with role owner, `user.role_change`, `user.permission_change`, `user.password_reset`, `user.totp_reset`, `auth.owner_recovered`), from `security_events` (`new_address`, `account_paused`, `owner_delayed`, `approval_failed`, `clock_drift`) and from `job_runs` rows with status `failed` for the reconciliation and audit-digest jobs, for rows newer than the Owner's `notices_acknowledged_at`. Acknowledging sets that column and is audited.

**As built** (`NoticesService`, `services/notice-lines.ts`, `repositories/notice.repository.ts`).

| Line `kind` | From | One line for each |
|---|---|---|
| `owner_created` | audit `user.create` whose `after.role` is `owner` | entry |
| `role_changed`, `permission_changed`, `password_reset`, `authenticator_reset` | audit `user.role_change`, `user.permission_change`, `user.password_reset`, `user.totp_reset` | entry |
| `owner_recovered` | audit `auth.owner_recovered`; its `reason` is the operator | entry |
| `new_address`, `account_paused`, `owner_delayed`, `approval_failed`, `clock_drift` | `security_events` of that kind | kind, account and shop day (Asia/Dhaka), with a `count` and the time of the latest |
| `job_failed` | `job_runs` with status `failed` for `reconciliation` or `audit_digest` | run |

- **Who sees what.** Every Owner sees every line of the shop, their own actions included (with themselves as `actor`): if someone else used their open session, they must see it. Each Owner has their own mark, `users.notices_acknowledged_at`. An Owner who never acknowledged sees what happened since their account was created.
- **A line** carries `kind`, `occurredAt`, `count`, `account` and `actor` (each `id`, `name`, `login`, or null), `role` (the role after, for a new Owner and a role change), `operator` (recovery tool) and `job`. It carries no network address and nothing of a request; the audit history has the detail.
- **Reading.** Three reads in one `Database.snapshot`, each newest first and at most 200 lines: `AuditService.entriesByAction` for the audit history and `failedRuns` (`platform/jobs`) for the job runs, because a module does not query a table it does not own (document 05 B.3); `iam` reads its own `security_events` and the names. The window starts one millisecond after the mark, because a time reaches the screen and comes back with millisecond precision.
- **Acknowledging** (`POST /auth/notices/acknowledge` with `through`, the time of the newest line shown). The time is not taken on trust: in one transaction the lines up to `through` are read again, and the mark is set to the time of the newest line that exists there, by `UPDATE users SET notices_acknowledged_at = $t WHERE id = $u AND (notices_acknowledged_at IS NULL OR notices_acknowledged_at < $t)`. So a request cannot put the mark in the future to hide what happens next, what happened after the Owner looked stays in the notice, and the mark never moves back. When the mark moved, audit `auth.notices_acknowledged`; when there was nothing to acknowledge, nothing is written.
- **Two clocks.** The audit history is timed by the database, security events and job runs by the application server. The notice orders and marks by those times as they are stored, so the two servers' clocks should agree; the clock check (§9) watches that.
- **Not lines:** a replaced authenticator, a deactivation, a release, a new staff account. Document 09 §2.7 does not list them; they are in the audit history.

### 6.2e Policy-violation reports — API-SET-08

As built (`PolicyReportsController`, `PolicyReportsService`, `services/policy-report.ts` in `modules/iam`, which owns `security_events`; document 09 §4 and §7; threat T-17).

- **Who.** The route is `@Public()`. The origin check applies as to every route: a browser sends `Origin` with a report from the application's own pages, and a report from anywhere else is refused `403` before its body is read.
- **Body.** A JSON parser of its own, placed before the general one, reads a request to this path whose content type is `application/reports+json`, `application/csp-report` or `application/json`, up to 8,192 bytes (`413` beyond). The path is compared without regard to letter case or a closing slash, as the router matches it, so no spelling of the address gets the general limit of 1 MB. Any other content type is not read, and the empty body answers `422`.
- **Limit.** `@nestjs/throttler`, on this route only, keyed by the client's address: 60 requests in a minute, counted in the API process. An address that goes over is refused `429 RATE_LIMITED` for the next minute. A request counts when its body could be read, also when it then turns out not to be a report (`422`). One the origin check or the body parser refused (`403`, `413`, `400`) was turned away earlier and is not counted; it stores nothing.
- **Shape.** `cspReportRequestSchema` (`packages/contracts`) reads both formats into one list of violations. In a list, a report of another type, or a violation report whose body cannot be read, is passed over; a body that is neither format answers `422`.
- **Storing.** The first 10 violations of a request become `csp_report` rows in `security_events`, in one transaction with relaxed durability, with the client's address, the application's time and no user, also when the sender is signed in. Nothing is written to the audit history or to the log.
- **What is kept** in `detail`, each as text: `directive` (the name only, at most 100 characters; `unknown` when the report names none), `blocked` and `source` (an `http`, `https`, `ws` or `wss` address as origin and path; an address of another scheme as the scheme alone; other text up to its `?` or `#`; at most 200 characters), `document` (the path only), `line` (a whole number from 1 to 10,000,000), `disposition` (`enforce` or `report`). Control characters are removed. **Not kept:** the query and fragment of any address, the script sample, the referrer, the policy, and the body itself.
- **Answer.** `204` with no body.
- **Not shown** in the Owner's security notice (§6.2d). There is no screen and no alert for these rows yet; they are read from the table.

### 6.3 Permission guard

Each route declares its permission with a decorator. A route without a declaration is rejected at start-up (deny by default). Role `owner` passes every check.

**As built** (`platform/access`, `PermissionGuard`, `RouteDeclarationsCheck`).

| Declaration | Meaning | In document 07 |
|---|---|---|
| `@Public()` | No session needed | `public` |
| `@SignedIn()` | Any signed-in user | `any` |
| `@Requires("users.manage")` | Role Owner, or the permission is stored for the user | the permission's name |
| `@OwnerOnly()` | Role Owner; no permission replaces it (SEC-12) | `owner` |

- A declaration on a method wins over one on its controller.
- When the application starts, every route is read. A route with no declaration, or with more than one, or one that is public and marked `@StepUp()`, stops the start; the error names every such route as `Controller.method`.
- A refusal answers `403 FORBIDDEN` and does not say what was missing. A refused request that would change something (not `GET`, `HEAD` or `OPTIONS`) is recorded as a `forbidden` security event with the user, the method and the route pattern; a refused read is not recorded.
- Permissions are read from the database with the session on every request, so a grant or a withdrawal counts from the next request.

## 7. Reporting

Each report is one SQL statement for the page and one for the totals, both built from the same filter clause and run inside one `Db.snapshot`, so they cannot disagree. Sums are cast back to `bigint`. Date filters on a timestamp column (the audit history) are converted explicitly: `occurred_at >= ($from::date::timestamp AT TIME ZONE 'Asia/Dhaka')` and `< (($to::date + 1)::timestamp AT TIME ZONE 'Asia/Dhaka')`.

| Report | Source | Notes |
|---|---|---|
| Stock Summary, Stock Aging | `v_stock_summary` | Age = `$today − acquired_on`, where `$today` is the business date passed in from `Clock`; the band is computed in SQL from the three `business_settings.aging_days_*` columns |
| Purchase Report | `purchases` + `v_purchase_settlement` | Product filter: `EXISTS` on the purchase's devices (the variant is held on the device). Voided purchases are listed, marked, with total 0 |
| Sales Report, Gross Profit | `v_financial_events` joined to sale, customer, variant, model | Below-target flag: `kind = 'sale' AND amount < target_price snapshot`. Stock losses card: `SUM(loss_minor)` from `v_stock_losses` for the date range |
| Daily Payment Summary | `payments` joined to the document each settles | Second query: `GROUP BY paid_on, direction` for the totals block. A payment whose document is voided, and every reversal kind, are excluded from the rows and both totals and returned as a separate `voided` list (SRS FR-RPT-011). `enteredLater` is true when the business date of `created_at` is after `paid_on` |
| Dashboard | `v_financial_events`, `devices`, `purchases`, `suppliers` | One endpoint running its queries one after another in one `Db.snapshot` (a connection runs one statement at a time) |

Exports run in a `Db.snapshot` and stream rows from a cursor through the CSV writer or `exceljs` streaming workbook, applying the same filters without paging. The row count is taken first in the same snapshot; above 100,000 the export is refused (`EXPORT_TOO_LARGE`) before a byte is sent. CSV cells are escaped as in SRS FR-RPT-003.

**Exports as built** (`platform/http`, `packages/domain/src/exports/csv.ts`; used by the audit history, the supplier list and the customer list).

- **One piece for every export.** `CsvExporter.run(plan, sink)` (`platform/http/csv-export.ts`) holds the steps below and their order. A list gives it a plan: `fileName`, `header`, `count(tx)`, `rows(tx, {offset, limit})` answering the cells of one batch, and `record(tx, rows)`, which writes the list's audit entry. The exporter writes every cell through `csvLine`, so no list can leave a formula unescaped. The sink is `csvSinkOf(response)` in a route; the services know nothing of HTTP.

- **Order of the checks.** The permission guard; the step-up guard (`STEP_UP_REQUIRED`); `@ExportLimit()`, which counts 10 exports in 10 minutes for each signed-in user, one count across every export of the application (`429 RATE_LIMITED`; kept in the API process with `@nestjs/throttler`); then, in the route, `assertSameOriginFetch` and the query's schema. A request the first two guards refuse is not counted.
- **Reading.** One `Db.snapshot`. The rows are counted; above `EXPORT_MAX_ROWS` (100,000) the answer is `EXPORT_TOO_LARGE`. The rows are then read in batches of 1,000 with `LIMIT` and `OFFSET` in the list's order, which is stable inside one snapshot, and each batch is written to the response before the next is read, waiting for the connection to take it. No database cursor is used. If the reader goes away, reading stops.
- **The audit entry** `<list>.export` (`audit.export`, `supplier.export`, `customer.export`) is written in a transaction of its own after the count and before the first byte: `after` holds `filters` (those that were given) and `rows`. A download that breaks afterwards leaves the entry, which is the safe side. Because the snapshot is older than the entry, an export never contains itself.
- **The file.** `CSV_BYTE_ORDER_MARK`, a header line and one `csvLine` for each row (`@bt/domain`): a cell beginning with `=`, `+`, `-`, `@`, tab or carriage return gets a leading apostrophe; a cell with a comma, a quote or a line break is quoted and its quotes doubled; lines end with CRLF. Sent as `text/csv; charset=utf-8` with `Content-Disposition: attachment` and a name the application makes (`audit-history-<today>.csv`, `suppliers-<today>.csv`, `customers-<today>.csv`), `Cache-Control: no-store` and `nosniff`. A time is written in shop time as `YYYY-MM-DD HH:MM:SS`. A mobile is written as it is stored (SRS FR-RPT-003).

**Audit history as built** (`modules/audit`: `AuditController`, `AuditHistoryService`, `repositories/audit.repository.ts`; API-AUD-01 to 03).

- **Filter.** `from` and `to` are days of the shop: entries from the start of `from` (midnight Asia/Dhaka) to just before the start of the day after `to`. `action` and `actorId` are compared exactly. `q` is looked for with `ILIKE` in `reference`, `action` and `reason`, with `%`, `_` and `\` escaped. The user's name is not searched: the user is chosen with `actorId`.
- **Order.** `occurred_at`, then `id`, both in the direction asked (newest first by default), so entries of one instant keep one order across pages.
- **List and detail** each run in one `Db.snapshot`. The names of the actors come from the access module (`namesOfUsers`), not from a join on `users`. The list carries no `before`, `after`, `requestId` or `ip`; the detail carries all four, the address as text without a mask. An unknown ID answers `404`.
- **Reading writes nothing**; only the export writes its entry. `AuditService.record` stays the only writer of `audit_log`.
- **Who.** `settings.manage`, which in version 1 only an Owner holds (document 09 §3.1). Before a staff account is ever given it, note that `before` and `after` can hold cost fields.

## 8. Imports — API-MIG-01

| Step | Detail |
|---|---|
| 1 | Guard: role Owner. Parse the file (CSV or XLSX) into rows with line numbers |
| 2 | Validate each row with the same schema and domain functions as the matching screen; collect all errors. A 14-digit IMEI gets the message that a leading zero may have been dropped by the spreadsheet. For supplier, catalog and customer files, each row is compared with what exists: identical to an existing record → skipped and counted as "already present"; same name or mobile as an existing record but other details → an error naming the difference. An import never overwrites a record |
| 3 | Dry run: return the error report and counts; write nothing |
| 4 | Real run with errors: `IMPORT_INVALID` with the report; write nothing |
| 5 | Store the uploaded file in object storage (before any transaction; document 06 §7.1) |
| 6 | Real run without errors, in one transaction with the import timeouts: insert the `files` row and the `import_batches` row (`IMP-` number); suppliers, catalog and customers through the master-data services; opening stock follows §8.1; set the batch `imported` with its counts; audit `import.<kind>` with file name, fingerprint and counts. The stored idempotent response holds the batch ID and counts only |

Before step 1 the upload is checked: size ≤ 5 MB (`IMPORT_TOO_LARGE`); a CSV must be valid UTF-8, with or without a byte-order mark (`IMPORT_ENCODING`, with the instruction to save as "CSV UTF-8"); the SHA-256 of the content is computed; if an `imported` batch of the same kind has that fingerprint the request is refused (`IMPORT_DUPLICATE`). XLSX files are read with a streaming parser limited to the first sheet, 5,000 data rows, 20 columns, 1,000 characters per cell and 50 MB of decompressed content; a file beyond any limit is refused without being loaded into memory.

A dry run inserts an `import_batches` row with status `validated` or `failed` in its own short transaction, so the history shows every attempt. A failed real run rolls back all business rows and then records the batch as `failed` in a separate transaction. Every attempt has its own `IMP-` number. Parsing and row validation (steps 1 to 4) run outside any transaction.

### 8.1 Opening stock — `ImportsService.importOpeningStock`

Opening stock does **not** call `PurchasingService.create`. It creates no purchase, no purchase line and no payment.

| Step | Detail | Errors |
|---|---|---|
| 1 | Validate every row with the domain functions: IMEI format and Luhn, no IMEI repeated in the file, cost ≥ 1 (required), target price ≥ 1, `acquired_on ≤ counted_on ≤ today` | Row errors in the report |
| 2 | Resolve each distinct supplier (optional per row) and each distinct variant through `Parties` and `Catalog`, memoised; new ones are created and audited | `SUPPLIER_INACTIVE`, `CATALOG_INACTIVE`, `VARIANT_AMBIGUOUS` |
| 3 | Check all IMEIs against `device_imeis` in one query (`WHERE imei = ANY($1)`), so existing ones are reported with their row numbers before any insert | `IMEI_EXISTS` per row |
| 4 | The `import_batches` row already exists from §8 step 6 (`IMP-` number, `counted_on`, `file_sha256`, status not yet `imported`) | |
| 5 | `Numbering.reserve('device', n)`: all device codes in one statement | |
| 6 | `Inventory.createDevices(tx, {source: 'opening_stock', openingBatchId}, rows)` with `cost_minor`, `target_price_minor`, `acquired_on` and `last_event_on` from each row; event type `opening_stock`, event date = `acquired_on` | `IMEI_EXISTS` (unique index, if another transaction inserted meanwhile) |
| 7 | `Numbering.next('opening')` → `opening_no`; set it with `total_cost_minor`, `success_count`, `status = 'imported'`; audit `import.opening_stock` | `IMPORT_DUPLICATE` (partial unique index, raised here because it covers imported rows only) |

At 5,000 rows this is about 10,000 device and IMEI inserts in 20 chunked statements, which fits one transaction comfortably. The reconciliation in document 12 §7 compares the batch totals with the file.

### 8.2 `ImportsService.voidOpeningStock` — API-MIG-04

New in production (C-38). Undoes an imported opening-stock batch, so a corrected file can be imported instead. It replaces a database restore as the way back on cutover night.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: role Owner, step-up. Idempotency. Runs with the import timeouts | `FORBIDDEN`, `STEP_UP_REQUIRED` |
| 1 | Lock the `import_batches` row (the command's one existing row). Kind `opening_stock`, status `imported` | `NOT_FOUND`, `IMPORT_NOT_VOIDABLE` |
| 2 | `Inventory.lockDevices(all devices of the batch)`, in chunks of 500 in ID order. Each must be `in_stock` with `version = 1`: nothing has been recorded on it since the import. There is no same-day limit | `IMPORT_NOT_VOIDABLE` (with the number of phones that prevent it and the first twenty) |
| 3 | Reason not blank | `VALIDATION_FAILED` |
| 4 | `UPDATE import_batches SET status = 'voided', voided_at = now(), voided_by, void_reason` | |
| 5 | `Inventory.transitionMany(devices, 'opening_stock_voided', each device's acquired_on, ref)` → `voided`; release their `device_imeis` rows in one statement per chunk | |
| 6 | Audit `import.void` with the reason and `after: {batchNo, openingNo, deviceCount, totalCost}` | |

No payment is involved: opening stock never had one. Suppliers and catalog items the import created stay. The same file can be imported again, because the fingerprint rule covers batches whose status is `imported`.

### 8.3 `ImportsService.correctOpeningDevice` — API-MIG-05

New in production (C-38). Corrects the cost or the supplier of an opening-stock phone. It lives in `imports` because the batch's total cost, which this module owns, must follow the phone's cost.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: role Owner, step-up. Idempotency | `FORBIDDEN`, `STEP_UP_REQUIRED` |
| 1 | Read the device without a lock; its `source` must be `opening_stock`. Lock its `import_batches` row (lock order step 1, the same first lock as undoing the import, so the two cannot deadlock); the batch must be `imported` | `NOT_FOUND`, `DEVICE_NOT_CORRECTABLE` |
| 2 | `Inventory.lockDevices([id])`. Status `in_stock` or `quarantined`; no `sale_lines` row exists for the device | `DEVICE_NOT_CORRECTABLE` |
| 3 | At least one of `costMinor` (≥ 1) and `supplierId` (an active supplier, or `null` for unknown) differs from the stored value; reason not blank | `VALIDATION_FAILED`, `SUPPLIER_INACTIVE` |
| 4 | `Inventory.applyCorrection(tx, device, {costMinor, supplierId})`: updates the device, increments its version and writes the `corrected` event | |
| 5 | When the cost changed: `UPDATE import_batches SET total_cost_minor = total_cost_minor + (new − old)`, so reconciliation R-01 still holds | |
| 6 | Audit `import.device_correct` with the reason and the old and new values | |

## 9. Scheduled jobs (worker)

This table is the only list of scheduled jobs; document 11 refers to it. Every run inserts a `job_runs` row and updates it with the outcome; a failure raises an alert.

| Job | Schedule | Action |
|---|---|---|
| Reconciliation | Nightly | Run every assertion of document 06 §6 except R-12; store the failing assertion IDs and counts in `job_runs.detail`; alert on any failure |
| Session and attempt purge | Hourly | Delete sessions that can no longer be used (past their end, or idle too long for the user's role), expired `login_challenges`, failed `login_attempts` older than 24 hours and successful ones older than 90 days. Expired unused `sale_approvals` are added to it with the sales module, which owns that table |
| Clock check | Hourly | Compare the application server's clock with the database's `clock_timestamp()`. Above 10 seconds apart: alert and a `clock_drift` security event, because authenticator codes fail when the server clock is wrong |
| Audit digest | Daily at 01:00 UTC | For the previous UTC day: the count and SHA-256 defined in document 06 §4.9, written once to the add-only backup bucket. The worker cannot read the bucket, so it does not compare; the comparison (R-12) is the monthly off-server check of document 11 §5.4 |
| Security event purge | Daily at 04:10 | Delete `security_events` older than 90 days and `job_runs` that started more than one year ago |
| Import file removal | Nightly | For import files older than 30 days: delete the stored object, set `files.deleted_at`. Also delete stored objects under the import prefix that have no `files` row and are older than one day (left by a failed import) |
| Idempotency purge | Nightly | Delete keys older than 30 days |
| Backup dump | Nightly | `pg_dump`, started with `PGOPTIONS` that set the statement, transaction, idle-transaction and lock timeouts to 0 for that session only (the application role's limits would otherwise end the dump once it takes longer than a minute), streamed through encryption to `BACKUP_PUBLIC_KEY` and straight to off-site storage; no unencrypted copy touches the disk; the worker holds no key that can decrypt it. Confirm success from the upload response |

Jobs take a PostgreSQL advisory lock so a second worker instance cannot run the same job at once.

**How jobs run** (`platform/jobs`, `src/worker`).

- The worker is the same program started with `APP_MODE=worker`: no HTTP server. Every 30 seconds it runs the jobs that are due, one after another.
- A job is due when it has no run started since it last fell due (the start of the hour, or its time of day in Asia/Dhaka). This is read from `job_runs`; nothing is remembered in the process. A worker that was down at the scheduled time runs the job when it returns, and a restart never runs a job twice.
- A failed run is recorded as `failed`, logged and alerted, and is not repeated until the job's next period.
- The alert is a `POST` of JSON (`job`, `status`, `runId`, `release`, `detail`) to `ALERT_WEBHOOK_URL`, with a 5-second limit; an alert that cannot be delivered is logged and changes nothing else. `detail` holds counts and kinds only, never the contents of a row.
- The advisory lock is held on its own connection for the length of the job; a second worker that finds it taken skips the job.
- The clock check fails its run when the clocks are more than 10 seconds apart, so the alert and `/api/health/jobs` report it like any other failed job.

**Built so far:** reconciliation, idempotency purge, clock check with its `clock_drift` event, session and attempt purge, security event purge, audit digest. Reconciliation runs every assertion in one transaction with the job limits; any failing assertion fails the run. It can also be run once by hand, exactly as the job runs it: `node dist/reconcile.js` (`pnpm --filter @bt/api reconcile`), exit code 0 when every assertion passes and 1 otherwise. Each other job is added with the module that owns its data: import file removal and backup dump with file storage and operations. `/api/health/jobs` checks the jobs the running build contains.

**The access module's jobs as built** (`modules/iam/services/access-purge.ts`, put together in `src/worker/jobs.ts`).

- **`purge_sessions`**, hourly, one transaction with the job limits, three set-based deletes:
  - `sessions`: `expires_at <= now`, or `last_seen_at <= now - idle limit of the user's present role`. This is the rule of the session guard (`isSessionLive`), so the purge never removes a session a request would still be served on, and a session idle since Monday does not sit in the table until its seventh day. It does not look at whether the user is active: deactivation already deletes sessions when it happens.
  - `login_challenges`: `expires_at <= now`, used or not.
  - `login_attempts`: failed and older than 24 hours, or successful and older than 90 days.
  - The run's detail is the three counts: `sessions`, `challenges`, `attempts`.
- **`purge_security_events`**, daily at 04:10: `security_events` older than 90 days (the access module's function) and `job_runs` that started more than a year ago (`purgeJobRuns` in `platform/jobs`, which owns that table). Detail: `securityEvents`, `jobRuns`. The run doing the purge is new, so it never deletes itself.
- **`clock_check`** stays in `platform/jobs`, which may not use a module. The worker's list wraps it: when the check fails with a drift, one `clock_drift` row is written to `security_events` with `detail.driftMs`, no account and no address, timed by the database's clock (the application's is the one in doubt); then the failure is passed on unchanged, so the run fails and the alert goes out as before. If the event cannot be written, that is logged and the run still fails with its drift.
- The purge jobs write no audit entry: they change no business record, and each run is in `job_runs` with its counts.
- `/api/health/jobs` now also expects `purge_sessions` and `purge_security_events` to have succeeded within twice their interval.

**The audit digest as built** (`modules/audit/services/audit-digest.ts` and `audit-digest.job.ts`, put together in `src/worker/jobs.ts`).

- **`audit_digest`**, daily at 07:00 in the shop, which is 01:00 UTC. The digest of a day is the query of document 06 §4.9, unchanged.
- **Which days.** Every UTC day after the last one a successful run covered, up to the latest day that ended at least one hour ago, the oldest first. Normally that is yesterday alone. After the worker was down it is each day missed, at most the latest 35. When no earlier run succeeded, or what it left is not a day already due, it is the latest day only.
- **Where it remembers.** The worker cannot read the bucket, so how far it came is the `through` of the run's detail in `job_runs`, read through `lastSuccessDetail` in `platform/jobs`. A run with no day due succeeds and carries `through` forward.
- **Reading and writing.** Each day is read in a transaction of its own with the job limits; the object is written after that transaction has ended. One object for each day, `audit-digests/<YYYY-MM-DD>.json` (document 06 §4.9). The job only ever puts: it never reads, lists, deletes or creates the bucket.
- **Detail of a run:** `from`, `through`, `days`, `entries`, `stored`. No audit entry is written: the job changes no business record.
- **Failure.** When the storage or the database cannot be reached the run fails, the alert goes out and the Owners' notice shows it (§6.2d, `job_failed`). The next run starts after the last *successful* run, so it covers the same days again. A day written twice has the same content both times; the bucket keeps the first version, which is the one the off-server check reads.
- **No backup bucket.** On a developer's machine the backup variables are absent: the job still computes the digests, succeeds with `stored: false` and logs a warning. A production worker does not start without the variables.
- The backup settings name no region, so the files bucket's region is used for the backup bucket.
- `/api/health/jobs` now also expects `audit_digest` to have succeeded within twice its interval.

## 10. Demo case to implementation index

| Demo `transact()` case | Implemented by |
|---|---|
| `purchaseEntry`, `purchase` | §2.1 |
| `supplierReturn` | §2.2 |
| `saleEntry`, `sale` | §3.1 to 3.3 |
| `customerReturn` | §3.4; with an exchange, §3.6 |
| `cancelSale` | §3.5 |
| `adjust` | §4.1 |
| `customer`, `supplier`, `brand`, `model`, `variant`, `settings`, `user` | §5 |
| Permission gate at the top of `transact()` | §6.3 |
| `processed[]` duplicate check | §1.2 Idempotency |
| `validateWorkspace()` after every command | Database constraints + §9 Reconciliation |
| `pay`, `collectCustomer`, `amendPurchase` | Not implemented (deferred) |
