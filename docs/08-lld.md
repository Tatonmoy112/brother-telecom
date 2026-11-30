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
| `nextDeviceStatus` | `(from: DeviceStatus, trigger: Trigger) => DeviceStatus` | `engine.ts` adjust and others | The state machine of SRS §4; throws `INVALID_DEVICE_STATE` |
| `saleStatusAfter` | `(lines: {closedReason}[]) => SaleStatus` | `engine.ts` | SRS §10.4 |
| `assertDateAllowed` | `(date, today, role, lastEventOn?, kind) => void` | `engine.ts` | FR-GEN-004 to 006 |
| `variantDescription` | `(model, storage, color, region, ram) => string` | `engine.ts` | `Model · ROM / Colour / Region / RAM`, skipping empty parts |
| `buildInvoiceDocument` | `(sale, lines, payments, returns, cancellation) => InvoiceDocument` | `lib/invoice-document.ts` | The JSON of document 07 §3.3 |
| `ageBand` | `(ageDays, boundaries) => string` | `reports.tsx` | SRS §13.4 |

### 1.2 Infrastructure services

| Service | Method | Behaviour |
|---|---|---|
| `Db` | `transaction(fn)` | Runs `fn(tx)` in a `READ COMMITTED` transaction; rolls back on any thrown error; retries up to 3 times on deadlock or serialisation failure. Idempotent commands use `Idempotency.run` instead, which wraps this |
| `Clock` | `now()`, `today()` | Instant, and business date in Asia/Dhaka |
| `Numbering` | `next(tx, key)`, `reserve(tx, key, n)` | `UPDATE document_counters SET next_value = next_value + n WHERE key = $1 RETURNING prefix, next_value − n, pad_width`; returns the formatted code or codes. Always called after all document and device locks, and across keys in the fixed order of document 06 §7 (`payment` last). The service asserts the order and throws in development if a command asks for counters out of order |
| `Audit` | `record(tx, {action, entityType, entityId, reference, reason?, before?, after?})` | Inserts into `audit_log` with actor, request ID and IP from the request context |
| `Idempotency` | `run(key, route, requestHash, fn)` | Owns the transaction for every idempotent command. `requestHash` is SHA-256 over the method, the resolved path with its IDs, the query string and the body (for an upload, the file's own hash). Steps: (1) `BEGIN`; (2) `INSERT INTO idempotency_keys … ON CONFLICT (user_id, key) DO NOTHING RETURNING key`, which waits if another transaction holds the same key; (3) if no row was returned, the key already exists and is committed (at most 3 requests per user may wait on one key; more get `RATE_LIMITED`): `SELECT` it, return the stored status and body when route and hash match, otherwise `IDEMPOTENCY_CONFLICT`, and end; (4) otherwise call `fn(tx)`; (5) `UPDATE` the key row with the status and response; (6) `COMMIT`. If `fn` throws, the transaction rolls back and the reservation disappears with it, so the user can correct the request and send the same key again. A missing header is `IDEMPOTENCY_KEY_REQUIRED` |
| `RequestContext` | `user`, `permissions`, `requestId`, `ip` | Set by the session guard |

**Lock order.** Every command below takes locks in the order defined in [06-database-design.md](06-database-design.md) §7: idempotency key, existing document, devices by ID, counters. The step tables are written in that order. A change that would lock in another order is a design change and needs that section updated first.

### 1.3 Inventory primitives (the only writers of device status)

| Method | Steps |
|---|---|
| `lockDevices(tx, ids)` | `SELECT … FROM devices WHERE id = ANY($1) ORDER BY id FOR UPDATE`. Fails with `NOT_FOUND` if any is missing |
| `transition(tx, device, trigger, on, ref)` | `to = nextDeviceStatus(device.status, trigger)`; `UPDATE devices SET status = to, last_event_on = on, version = version + 1`; insert `device_events` row |
| `createDevices(tx, source, rows)` | Bulk insert `devices` (status `in_stock`, `source` and its parent ID, `acquired_on` per row), `device_imeis`, `device_events` (`purchased` or `opening_stock`). Rows are inserted in chunks of 500. A unique violation on `device_imeis.imei` is rethrown as `IMEI_EXISTS` with the line's path |

### 1.4 Payment primitives

| Method | Steps |
|---|---|
| `record(tx, {kind, party, amountMinor, paidOn, target})` | Every payment is Cash (C-23), so there is no method argument and the `method` column takes its default; `Numbering.next(tx, 'payment')`; inserts `payments` and one `payment_allocations` row for the full amount, copying the payment's kind. Before inserting it checks that the kind is allowed for the target and that the party equals the target document's party; the database repeats both checks (document 06 §4.8) |
| `collectedForSale(tx, saleId)` | Σ Cash receipts allocated to the sale + `sales.exchange_credit_minor` − Σ Cash refunds allocated to its returns and cancellation |

### 1.5 Error mapping

One exception filter converts errors to the problem format.

| Source | Result |
|---|---|
| `DomainError(code, path)` | Status and message from SRS §15 |
| Zod validation failure | `422 VALIDATION_FAILED` with one entry per field |
| PostgreSQL unique violation (`23505`) | Mapped by constraint name: `device_imeis_imei_key` → `IMEI_EXISTS`; `customers_phone_key` → `CUSTOMER_MOBILE_EXISTS`; `suppliers_phone_key` → `SUPPLIER_MOBILE_EXISTS`; `purchases_supplier_bill_uq` → `BILL_EXISTS`; `sales_invoice_no_key` → `INVOICE_NUMBER_IN_USE`; `sale_lines_open_device_uq` → `DEVICE_NOT_AVAILABLE`; catalog name indexes → `BRAND_EXISTS`, `MODEL_EXISTS`, `VARIANT_EXISTS` |
| PostgreSQL check violation (`23514`) | `500` and an alert: a rule reached the database without being caught by the service, which is a defect |
| Deadlock or serialisation failure | The transaction is retried up to 3 times, then `409` |
| Anything else | `500` with the request ID; details only in logs |

### 1.6 Presenters and field visibility

Each read endpoint has a presenter with two views: base and `cost.view`. A view defines the columns selected, the keys that may be used to sort and filter, and the figures in `summary`; a sort or filter key outside the caller's view is rejected by the request schema as unknown. Row rules: own sales (`sold_by`), own purchases (`created_by`) and hidden device statuses. The repository query is built from the chosen set, so restricted columns are not read from the database for a user who may not see them. Row rules (own sales only; hidden device statuses) are `WHERE` conditions added by the repository from the request context, never filters applied after the query.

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
    S->>N: 4. next('purchase')
    S->>S: 5. insert purchase + lines
    S->>I: 6. createDevices
    S->>M: 7. record purchase_payment (cash)
    S->>S: 8. audit
```

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `purchase.create` | `FORBIDDEN` |
| 1 | Pre-checks without the database: 1–200 lines; `assertDateAllowed(purchasedOn)`; bill number not blank; every `imei1` (and `imei2` if given) passes `isValidImei`; no IMEI repeated within the request; rate ≥ 1; target price ≥ 1 | `DATE_INVALID`, `BACKDATE_NOT_ALLOWED`, `IMEI_INVALID`, `IMEI_EXISTS` (path of the second occurrence), `VALIDATION_FAILED` |
| 2 | `Parties.resolveSupplier(tx, ref)`. `{id}`: load; must be active. `{new}`: needs `catalog.manage`; normalise and validate mobile; look up by mobile → if found, `SUPPLIER_MOBILE_EXISTS`; look up by name → if an inactive match exists, `SUPPLIER_INACTIVE`; otherwise insert with a `SUP-` code and audit | `SUPPLIER_INACTIVE`, `OWNER_REQUIRED_FOR_NEW_MASTER`, `MOBILE_INVALID`, `SUPPLIER_MOBILE_EXISTS` |
| 3 | `Catalog.resolveVariant(tx, ref)` per line, memoised within the request so a new product typed on several rows is created once. `{id}`: load variant, model, brand; all must be active. `{new}`: find brand by name, model by name within brand, variants by storage + RAM + colour (+ region if given). One match → use it. Several matches and no region → `VARIANT_AMBIGUOUS`. No match → needs `catalog.manage`; create the missing brand, model, variant, each audited | `CATALOG_INACTIVE`, `VARIANT_AMBIGUOUS`, `OWNER_REQUIRED_FOR_NEW_MASTER` |
| 4 | `subtotal = Σ rate`; `total = subtotal` | |
| 5 | `Numbering.next('purchase')`; one `Numbering.next('device')` per line. Insert `purchases`, then `purchase_lines` | `BILL_EXISTS` (unique index) |
| 6 | `Inventory.createDevices` with `cost_minor = rate_minor`, `acquired_on = purchasedOn`, `last_event_on = purchasedOn` | `IMEI_EXISTS` (unique index) |
| 7 | `Payments.record({kind: 'purchase_payment', amount: total, paidOn: purchasedOn, target: purchase})` | |
| 8 | `Audit.record('purchase.create', …, after: {purchaseNo, supplier, total, deviceCount})` | |

Counters are taken in step 5, after the reads of steps 2–3 and before the inserts, in the fixed order `purchase`, `device`, then `payment` inside step 7. No device rows are locked in this command; they are new rows.

### 2.2 `PurchasingService.returnDevice` — API-PUR-05

Replaces demo case `supplierReturn`.

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `inventory.adjust` | `FORBIDDEN` |
| 1 | `Inventory.lockDevices([id])`; load its supplier and, if it has one, its purchase. A device with no supplier is refused | `NOT_FOUND`, `SUPPLIER_UNKNOWN` |
| 2 | Status must be `in_stock` or `quarantined` | `INVALID_DEVICE_STATE` |
| 3 | `assertDateAllowed(returnedOn, …, device.last_event_on)`; reason not blank; `0 < amount ≤ device.cost_minor` | `DATE_*`, `REFUND_EXCEEDS_COST` |
| 4 | `Numbering.next('supplier_return')`; insert `supplier_returns` (`cost_minor` = device cost, settlement `refund`) | |
| 5 | `Inventory.transition(device, 'supplier_return', returnedOn, ref)` | |
| 6 | `Payments.record({kind: 'supplier_refund', party: supplier, amount, paidOn: returnedOn, target: supplierReturn})` | |
| 7 | Audit `supplier_return.create` with reason | |

The stock loss (FR-PUR-015) needs no extra write: `supplier_returns.loss_minor` is a generated column read by `v_stock_losses`.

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
| 2 | Sale date: `today`, unless `outage` is present. Then the caller must be Owner; `today − 7 ≤ outage.soldOn ≤ today`; paper number and reason not blank. The sale date and payment date become `outage.soldOn` | `FORBIDDEN`, `DATE_INVALID`, `OUTAGE_DATE_TOO_OLD` |
| 3 | (Reserved.) A normal sale has no link to a return. An exchange calls `prepare` from §3.6 with the original sale's customer and skips step 4 |  |
| 4 | Customer. `{id}`: load; active and not redacted; name, valid mobile and address present. `{new}`: normalise and validate; mobile must not exist. In preview nothing is inserted; in confirm the customer is inserted with a `CUS-` code and audited | `CUSTOMER_INACTIVE`, `CUSTOMER_INCOMPLETE`, `MOBILE_INVALID`, `CUSTOMER_MOBILE_EXISTS` |
| 5 | Devices: `Inventory.lockDevices` when `lock` is true, plain read otherwise. Each must be `in_stock`; sale date ≥ `device.last_event_on` | `DEVICE_NOT_AVAILABLE` (path of the line), `DATE_BEFORE_DEVICE_EVENT` |
| 6 | `priceSale(lines, discountMinor)` | `DISCOUNT_TOO_LARGE` |
| 6a | Staff price limit (seller is not an Owner): for each line, `amount ≥ target_price × (100 − staff_price_limit_percent) ÷ 100`, in integer arithmetic. If any line fails and no `approvalId` is given → `PRICE_BELOW_LIMIT` with the failing lines. If one is given: load `sale_approvals` (with `FOR UPDATE` when `lock` is true); it must be unused, unexpired, requested by this seller, and its `request_hash` must equal the hash of this request | `PRICE_BELOW_LIMIT`, `APPROVAL_INVALID` |
| 7 | Build line snapshots: cost, target price, `variantDescription`, IMEI 1, warranty text from settings | |
| 8 | Build header snapshots: customer; business name, address, phone, warranty, terms; logo file ID | |

Returns a `PreparedSale` holding everything needed to insert.

### 3.2 `SalesService.preview` — API-SAL-02

Runs `prepare(lock = false)` in a read-only transaction and returns `InvoicePresenter.fromPrepared` with `invoiceNo: null`, `preview: true`. Writes nothing, takes no locks, uses no counter, needs no idempotency key.

### 3.3 `SalesService.confirm` — API-SAL-03

| Step | Detail | Errors |
|---|---|---|
| 0 | Guard: `sales.create`. `Idempotency.run` reserves the key and opens the transaction | `FORBIDDEN` |
| 1 | `prepare(lock = true)` (lock order: return row if any, then devices by ID) | as §3.1 |
| 2 | `invoiceNo = Numbering.next('invoice')`; `Numbering.next('payment')` happens inside step 5 | `INVOICE_NUMBER_IN_USE` (only if the counter was mis-set; guarded by settings validation) |
| 3 | Insert `sales` (`sold_on` = the sale date from step 2 of `prepare`, `sold_by = user`, status `completed`, and for an outage sale `paper_invoice_no` and `outage_reason`) and `sale_lines` | `DEVICE_NOT_AVAILABLE` (partial unique index backstop), `PAPER_INVOICE_EXISTS` (unique index) |
| 4 | For each device: `Inventory.transition(device, 'sale', today, ref)` | |
| 5 | `Payments.record({kind: 'sale_receipt', party: customer, amount: total, paidOn: the sale date, target: sale})` | |
| 6 | Audit `sale.confirm` with `after: {invoiceNo, customer, total, deviceCount}` | |
| 7 | Return `{id, invoiceNo, invoice}` | |

Concurrency outcome: two confirmations containing the same device queue on that device's row lock in step 1. The second sees status `sold`, fails with `DEVICE_NOT_AVAILABLE`, and rolls back before taking an invoice number.

### 3.3a `SalesService.approve` — API-SAL-07

Called from the seller's session. The body names an Owner and carries that Owner's password and authenticator code, plus the sale request.

| Step | Detail | Errors |
|---|---|---|
| 1 | Rate limit: 10 approval requests per 10 minutes per seller | `RATE_LIMITED` |
| 2 | Authenticate the named approver exactly as sign-in does (§6.1 steps 2 to 9, including throttling and failure accounting), without creating a session. The approver must hold `sales.refund` | `AUTH_INVALID` |
| 3 | Run `prepare` for the sale without locks, to confirm it is otherwise valid | as §3.1 |
| 4 | Insert `sale_approvals` with `request_hash` = SHA-256 over customer, device IDs, prices and discount in canonical order, `expires_at = now + 5 min` | |
| 5 | Audit `sale.approve` with actor = the approver, and the seller, phones, prices and target prices in `after` | |

`confirm` then sets `sales.approval_id` and `sale_approvals.used_at` in its own transaction. The approval row is locked in `prepare`, before devices, as an existing document under the lock order.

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
| 8 | Counters in fixed order: `invoice`, `customer_return`, then `payment` if any money moves | |
| 9 | Insert `customer_returns` (`settlement = 'exchange'`, condition, restocked); close the original line; update the original sale's status | |
| 10 | Insert the replacement `sales` row (`exchange_of_return_id`, `exchange_credit_minor = credit`) and its lines | `DEVICE_NOT_AVAILABLE` (index backstop) |
| 11 | Device transitions: returned device → `quarantined` or `in_stock`; replacements → `sold` | |
| 12 | Exactly one of: `Payments.record({kind: 'sale_receipt', amount: customerPays, target: replacement sale})` when `customerPays > 0`; `Payments.record({kind: 'customer_refund', amount: shopPays, target: customerReturn})` when `shopPays > 0`; nothing when both are 0 | |
| 13 | Audit `sale.exchange` with reason and `after: {returnNo, invoiceNo, returnValue, replacementTotal, credit, customerPays, shopPays}` | |

`settleExchange` is a pure function in `packages/domain` and carries the three worked examples of SRS §11.2 as unit tests. `Payments.collectedForSale` counts `exchange_credit_minor` as collected.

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
| `setScans(id, imeis)` | Session must be open. Split and de-duplicate input; delete and re-insert the session's scan rows: for each IMEI look up `device_imeis`; result `matched` if the device is `in_stock`, `unexpected` if it exists in another status (store that status), `not_registered` otherwise. Return counts, the missing list (in-stock devices with no matched scan) and the unexpected list |
| `close(id)` | Store the missing devices as rows with result `missing`; fill the four counts; set `closed_at`; audit `verification.close`. A closed session is read-only |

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
| `Parties.saveCustomer` | Name, mobile, address required; email format; changing `isActive` needs role Owner. Saving a redacted customer with an address clears `redacted_at` and `redaction_reason` (Owner only) |
| `Parties.redactCustomer` | Owner only; reason required. One `UPDATE`: address `''`, email null, notes `''`, `is_active = false`, `redacted_at = now()`. Audit `customer.redact` with `after: {fields: ['address', 'email', 'notes'], reason}` and no `before` values |
| `Catalog.saveBrand / saveModel / saveVariant` | ROM, RAM, colour required for a variant |
| `Settings.updateBusiness` | `logoFileId` must reference an image file |
| `Settings.updateInvoicing` | Prefix pattern; at least Cash enabled; `nextInvoiceNumber`: lock the `invoice` counter row, then check that no sale already has an invoice number with the new prefix and a number at or above the new next number; otherwise `INVOICE_NUMBER_IN_USE` |
| `Settings.updateInventory` | Threshold ≥ 0; three increasing positive boundaries; suggestion lists replaced as a whole |
| `Iam.saveUser` | Lock all active owner rows (`SELECT … WHERE role = 'owner' AND is_active FOR UPDATE`) before a change that removes an owner; `LAST_OWNER` if none would remain. Deactivation deletes the user's sessions in the same transaction. Staff may hold only `sales.create` and `purchase.create` |

## 6. Access

### 6.1 Sign-in — API-AUTH-01, API-AUTH-10

| Step | Detail |
|---|---|
| 1 | Origin check. Client address = the single value the proxy placed in `X-Forwarded-For` |
| 2 | Throttling, from `login_attempts` (09 §2.5): this address has 20 attempts in 15 minutes → `429`. Password longer than 128 characters → `AUTH_INVALID` without hashing |
| 3 | Load user by login. Count failures in the last 15 minutes for (user, address) and for the user across addresses |
| 4 | Refuse without checking the password when: (user, address) has 5 failures; or the user is staff and `paused_until > now`. Verify against a dummy hash so timing matches. → `AUTH_INVALID` |
| 5 | Take a slot in the hashing semaphore (4 running, 20 waiting, else `429`). For an Owner with 30 or more recent failures, wait 3 seconds first. Verify the argon2id hash, or a dummy hash when no user was found |
| 6 | On failure: insert a `login_attempts` row; insert `security_events` (`login_failed`, with `user_id` only when the login matched a user; the typed login is never stored); if a staff account reaches 30 failures set `paused_until = now + 15 min` and raise `account_paused`. → `AUTH_INVALID` |
| 7 | Not active, or the temporary password has expired → as step 6 |
| 8 | **Staff:** create the session (step 10). **Owner without a confirmed authenticator:** create a session limited to enrolment (API-AUTH-14, 15) and password change. **Owner with one:** return `{ codeRequired: true, pendingToken }`; the pending token is random, stored hashed with a 5-minute expiry, and is not a session |
| 9 | API-AUTH-10: load the pending token; check the code against the decrypted secret for the current step ± 1, rejecting a step ≤ `last_used_step`; or match a backup code hash and mark it used. Failure counts as step 6. Success stores `last_used_step` |
| 10 | Create a random 256-bit token; store `HMAC-SHA-256(SESSION_TOKEN_PEPPER, token)` in `sessions` with the role's absolute expiry; set the cookie `__Host-bt_session` (name and attributes are constants); insert a successful `login_attempts` row; audit `auth.login`. If the address is new for this Owner, raise `new_address` |
| 11 | Return the user, permissions, `mustChangePassword`, and for an Owner the pending security notice |

### 6.2 Session guard (every request)

Compute `HMAC-SHA-256(SESSION_TOKEN_PEPPER, token)` of the cookie token; load the session and user by that value in one query; reject if missing, past absolute expiry, idle longer than the role's idle timeout (Owner 30 minutes, staff 2 hours), or the user is inactive. Update `last_seen_at` at most once a minute. If `must_change_password` is set, allow only sign-out, `GET /auth/me` and the password change (`PASSWORD_CHANGE_REQUIRED` otherwise). An Owner without a confirmed authenticator is allowed only enrolment (`SECOND_FACTOR_REQUIRED` otherwise).

Downloads (exports, files, invoice data) additionally require `Sec-Fetch-Site: same-origin`.

### 6.2a Step-up guard — API-AUTH-11

`POST /auth/step-up` verifies the password (same hashing semaphore and failure accounting as sign-in) and sets `sessions.stepped_up_at = now()`. A route marked ⚿ is refused with `STEP_UP_REQUIRED` unless `stepped_up_at` is within the last 10 minutes. The guard runs after the permission guard and before the idempotency reservation, so a refused request reserves no key and can be repeated with the same one.

### 6.2b Second factor — API-AUTH-14 to 17

| Method | Steps |
|---|---|
| `enrol` | Owner only. Generate a 160-bit secret; store it encrypted with `confirmed_at` null (replacing any unconfirmed one); return the secret and the `otpauth://` URI once |
| `confirm` | Check a code against the stored secret; set `confirmed_at`; generate 10 backup codes (each 10 random characters), store their keyed hashes, return them once; audit `auth.totp_enrolled` |
| `regenerateBackupCodes` | ⚿. Delete the old set, create a new one, audit |
| `resetTotp(userId)` | ⚿, `users.manage`, not on oneself. Delete the target's `user_totp` and backup codes and all their sessions; audit `user.totp_reset`; the target must enrol again at next sign-in |

### 6.2c Owner recovery tool

A command in the API image, run on the server with the application database role: `owner:recover --login <name> --operator <name>`. It refuses unless the named account is an active Owner. In one transaction it sets a random temporary password (printed once to the operator's terminal), `must_change_password`, `temp_password_expires_at = now + 72 h`; deletes the account's `user_totp`, backup codes and sessions; and writes an audit entry `auth.owner_recovered` with the operator's name as the reason. The entry appears in every Owner's security notice. The identity check that precedes it is in document 09 §2.1 and is a human procedure, not something the tool can verify.

### 6.2d Security notice — API-AUTH-18, 19

One query over `audit_log` (actions `user.create` with role owner, `user.role_change`, `user.password_reset`, `user.totp_reset`, `auth.owner_recovered`) and `security_events` (`new_address`, `account_paused`, `owner_delayed`) plus failed reconciliation or digest runs, for rows newer than the Owner's `notices_acknowledged_at`. Acknowledging sets that column and is audited.

### 6.3 Permission guard

Each route declares its permission with a decorator. A route without a declaration is rejected at start-up (deny by default). Role `owner` passes every check.

## 7. Reporting

Each report is one SQL statement for the page and one for the totals, both built from the same filter clause so they cannot disagree.

| Report | Source | Notes |
|---|---|---|
| Stock Summary, Stock Aging | `v_stock_summary` | Age band computed in SQL from `business_settings.aging_days` |
| Purchase Report | `purchases` + `v_purchase_settlement` | Product filter: `EXISTS` on `purchase_lines` |
| Sales Report, Gross Profit | `v_financial_events` joined to sale, customer, variant, model | Below-target flag: `kind = 'sale' AND amount < target_price snapshot`. Stock losses card: `SUM(loss_minor)` from `v_stock_losses` for the date range |
| Daily Payment Summary | `payments` | Second query: `GROUP BY paid_on, direction` for the totals block |
| Dashboard | `v_financial_events`, `devices`, `purchases`, `suppliers` | One endpoint running its queries in parallel on one read-only transaction snapshot |

Exports stream rows from a cursor through the CSV writer or `exceljs` streaming workbook, applying the same filters without paging. CSV cells are escaped as in SRS FR-RPT-003.

## 8. Imports — API-MIG-01

| Step | Detail |
|---|---|
| 1 | Guard: role Owner. Parse the file (CSV or XLSX) into rows with line numbers |
| 2 | Validate each row with the same schema and domain functions as the matching screen; collect all errors |
| 3 | Dry run: return the error report and counts; write nothing |
| 4 | Real run with errors: `IMPORT_INVALID` with the report; write nothing |
| 5 | Real run without errors, in one transaction: suppliers, catalog and customers through the master-data services. Opening stock follows §8.1 |
| 6 | Store the file, set the batch `imported` with its counts, audit `import.<kind>` with file name, fingerprint and counts |

Before step 1 the upload is checked: size ≤ 5 MB (`IMPORT_TOO_LARGE`); the SHA-256 of the content is computed; if an `imported` batch of the same kind has that fingerprint the request is refused (`IMPORT_DUPLICATE`). XLSX files are read with a streaming parser limited to the first sheet, 5,000 data rows, 20 columns, 1,000 characters per cell and 50 MB of decompressed content; a file beyond any limit is refused without being loaded into memory.

A dry run inserts an `import_batches` row with status `validated` or `failed` in its own short transaction, so the history shows every attempt. A failed real run rolls back all business rows and then records the batch as `failed` in a separate transaction.

### 8.1 Opening stock — `ImportsService.importOpeningStock`

Opening stock does **not** call `PurchasingService.create`. It creates no purchase, no purchase line and no payment.

| Step | Detail | Errors |
|---|---|---|
| 1 | Validate every row with the domain functions: IMEI format and Luhn, no IMEI repeated in the file, cost ≥ 1 (required), target price ≥ 1, `acquired_on ≤ counted_on ≤ today` | Row errors in the report |
| 2 | Resolve each distinct supplier (optional per row) and each distinct variant through `Parties` and `Catalog`, memoised; new ones are created and audited | `SUPPLIER_INACTIVE`, `CATALOG_INACTIVE`, `VARIANT_AMBIGUOUS` |
| 3 | Check all IMEIs against `device_imeis` in one query (`WHERE imei = ANY($1)`), so existing ones are reported with their row numbers before any insert | `IMEI_EXISTS` per row |
| 4 | `Numbering.next('opening_batch')`; insert the `import_batches` row (`counted_on`, `file_sha256`) | `IMPORT_DUPLICATE` (partial unique index) |
| 5 | Reserve device codes with one counter update (`next_value = next_value + n`) | |
| 6 | `Inventory.createDevices(tx, {source: 'opening_stock', openingBatchId}, rows)` with `cost_minor`, `target_price_minor`, `acquired_on` and `last_event_on` from each row; event type `opening_stock`, event date = `acquired_on` | `IMEI_EXISTS` (unique index, if another transaction inserted meanwhile) |
| 7 | Set `total_cost_minor`, `success_count`, `status = 'imported'`; audit `import.opening_stock` | |

At 5,000 rows this is about 10,000 device and IMEI inserts in 20 chunked statements, which fits one transaction comfortably. The reconciliation in document 12 §7 compares the batch totals with the file.

## 9. Scheduled jobs (worker)

| Job | Schedule | Action |
|---|---|---|
| Reconciliation | Nightly | Run assertions R-01 to R-08 (document 06 §6); alert on any failing row |
| Session and attempt purge | Hourly | Delete expired sessions, `login_attempts` older than 24 hours, expired pending tokens and expired unused approvals |
| Audit digest | Nightly | For the previous day: count, first and last ID, and SHA-256 over the `audit_log` rows in ID order; written to the add-only backup bucket. Then compare the last 30 stored digests with the database (R-12) and alert on any difference |
| Security event purge | Nightly | Delete `security_events` older than 90 days |
| Import file removal | Nightly | For import files older than 30 days: delete the stored object, set `files.deleted_at` |
| Idempotency purge | Nightly | Delete keys older than 30 days |
| Backup dump | Nightly | `pg_dump` streamed through encryption to `BACKUP_PUBLIC_KEY` and straight to off-site storage; no unencrypted copy touches the disk; the worker holds no key that can decrypt it. Confirm success from the upload response |

Jobs take a PostgreSQL advisory lock so a second worker instance cannot run the same job at once.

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
