# 03. Software requirements specification (SRS)

## 1. Purpose and conventions

This document specifies exactly what the system must do. It is the home of every functional requirement (`FR-`), state machine, calculation and error condition. Sources are the demo's rule engine (`src/domain/engine.ts`, `customers.ts`, `validation.ts`, `purchase-entry.ts`, `payment-details.ts`) and the resolutions in [14-decisions-and-open-questions.md](14-decisions-and-open-questions.md) Part C.

- "Must" is mandatory for version 1.
- Who may do what is defined once, in [09-security.md](09-security.md). Requirements here name the permission needed.
- Error codes in §14 are returned by the API; the message text is what the user sees.
- Where production deliberately differs from the demo, the requirement is marked **Δ** with the contradiction number (C-nn) from document 14.

## 2. General requirements

| ID | Requirement |
|---|---|
| FR-GEN-001 | All money is held and calculated as whole poisha (integer). An amount typed by a user is read as **text**, must match `digits`, optionally followed by `.` and one or two digits, and is converted exactly: `"110000.50"` becomes `11000050`. An amount with more than two decimals is rejected (`MONEY_INVALID`), never rounded. No floating-point number is used for money at any point, including in the browser |
| FR-GEN-002 | Screen money format: `৳ ` followed by the amount with `en-BD` digit grouping. Invoice, PDF and export format: `BDT` |
| FR-GEN-003 | The business date of "today" is the current date in Asia/Dhaka. Dates are displayed as `DD Mon YYYY` and entered as DD/MM/YYYY |
| FR-GEN-004 | No transaction may carry a business date in the future |
| FR-GEN-005 | **Δ C-14** Sales and sale cancellations are always dated today (the only exception is an outage sale, FR-SAL-027). Purchases, customer returns, supplier returns and stock adjustments default to today; only a user with Owner role may choose an earlier date |
| FR-GEN-006 | A transaction on a device may not be dated before that device's most recent event |
| FR-GEN-007 | Mobile numbers are normalised before validation and storage: remove spaces and the characters `( ) + . -`; a leading `880` becomes `0`. A valid mobile matches `^01[3-9]\d{8}$` |
| FR-GEN-008 | Text inputs are trimmed. Name comparisons for uniqueness ignore case and surrounding spaces |
| FR-GEN-009 | No record is ever hard-deleted. Master records carry an Active flag |
| FR-GEN-010 | Every create request carries an idempotency key. Repeating a request with the same key returns the original result and creates nothing new |
| FR-GEN-011 | Every update to a master record carries the version the user loaded. If the record has changed since, the update is refused (`STALE_VERSION`) |
| FR-GEN-012 | Every successful change writes an audit entry (see §12) in the same database transaction |
| FR-GEN-013 | Every transaction is all-or-nothing: if any rule fails, nothing is saved |
| FR-GEN-014 | Every record stores who created it and the exact time |
| FR-GEN-015 | Lists are paged and sortable on the server. Default page size 25 |
| FR-GEN-016 | **Δ C-06** Every document and master record has a human-readable code with its own prefix: `SUP-`, `CUS-`, `DEV-`, `PUR-`, `PAY-`, `RET-`, `SR-`, `ADJ-`, `VER-`, `OPN-`. Invoices use the configured prefix. A device code can never be mistaken for an invoice number |

## 3. Access (`AUTH`)

| ID | Requirement |
|---|---|
| FR-AUTH-001 | A user signs in with a login name and password. Login names are unique, case-insensitive |
| FR-AUTH-002 | Sign-in failure returns the same status, code and message (`401 AUTH_INVALID`) for an unknown login, a wrong password, an inactive account and a locked account. The real reason is written to the audit history only |
| FR-AUTH-003 | An inactive user cannot sign in, and their existing sessions end immediately when they are deactivated |
| FR-AUTH-004 | Sign-out ends the session on the server |
| FR-AUTH-005 | A user has a role: `Owner` or `Sales Staff`. Sales Staff may additionally hold "Allow purchase entry" |
| FR-AUTH-006 | The Owner can create users (name, login, role, password, active, allow purchase entry) and edit them, including setting a new password |
| FR-AUTH-007 | At least one active Owner must always exist. A change that would break this is refused (`LAST_OWNER`) |
| FR-AUTH-008 | A user can change their own password by giving the current one |
| FR-AUTH-009 | After sign-in the Owner lands on the Dashboard; Sales Staff land on Inventory |
| FR-AUTH-010 | A request for a screen or action the user may not use shows "Owner access required" and the API returns `FORBIDDEN`. A request for a single record the user may not see (another seller's sale, a device in a hidden status) returns `NOT_FOUND` |
| FR-AUTH-011 | A user whose password was set by the Owner must choose a new password at their next sign-in before doing anything else |
| FR-AUTH-012 | After 5 failed sign-ins within 15 minutes the account is locked for 15 minutes. While locked, sign-in fails as in FR-AUTH-002, even with the right password. The Owner sees the lock in Settings → Users and can unlock the account and reset its password there. Separately, sign-in attempts are limited to 20 per 15 minutes per network address (`429 RATE_LIMITED`) |
| FR-AUTH-013 | If the only Owner loses their password, it is reset by an operator command on the server, never through the web application |

User fields:

| Field | Type | Required | Rule |
|---|---|---|---|
| Full name | text 1–80 | Yes | |
| Login | text 3–40 | Yes | Unique; letters, digits, `.`, `_`, `-` |
| Password | text | Yes on create | Policy in 09 |
| Role | Owner / Sales Staff | Yes | |
| Allow purchase entry | boolean | No | Only meaningful for Sales Staff |
| Active | boolean | Yes | Default on |

## 4. Device life cycle

```mermaid
stateDiagram-v2
    [*] --> InStock: Purchase or opening-stock import
    InStock --> Sold: Sale
    Sold --> InStock: Sale cancelled
    Sold --> Quarantined: Customer return
    InStock --> Quarantined: Quarantine
    Quarantined --> InStock: Release after inspection
    InStock --> WrittenOff: Write off
    Quarantined --> WrittenOff: Write off
    WrittenOff --> Quarantined: Recover
    InStock --> ReturnedToSupplier: Supplier return
    Quarantined --> ReturnedToSupplier: Supplier return
    ReturnedToSupplier --> [*]
```

| ID | Requirement |
|---|---|
| FR-INV-001 | A device is in exactly one of: `In Stock`, `Sold`, `Quarantined`, `Written Off`, `Returned to Supplier` |
| FR-INV-002 | Only the transitions in the diagram are allowed. Any other is refused (`INVALID_DEVICE_STATE`) |
| FR-INV-003 | Every transition adds a device event: date, type, the document that caused it, from-status, to-status, user |
| FR-INV-004 | The same device may be sold more than once over time (sold, returned, released, sold again). Each sale line keeps its own snapshot |

## 5. Suppliers (`SUP`)

| Field | Type | Required | Rule |
|---|---|---|---|
| Supplier / business name | text 1–120 | Yes | |
| Contact person | text ≤ 80 | No | |
| Mobile number | text | Yes **Δ C-01** | FR-GEN-007; unique among suppliers **Δ C-05** |
| Address | text ≤ 250 | Yes **Δ C-01** | |
| Notes | text ≤ 500 | No | |
| Active | boolean | Yes | Default on |

| ID | Requirement |
|---|---|
| FR-SUP-001 | Create and edit suppliers with the fields above (`SUPPLIER_MOBILE_EXISTS` on duplicate mobile) |
| FR-SUP-002 | Supplier list: search by name, mobile, address; filter by Active / Inactive; columns Supplier, Mobile, Address, Status; CSV export |
| FR-SUP-003 | Supplier profile: header (name, mobile, address); cards Total purchases (sum of purchase totals) and Transactions (count of purchases); tabs Overview, Purchases, Payments, Devices |
| FR-SUP-004 | Supplier payment history: every supplier payment and supplier refund with receipt number, date, type, method, amount |
| FR-SUP-005 | An inactive supplier cannot be chosen for a new purchase but remains visible in history |

## 6. Catalog (`CAT`)

| Entity | Field | Type | Required | Rule |
|---|---|---|---|---|
| Brand | Name | text 1–60 | Yes | Unique among brands |
| Brand | Active | boolean | Yes | |
| Model | Brand | reference | Yes | |
| Model | Name | text 1–80 | Yes | Unique within the brand |
| Model | Image | file | No | PNG, JPEG or WebP, ≤ 2 MB |
| Model | Description / notes | text ≤ 500 | No | |
| Model | Active | boolean | Yes | |
| Variant | Model | reference | Yes | |
| Variant | ROM (storage) | text 1–20 | Yes | e.g. `256 GB` |
| Variant | RAM | text 1–20 | Yes **Δ C-02** | e.g. `8 GB` |
| Variant | Colour | text 1–30 | Yes | |
| Variant | Region | text ≤ 30 | No **Δ C-02** | |
| Variant | Model code | text ≤ 40 | No | Unique when given |
| Variant | Suggested selling price | money ≥ 0 | No | Display only |
| Variant | Active | boolean | Yes | |

| ID | Requirement |
|---|---|
| FR-CAT-001 | Create and edit brands (`BRAND_EXISTS`) |
| FR-CAT-002 | Create and edit models (`MODEL_EXISTS`) |
| FR-CAT-003 | Create and edit variants. The combination model + ROM + RAM + colour + region must be unique (`VARIANT_EXISTS`) |
| FR-CAT-004 | Products screen: tabs Product models (card grid: image, status, brand, variant count, available count), Brands, Variants; search; brand filter; "Show inactive" |
| FR-CAT-005 | Model detail: Available units; Available stock value (needs `cost.view`); Units sold = number of sale lines for the model that are not returned or cancelled **Δ** (the demo counted devices currently Sold); variant table |
| FR-CAT-006 | An inactive brand, model or variant cannot be used on a new purchase. Existing stock of an inactive variant can still be sold |
| FR-CAT-007 | Suggestion lists for ROM, RAM, colour and region come from settings plus values already used on variants. Typing a value not on the list is allowed |

## 7. Purchases (`PUR`)

### 7.1 New purchase

Header fields:

| Field | Type | Required | Rule |
|---|---|---|---|
| Supplier name | pick or type | Yes | Picking an existing active supplier fills mobile and address read-only |
| Mobile number | text | Yes | FR-GEN-007 |
| Address | text | Yes | |
| Purchase date | date | Yes | FR-GEN-004, FR-GEN-005 |
| Bill number | text 1–60 | Yes | Unique for the supplier **Δ C-11** `[ASSUMED Q-11]` |

Phone rows (one per physical device, at least one):

| Field | Type | Required | Rule |
|---|---|---|---|
| Brand | pick or type | Yes | |
| Model | pick or type | Yes | |
| ROM | pick or type | Yes | |
| RAM | pick or type | Yes | |
| Colour | pick or type | Yes | |
| Region | pick | Conditional **Δ C-17** | Shown and required only when more than one active variant matches the row's model, ROM, RAM and colour |
| IMEI | 15 digits | Yes | FR-PUR-004 |
| IMEI 2 | 15 digits | No `[ASSUMED Q-09]` | Same rules as IMEI |
| Purchase rate | money | Yes | ≥ ৳0.01 |
| Target price | money | Yes | > 0 |

| ID | Requirement |
|---|---|
| FR-PUR-001 | A user with `purchase.create` can record a purchase with the header and rows above |
| FR-PUR-002 | If the typed supplier does not exist, it is created with the purchase. This needs Owner role; otherwise `OWNER_REQUIRED_FOR_NEW_MASTER`. A typed mobile that belongs to another supplier is refused. A typed name matching an inactive supplier is refused |
| FR-PUR-003 | If a typed brand, model or variant does not exist, it is created with the purchase (Owner only, same error). Existing items are matched ignoring case and spacing. The supplier, brand, model and variant used must be active |
| FR-PUR-004 | Each IMEI must be exactly 15 digits, pass the Luhn check (`IMEI_INVALID`), differ from every other IMEI in the same request, and never have been recorded on any device in either slot (`IMEI_EXISTS`) |
| FR-PUR-005 | Purchase total = sum of purchase rates. Discount and extra costs are zero in v1 |
| FR-PUR-006 | Device cost = its purchase rate |
| FR-PUR-007 | The purchase is paid in full in Cash at entry: one supplier payment equal to the total, dated the purchase date, allocated to this purchase |
| FR-PUR-008 | On save, in one transaction: any new supplier and catalog items; the purchase with a `PUR-` number; one purchase line and one device per row (status In Stock, condition New, acquired = purchase date); a "Purchased / Received" device event per device; the supplier payment; audit entries |
| FR-PUR-009 | The form shows a running summary: phone count, "Paid in Cash", purchase total. After saving, the user is taken to the purchase detail |
| FR-PUR-010 | A posted purchase cannot be edited or deleted `[ASSUMED Q-24]` |

### 7.2 Purchase history and detail

| ID | Requirement |
|---|---|
| FR-PUR-011 | Purchase history: search by purchase number, bill number, supplier, model, IMEI; filter by supplier and date range; columns Purchase / supplier, Date, Products / units, Total, Paid; CSV export |
| FR-PUR-012 | Purchase detail: cards Invoice total (with bill number) and Paid (with any supplier refunds); Received devices (product, IMEI, acquisition cost if `cost.view`, target price, condition, status); Associated payments (Owner); print summary |

### 7.3 Supplier return

| Field | Type | Required | Rule |
|---|---|---|---|
| Refund amount | money | Yes | > 0 and ≤ device cost. Default = cost |
| Return date | date | Yes | FR-GEN-004 to 006; ≥ acquired date |
| Refund method | enabled method | Yes | Default Cash |
| Return reason | text 1–300 | Yes | |
| Payment details | see §10.2 | No | |

| ID | Requirement |
|---|---|
| FR-PUR-013 | A user with `inventory.adjust` can return a device that is In Stock or Quarantined to its original supplier. A device loaded as opening stock without a supplier cannot be returned to a supplier (`SUPPLIER_UNKNOWN`) |
| FR-PUR-014 | On save: a supplier return with an `SR-` number (settlement Refund); a supplier refund payment allocated to it; device status Returned to Supplier; a "Returned to supplier" event |
| FR-PUR-015 | **Δ C-10** If the refund is less than the device cost, the difference is recorded as a stock loss on the return date `[ASSUMED Q-04]` |

## 8. Inventory (`INV`)

| ID | Requirement |
|---|---|
| FR-INV-005 | Inventory header cards: Available devices (In Stock count); Available stock value (`cost.view`) or Available models (others); Quarantined devices, with Quarantined stock value beneath the count for users with `cost.view` |
| FR-INV-006 | All devices tab: columns Target price, Device / product, IMEI / ID, Supplier and Acquisition cost (`cost.view`), Received / age, Status, action Sell (In Stock) or Details |
| FR-INV-007 | Stock overview tab: one row per model with matching units, suppliers (`cost.view`), variants, available stock value (`cost.view`), badge Low stock / Available, link to that model's devices |
| FR-INV-008 | Filters for both tabs: search (model, IMEI, device code); Status (default In Stock); Supplier (`cost.view`); Brand; Region; ROM; Colour; received date range. CSV export of the filtered list |
| FR-INV-009 | Model stock screen: the device table for one model with an added Variant filter, plus Supplier breakdown (`cost.view`) and Variant breakdown; clicking a breakdown row filters the table |
| FR-INV-010 | Device details: device code, IMEI 1, IMEI 2, brand, model, ROM / RAM, colour / region, model code, condition, warranty, target price, received date and age; with `cost.view` also supplier, the purchase or opening-stock batch it came from, acquisition cost and internal notes; timeline of events; linked sales (selling price; gross profit with `cost.view`) |
| FR-INV-011 | Age in days = today − acquired date |
| FR-INV-012 | A model is low stock when its count of In Stock devices ≤ the low-stock threshold |
| FR-INV-013 | Global IMEI search: from 3 typed digits, match any part of IMEI 1 or IMEI 2 across all statuses the user may see; up to 7 results; selecting one opens device details |

### 8.1 Stock actions

| Action | From | To |
|---|---|---|
| Quarantine | In Stock | Quarantined |
| Release after inspection | Quarantined | In Stock |
| Write off | In Stock or Quarantined | Written Off |
| Recover | Written Off | Quarantined |

| ID | Requirement |
|---|---|
| FR-INV-014 | A user with `inventory.adjust` can apply a stock action with an adjustment date (FR-GEN-004 to 006) and a required reason (1–300 characters) |
| FR-INV-015 | On save: an adjustment with an `ADJ-` number recording action, from, to, reason, user; device status change; device event |
| FR-INV-016 | **Δ C-10** A write-off records a stock loss equal to the device cost. A recover records the reversal of that loss `[ASSUMED Q-04]` |
| FR-INV-017 | Adjustment history: Reference, Device, Action, Date, Reason, From → To |
| FR-INV-018 | The stock action button is not offered for Sold or Returned to Supplier devices |

### 8.2 Stock verification

| ID | Requirement |
|---|---|
| FR-INV-019 | A user with `inventory.adjust` can start a verification and enter IMEIs by scanning or pasting (separated by spaces, new lines, commas or semicolons) |
| FR-INV-020 | The screen shows: Expected (In Stock devices), Matched, Missing (expected but not scanned) and Unexpected (scanned but not In Stock, with their actual status or "Not registered") |
| FR-INV-021 | **Δ** The session can be saved with its scans and results, reopened and printed `[ASSUMED Q-17]` |
| FR-INV-022 | Verification never changes device status |

## 9. Customers (`CUS`)

| Field | Type | Required | Rule |
|---|---|---|---|
| Customer name | text 1–120 | Yes | Names may repeat |
| Mobile | text | Yes **Δ C-01** | FR-GEN-007; unique among customers (`CUSTOMER_MOBILE_EXISTS`) `[ASSUMED Q-28]` |
| Address | text ≤ 250 | Yes **Δ C-01** | |
| Email | text | No | Basic email format when given |
| Notes | text ≤ 500 | No | |
| Active | boolean | Yes | Only the Owner may change it |

| ID | Requirement |
|---|---|
| FR-CUS-001 | A user with `sales.create` can create and edit customers |
| FR-CUS-002 | Customer list: search by name, mobile, address; status filter; CSV export |
| FR-CUS-003 | Customer profile: cards Net sales (sum of the net revenue of the customer's sales, §13.2) and Transactions; tabs Overview, Sales, and Payments (Owner). Staff see only sales they created, and totals computed from those |
| FR-CUS-004 | An inactive customer cannot be chosen for a new sale |
| FR-CUS-005 | The Owner can **redact** a customer on that person's request, giving a reason. Redaction clears the address, email and notes on the customer record, marks the record redacted and inactive, and keeps the name and mobile so the customer's invoices can still be found `[ASSUMED Q-26]` |
| FR-CUS-006 | A redacted customer cannot be chosen for a sale. If the person buys again, the Owner restores the record by entering the address again, which clears the redaction |
| FR-CUS-007 | Redaction does not change issued invoices, which keep the details printed on them, and does not remove earlier audit entries or existing backups. The confirmation dialog says so in plain words. The audit entry for a redaction records which fields were cleared, not their former values |

## 10. Sales (`SAL`)

### 10.1 New sale

Customer box:

| Field | Type | Required | Rule |
|---|---|---|---|
| Customer name | pick or type | Yes | Picking an existing active customer (shown as "name · mobile") fills the other fields read-only |
| Customer number | text | Yes | FR-GEN-007 |
| Address | text | Yes | |

Mobile details (one row per phone, at least one): cascading selections Brand → Model → ROM → RAM → Colour → IMEI, then Price.

Payment box:

| Field | Type | Required | Rule |
|---|---|---|---|
| Payment method | enabled method | Yes | |
| Provider / bank, transaction ID | text | No **Δ C-03** `[ASSUMED Q-07]` | Shown for Bank transfer and Mobile wallet; see §10.2 |
| Discount amount | money | No | ≥ 0 and < subtotal |

| ID | Requirement |
|---|---|
| FR-SAL-001 | A user with `sales.create` can create a sale |
| FR-SAL-002 | Each cascade level offers only values that exist among In Stock devices matching the levels above. An IMEI chosen in another row is not offered. Changing a level clears the levels below it |
| FR-SAL-003 | Price per phone is typed, required, ≥ ৳0.01. It is not limited by cost or target price `[ASSUMED Q-06]` |
| FR-SAL-004 | A typed customer that does not exist is created with the sale. A typed mobile that belongs to another customer is refused (`CUSTOMER_MOBILE_EXISTS`, "Select their profile instead") |
| FR-SAL-005 | The customer must be active and have name, valid mobile and address (`CUSTOMER_INCOMPLETE`) |
| FR-SAL-006 | Subtotal = sum of prices. Total = subtotal − discount. The discount must be less than the subtotal (`DISCOUNT_TOO_LARGE`) |
| FR-SAL-007 | The discount is shared across lines in proportion to price using the allocation rule in §13.1. Line amount = price − line discount |
| FR-SAL-008 | The sale is paid in full: one sale receipt payment equal to the total, by the chosen method, dated today |
| FR-SAL-009 | The payment method must be enabled in settings (`METHOD_DISABLED`). **Δ C-04** Cash is always enabled |
| FR-SAL-010 | Sale date = today (FR-GEN-005), except for an outage sale (FR-SAL-027) |
| FR-SAL-011 | "Preview invoice" runs every rule and returns the invoice exactly as it would be saved, marked "not yet saved", with a placeholder in place of the invoice number. It saves nothing and uses no invoice number |
| FR-SAL-012 | "Confirm sale" re-runs every rule. Each device must still be In Stock (`DEVICE_NOT_AVAILABLE`); two simultaneous confirmations of the same device result in exactly one sale |
| FR-SAL-013 | On confirm, in one transaction: any new customer; the sale with the next invoice number (§10.3); sale lines with snapshots (FR-SAL-014); devices → Sold with a "Sold" event; the sale receipt payment; audit entries. The user is taken to the invoice |
| FR-SAL-014 | Each sale stores snapshots taken at confirmation: customer name, mobile, address, email; business name, address, phone, logo, warranty text, terms; per line the device cost, description (`Model · ROM / Colour / Region / RAM`), IMEI 1 and warranty text |
| FR-SAL-015 | Starting a sale from a device opens the form with that device selected |
| FR-SAL-016 | If no device is In Stock, the form says so and offers "Record a purchase" to users with `purchase.create` |

### 10.1a Outage sales

Used only to enter sales that were written on paper while the system was unavailable (document 11 §11) `[ASSUMED Q-29]`.

| ID | Requirement |
|---|---|
| FR-SAL-027 | A user with Owner role can confirm a sale as an **outage sale** by giving three extra values: the date of the paper sale (not in the future, at most 7 days before today), the paper invoice number (1–30 characters) and a reason (1–300 characters) |
| FR-SAL-028 | An outage sale follows every other sale rule. Its sale date and its payment date are the paper date. The date-order rule applies: the paper date may not be before the latest event of any device on it (`DATE_BEFORE_DEVICE_EVENT`) |
| FR-SAL-029 | The system invoice number is issued at entry, in sequence. The invoice shows the paper date as its date and prints "Paper invoice: {number}" |
| FR-SAL-030 | The same paper invoice number cannot be entered twice (`PAPER_INVOICE_EXISTS`) |
| FR-SAL-031 | Outage sales are marked in the sales history, the Sales Report and the audit history, with the paper number, the reason and who entered them |

### 10.2 Payment details (sales and refunds)

Shown only when the method is not Cash and the amount is greater than zero. All optional `[ASSUMED Q-07]`.

| Method | Fields |
|---|---|
| Bank transfer | Bank name, account number, account holder, branch, transaction ID |
| Mobile wallet | Provider (suggestions: bKash, Nagad, Rocket, Upay), wallet number, account holder, transaction ID |

| ID | Requirement |
|---|---|
| FR-PAY-001 | Payment details are stored with the payment. On invoices, account and wallet numbers are masked to the last 4 digits |
| FR-PAY-002 | Every money movement is a payment record with a `PAY-` number, date, direction (in or out), kind (sale receipt, customer refund, purchase payment, supplier refund), party, method, amount, and what it settles |

### 10.3 Invoice number

| ID | Requirement |
|---|---|
| FR-SAL-017 | Invoice number = `{prefix}-{number padded to 5 digits}`, e.g. `BT-01001`. The number is taken at confirmation and then increases by one |
| FR-SAL-018 | Invoice numbers are unique. Under simultaneous sales, numbers are issued without duplicates and without gaps |
| FR-SAL-019 | If the Owner sets the next number to one already used with the current prefix, the settings change is refused **Δ** (the demo failed later, at the next sale) |

### 10.4 Sale status

```mermaid
stateDiagram-v2
    [*] --> Completed: Confirm sale
    Completed --> PartiallyReturned: Some lines returned
    PartiallyReturned --> Returned: Last line returned
    Completed --> Returned: All lines returned
    Completed --> Cancelled: Cancel sale
```

### 10.5 Invoice document

| ID | Requirement |
|---|---|
| FR-SAL-020 | The invoice shows, from the sale's snapshots: business name, address, phone, logo; "INVOICE", number, date, status; Bill To (name, mobile, address, email); Payment (method, transaction ID, masked account details, device count); lines (description, IMEI, warranty, quantity 1, price, discount, amount); Subtotal, Discount, Grand total, Paid, Refunded (if any); a payment history table when there has been a return or cancellation; warranty and terms; closing thanks line |
| FR-SAL-021 | The invoice never shows cost, supplier, profit or internal notes |
| FR-SAL-022 | The invoice can be printed (A4) and downloaded as PDF. Both have the same content. PDF text is selectable |
| FR-SAL-023 | A cancelled sale's invoice remains viewable and shows "Cancelled" with the date and reason |

### 10.6 History and detail

| ID | Requirement |
|---|---|
| FR-SAL-024 | Sales history: search by invoice, customer, mobile, model, IMEI; filter by status, payment method, date range; columns Invoice / customer, Date, Product / IMEI, Amount, Payment method, Status. Sales Staff see only sales they created (row rule in 09) |
| FR-SAL-025 | Sales CSV export needs Owner role |
| FR-SAL-026 | Sale detail: cards Invoice total and status; Refunded and net revenue; Adjusted gross profit (`cost.view`); the invoice; Linked returns and exchanges (return, date, value, refund, replacement sale link or "Create linked sale"); a notice when the sale is a replacement |

## 11. Returns, exchange, cancellation (`RET`)

### 11.1 Customer return

| Field | Type | Required | Rule |
|---|---|---|---|
| Device | pick | Yes | Lines of this sale not yet returned |
| Verify physical IMEI | 15 digits | Yes | Must equal either IMEI recorded for the device, IMEI 1 or IMEI 2 (`IMEI_MISMATCH`). The system records which one was entered `[ASSUMED Q-27]` |
| Return value | money | Yes | 0 < value ≤ line amount; if the line amount is 0 the value is 0 |
| Return date | date | Yes | FR-GEN-004 to 006; ≥ sale date; ≥ the latest payment or return on this sale |
| Refund method | Cash or enabled method | Yes | |
| Return reason | text 1–300 | Yes | |
| Payment details | §10.2 | No | |
| Continue to a linked replacement sale | checkbox | No | |

| ID | Requirement |
|---|---|
| FR-RET-001 | A user with `sales.refund` can return one device from a sale whose status is Completed or Partially Returned |
| FR-RET-002 | The device must be Sold and on a line of this sale that is not already returned (`LINE_NOT_RETURNABLE`) |
| FR-RET-003 | The refund equals the return value and may not exceed the amount collected on the sale minus refunds already paid (`REFUND_EXCEEDS_COLLECTED`) |
| FR-RET-004 | On save: a customer return with a `RET-` number; the sale line closed as returned; device → Quarantined with a "Customer return · Quarantined" event; sale status → Returned if every line is now returned, otherwise Partially Returned; a customer refund payment when the refund > 0 |
| FR-RET-005 | **Δ** If the return value is less than the line amount, the difference is recorded as "return fee retained" `[ASSUMED Q-05]` |

### 11.2 Exchange

| ID | Requirement |
|---|---|
| FR-RET-006 | A replacement sale is a normal sale (§10) created from a customer return and linked to it. A return can have at most one replacement sale (`EXCHANGE_UNAVAILABLE`) |
| FR-RET-007 | Creating a replacement sale needs `sales.refund`. Its date is today and may not be before the return date |
| FR-RET-008 | The refund for the return and the payment for the replacement are separate payments. No netting `[ASSUMED Q-03]` |
| FR-RET-009 | **Δ C-09** A replacement sale cannot be cancelled. The screen states that it is reversed by returning its device |

### 11.3 Sale cancellation

| Field | Type | Required | Rule |
|---|---|---|---|
| Reason | text 1–300 | Yes | |
| Refund method | Cash or enabled method | Yes | |
| Payment details | §10.2 | No | |

| ID | Requirement |
|---|---|
| FR-RET-010 | A user with `sales.refund` can cancel a sale only when: status is Completed; it is not a replacement sale; every device on it is still Sold (`SALE_NOT_CANCELLABLE`) |
| FR-RET-011 | Cancellation date = today |
| FR-RET-012 | On save: a cancellation record (date, reason, refunded amount, user); sale status → Cancelled; every line closed as cancelled; every device → In Stock with a "Sale cancelled · Stock restored" event; a customer refund payment equal to the amount collected |

## 12. Settings and audit (`SET`, `AUD`)

| Section | Field | Rule |
|---|---|---|
| Business details | Business name | Required |
| | Contact number, Shop address | Optional text |
| | Logo | PNG or JPEG ≤ 2 MB; can be removed |
| | Currency, Timezone | Fixed: BDT, Asia/Dhaka; shown read-only |
| Invoice and payments | Invoice prefix | Required; letters, digits and `-` |
| | Next invoice number | Positive integer; FR-SAL-019 |
| | Accepted payment methods | Cash (always on), Bank transfer, Mobile wallet |
| | Warranty text, Invoice / return terms | Text; applies to new invoices only |
| Inventory | Low-stock threshold | Integer ≥ 0; default 3 |
| | Aging boundaries | Three increasing positive integers; default 30, 60, 90 |
| | Suggestion lists | ROM, RAM, Colour, Region; defaults as the demo |

| ID | Requirement |
|---|---|
| FR-SET-001 | A user with `settings.manage` can view and save each settings section |
| FR-SET-002 | Changing business details, warranty or terms does not change existing invoices |
| FR-SET-003 | **Δ C-12** Custom attribute names are not supported |
| FR-SET-004 | **Δ C-07** There is no function to clear business data |
| FR-AUD-001 | Each audit entry records: time, user, action, record type and ID, reference shown to users (e.g. invoice number), reason when given, and for edits the values before and after |
| FR-AUD-002 | Sign-in, failed sign-in, sign-out, password change and user changes are audited |
| FR-AUD-003 | Audit entries cannot be changed or removed by anyone through the application |
| FR-AUD-004 | Audit history screen (`settings.manage`): search; date range; columns Date and time, Action, Reference, User, Reason; row detail with before and after; CSV export |

### 12.1 Data import (`MIG`)

Used at go-live and afterwards for bulk loading. The file formats and the cutover procedure are in [12-data-migration-cutover.md](12-data-migration-cutover.md).

| ID | Requirement |
|---|---|
| FR-MIG-001 | The Owner can import suppliers, catalog (brand, model, variant) and customers from CSV, and opening stock from an Excel template |
| FR-MIG-002 | Every import has a dry run that applies all the rules of the matching screen (FR-SUP, FR-CAT, FR-CUS, FR-PUR) and returns a row-by-row error report without saving anything |
| FR-MIG-003 | A real import is all-or-nothing per file: if any row fails, nothing is saved (`IMPORT_INVALID`) |
| FR-MIG-004 | Opening stock is recorded as an **opening-stock batch**, not as a purchase. It creates devices that are In Stock with their cost, target price and original acquisition date. It creates no purchase and **no payment**, so reports of money paid are unaffected |
| FR-MIG-005 | Each import is audited with the file name, file fingerprint, row count and user |
| FR-MIG-006 | Each opening-stock row carries: brand, model, ROM, RAM, colour, optional region, IMEI 1, optional IMEI 2, acquisition cost (required, > 0), target price (required, > 0), acquisition date (optional; defaults to the stock-count date; may be earlier than it; not in the future) and supplier (optional `[ASSUMED Q-25]`). Every IMEI rule of FR-PUR-004 applies |
| FR-MIG-007 | The system never invents a cost. A row without a cost is an error |
| FR-MIG-008 | A file is identified by the fingerprint (SHA-256) of its content. A file that was already imported successfully is refused (`IMPORT_DUPLICATE`), so repeating an import cannot create stock twice |
| FR-MIG-009 | Limits: file size 5 MB; 5,000 data rows per file. A larger stock is loaded as several files. Each file is saved in one transaction |
| FR-MIG-010 | Each import batch records its status (validated, imported, failed), start and end time, and counts of rows saved, errors and warnings. The error report of a failed run can be downloaded again |
| FR-MIG-011 | Opening-stock devices appear in stock reports with source "Opening stock" and their batch number. They do not appear in the Purchase Report or the Daily Payment Summary |

## 13. Calculations

### 13.1 Proportional allocation

Used to share an invoice discount across lines. Given a total `T` (integer poisha) and weights `w1…wn` (line prices):

1. Each share is `floor(T × wi / Σw)`.
2. The remaining poisha (`T − Σ shares`) are given out one each, starting from the first line.

Example: `T = 101`, weights equal → `[51, 50]`. The shares always sum to `T`.

### 13.2 Sale figures

| Figure | Formula |
|---|---|
| Line amount | price − line discount |
| Sale total | Σ line amount |
| Collected | Σ sale receipts − Σ customer refunds for the sale |
| Return fee retained | line amount − return value, per return |
| **Net revenue of a sale** | 0 if cancelled; otherwise total − Σ line amount of returned lines + Σ return fees retained. This equals **total − Σ return values refunded**, and equals the sum of the sale's financial events in §13.3 |
| Cost of a sale | 0 if cancelled; otherwise Σ cost snapshot of lines not returned |
| Gross profit of a sale | net revenue − cost |

This is the only definition of net revenue. Sale detail, customer "Net sales", the Dashboard, the Sales Report and the Gross Profit report all use it, and all of them are computed from the financial events below, so they cannot disagree.

### 13.3 Financial events

Reports are built from dated events, so a return next month reduces next month's figures, not the original month's.

| Event | Date | Revenue | Cost | Units |
|---|---|---|---|---|
| Sale line | Sale date | + line amount | + cost snapshot | +1 |
| Customer return | Return date | − line amount | − cost snapshot | −1 |
| Return fee retained | Return date | + (line amount − return value) | 0 | 0 |
| Cancellation, per line | Cancellation date | − line amount | − cost snapshot | −1 |

Return fees retained are part of net revenue and gross profit, and are also shown as their own line ("Return fees retained") in the Sales Report and Gross Profit report so the Owner can see them separately `[ASSUMED Q-05]`.

A cancellation reverses each sale line exactly once: a sale can have only one cancellation, and a cancelled sale cannot be returned or cancelled again.

**Worked example.** A phone is sold for ৳100,000; its cost is ৳80,000. The customer returns it and is refunded ৳90,000.

| Event | Revenue | Cost | Units |
|---|---|---|---|
| Sale line | +100,000 | +80,000 | +1 |
| Customer return | −100,000 | −80,000 | −1 |
| Return fee retained | +10,000 | 0 | 0 |
| **Net** | **10,000** | **0** | **0** |

Net revenue 10,000 = total 100,000 − refund 90,000. Gross profit 10,000. The phone is back in the shop (Quarantined) at its cost of 80,000.

Stock loss events (reported separately from gross profit `[ASSUMED Q-04]`):

| Event | Date | Loss |
|---|---|---|
| Write off | Adjustment date | + device cost |
| Recover | Adjustment date | − device cost |
| Supplier return below cost | Return date | + (cost − refund) |

A device may be written off and recovered any number of times. Each write-off adds a loss equal to its cost and each recover subtracts the same amount, so the net stock loss of a device is its cost while it is Written Off and zero otherwise.

### 13.4 Stock figures

| Figure | Formula |
|---|---|
| Available stock value | Σ cost of In Stock devices |
| Quarantined stock value | Σ cost of Quarantined devices |
| Total held inventory value | Available stock value + Quarantined stock value |
| Age band | With boundaries `a < b < c`: `0–a`, `a+1–b`, `b+1–c`, `c+1+` days |

## 14. Reports and dashboard (`RPT`, `DSH`)

All reports need `reports.view`. Common features:

| ID | Requirement |
|---|---|
| FR-RPT-001 | Every report has free-text search, a date range, the filters listed below, a headline amount, a count of matching records, and a sortable table whose rows link to the underlying record |
| FR-RPT-002 | Every report can be printed and exported to Excel and CSV. Exports contain all matching rows. Amounts are exported as numbers in taka under headers ending "BDT" |
| FR-RPT-003 | CSV files are UTF-8 with a byte-order mark; cells beginning with `=`, `+`, `-` or `@` are escaped |
| FR-RPT-004 | Report totals are summed in poisha, never from rounded display values **Δ** |

| ID | Report | Rows | Columns | Filters | Headline |
|---|---|---|---|---|---|
| FR-RPT-005 | Stock Summary | In Stock and Quarantined devices | Model / variant, Supplier, Source (purchase or opening-stock batch number), IMEI, Acquired, Age (days), Status, Acquisition cost, Target price | Acquired date, product, supplier, status | Three figures for the filtered rows: Available stock value, Quarantined stock value, Total held inventory value |
| FR-RPT-006 | Stock Aging | In Stock devices | As above with Age band in place of Status | Acquired date, product, supplier | Available stock value of the filtered rows |
| FR-RPT-007 | Purchase Report | Purchases | Purchase, Date, Supplier, Units, Total, Paid, Refunds | Date, supplier, product | Σ Total |
| FR-RPT-008 | Sales Report | Financial events (§13.3) | Event date, Invoice, Customer, Product, IMEI, Event, Method **Δ C-16**, Net revenue, Below target flag `[ASSUMED Q-06]` | Date, product, supplier, method | Σ net revenue |
| FR-RPT-009 | Gross Profit | Financial events | Event date, Invoice, Product, IMEI, Event, Net sales, Cost, Gross profit | Date, product, supplier, method | Σ gross profit; second card "Stock losses" for the period **Δ C-10** |
| FR-RPT-010 | Daily Payment Summary | Payments | Date, Type, Reference, Method, Received, Paid / refunded, Transaction ID, Account details | Date, supplier, method | Payments received; payments made. **Δ C-15** Above the list: totals per day and per method |

In the payment report, "Received" is sale receipts and supplier refunds; "Paid / refunded" is purchase payments and customer refunds.

Dashboard (`reports.view`):

| ID | Requirement |
|---|---|
| FR-DSH-001 | Period selector: Today, Last 7 days, Last 30 days. Start date = today − (days − 1) |
| FR-DSH-002 | Cards for the period, from financial events: Sales (Σ revenue, "Net of linked refunds"), Units sold (Σ units), Gross profit (Σ revenue − cost, "Before expenses"). Current position cards: Available inventory (In Stock count), Available stock value, and Quarantined stock value (shown only when greater than zero, labelled "Held for inspection") |
| FR-DSH-003 | Quick actions: New purchase, New sale, Payment history, Find IMEI |
| FR-DSH-004 | Business activity chart: daily net sales revenue against daily purchase totals. **Δ** It covers the selected period (the demo always showed 7 days); "Today" shows the last 7 days |
| FR-DSH-005 | Recent suppliers (last 4 created, with purchase count); Recent sales and Recent purchases within the period |
| FR-DSH-006 | Stock needs attention: active models that are low stock (FR-INV-012), including those with zero. **Δ C-13** inactive models are excluded |
| FR-DSH-007 | Aging stock: the three oldest In Stock devices older than the first aging boundary, with a link to Stock Aging |

## 15. Error catalogue

The API returns the code; the web app shows the message. Messages keep the demo's wording where one existed.

| Code | HTTP | Message |
|---|---|---|
| `AUTH_INVALID` | 401 | Login or password is incorrect. |
| `AUTH_REQUIRED` | 401 | Please sign in again. |
| `FORBIDDEN` | 403 | Owner authorization is required for this action. |
| `OWNER_REQUIRED_FOR_NEW_MASTER` | 403 | Only the owner may create suppliers or products during a purchase. |
| `LAST_OWNER` | 409 | At least one owner must remain active. |
| `VALIDATION_FAILED` | 422 | (field-level messages) |
| `MOBILE_INVALID` | 422 | Use a valid Bangladesh mobile number. |
| `MONEY_INVALID` | 422 | Enter an amount in taka with at most two decimal places. |
| `DATE_INVALID` | 422 | Use a valid date that is not in the future. |
| `DATE_BEFORE_DEVICE_EVENT` | 422 | Transaction date cannot precede the device's latest lifecycle event. |
| `DATE_BEFORE_SETTLEMENT` | 422 | Date cannot precede the invoice's latest settlement event. |
| `BACKDATE_NOT_ALLOWED` | 403 | Only the owner may record a past date. |
| `OUTAGE_DATE_TOO_OLD` | 422 | An outage sale can be dated at most 7 days back. |
| `PAPER_INVOICE_EXISTS` | 409 | This paper invoice number has already been entered. |
| `SUPPLIER_MOBILE_EXISTS` | 409 | A supplier with this mobile already exists. Select their profile instead. |
| `CUSTOMER_MOBILE_EXISTS` | 409 | A customer with this mobile already exists. Select their profile instead. |
| `SUPPLIER_INACTIVE` | 422 | Select an active supplier. |
| `CUSTOMER_INACTIVE` | 422 | Select an active customer. |
| `CUSTOMER_INCOMPLETE` | 422 | Customer name, valid mobile number and address are required. |
| `BILL_EXISTS` | 409 | This bill number is already recorded for the supplier. |
| `BRAND_EXISTS` | 409 | This brand already exists. |
| `MODEL_EXISTS` | 409 | This model already exists for the brand. |
| `VARIANT_EXISTS` | 409 | This variant combination already exists. |
| `VARIANT_AMBIGUOUS` | 422 | More than one variant matches. Choose the region. |
| `CATALOG_INACTIVE` | 422 | Select an active product and variant. |
| `IMEI_INVALID` | 422 | IMEI must be 15 digits and pass the check digit. |
| `IMEI_EXISTS` | 409 | This IMEI is already recorded. |
| `IMEI_MISMATCH` | 422 | Verify the physical IMEI and return date. |
| `DEVICE_NOT_AVAILABLE` | 409 | This device is no longer in stock. |
| `DEVICE_DUPLICATED` | 422 | A device can appear only once per invoice. |
| `INVALID_DEVICE_STATE` | 409 | This action is not available for the device's current status. |
| `DISCOUNT_TOO_LARGE` | 422 | Discount must be less than the subtotal. |
| `METHOD_DISABLED` | 422 | This payment method is disabled. |
| `LINE_NOT_RETURNABLE` | 409 | This device has already been refunded or is not on the invoice. |
| `REFUND_EXCEEDS_LINE` | 422 | Refund exceeds the device's eligible net sale amount. |
| `REFUND_EXCEEDS_COLLECTED` | 422 | Refund exceeds the invoice's remaining net collections. |
| `REFUND_EXCEEDS_COST` | 422 | Return value cannot exceed acquisition cost. |
| `EXCHANGE_UNAVAILABLE` | 409 | Exchange return is unavailable or already settled. |
| `SALE_NOT_CANCELLABLE` | 409 | Only an unreturned completed sale can be cancelled. |
| `EXCHANGE_NOT_CANCELLABLE` | 409 | A replacement sale is reversed by returning its device. |
| `INVOICE_NUMBER_IN_USE` | 409 | Invoice number already exists. Choose a higher number. |
| `SETTINGS_INVALID` | 422 | (field-level messages, e.g. "Use a valid stock threshold and three increasing age boundaries.") |
| `IMPORT_INVALID` | 422 | The file has errors. Download the error report, correct the rows and try again. |
| `IMPORT_DUPLICATE` | 409 | This file has already been imported. |
| `IMPORT_TOO_LARGE` | 413 | The file is too large. Split it into files of at most 5,000 rows. |
| `SUPPLIER_UNKNOWN` | 409 | This device has no recorded supplier and cannot be returned to one. |
| `PASSWORD_CHANGE_REQUIRED` | 403 | Choose a new password to continue. |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | This request cannot be processed. Reload the page and try again. |
| `IF_MATCH_REQUIRED` | 428 | This request cannot be processed. Reload the page and try again. |
| `STALE_VERSION` | 412 | This record was changed by someone else. Review the latest details and try again. |
| `IDEMPOTENCY_CONFLICT` | 422 | This request was already submitted with different details. |
| `NOT_FOUND` | 404 | Record not found. |
| `RATE_LIMITED` | 429 | Too many attempts. Try again shortly. |

## 16. Demo behaviour not carried into version 1

| Demo element | Disposition |
|---|---|
| Commands `pay`, `collectCustomer`, `amendPurchase` (blocked in the demo) | Deferred |
| Credit sale mode, due date, "tendered" amount, Overdue status | Deferred |
| Supplier opening balance, advances, supplier return as credit | Deferred |
| Purchase discount and incidental costs | Deferred (columns reserved) |
| Supplier and customer Ledger tabs | Deferred with dues (**Δ C-08**) |
| Customer payment receipt page | Deferred with collections (**Δ C-08**) |
| Paid / Partially Paid / Unpaid badges | Dropped until dues return (**Δ C-08**) |
| "Walk-in customer" fallback | Dropped (**Δ C-08**) |
| Custom attribute names; variant free-text attributes | Dropped `[ASSUMED Q-12]` |
| Account switching without password | Dropped |
| Reset workspace | Dropped |
| Whole-workspace optimistic check and cross-tab sync | Replaced by FR-GEN-010, FR-GEN-011 and database locking |
| Legacy customer migration (`migrateCustomers`) | Dropped; demo data is not migrated |
