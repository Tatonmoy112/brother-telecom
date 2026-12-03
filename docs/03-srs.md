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
| FR-GEN-016 | **Δ C-06** Every document and master record has a human-readable code with its own prefix: `SUP-`, `CUS-`, `DEV-`, `PUR-`, `PAY-`, `RET-`, `SR-`, `ADJ-`, `VER-`, `IMP-`, `OPN-`. Invoices use the configured prefix. Only invoice numbers are guaranteed to run without gaps (FR-SAL-018); the other codes are unique and increasing. A device code can never be mistaken for an invoice number |
| FR-GEN-017 | Every field that takes an IMEI accepts input from a barcode scanner working as a keyboard: the digits arrive as fast keystrokes followed by Enter. Enter in such a field means "accept this IMEI" and never submits the whole form |
| FR-GEN-018 | Bounds: a money field holds at most ৳1,00,00,000; search text at most 100 characters, with `%` and `_` treated as ordinary characters; page number at most 1,000 |
| FR-GEN-019 | A list can be sorted and filtered only by fields the user is allowed to see. A request to sort or filter by any other field is refused exactly as an unknown field would be, and list totals cover only visible figures |
| FR-GEN-020 | Sensitive actions require the user's password again if it was not entered in the last 10 minutes (`STEP_UP_REQUIRED`). The actions are listed in document 09 §2.6 |

## 3. Access (`AUTH`)

| ID | Requirement |
|---|---|
| FR-AUTH-001 | A user signs in with a login name and password. Login names are unique, case-insensitive |
| FR-AUTH-002 | Sign-in failure returns the same status, code and message (`401 AUTH_INVALID`) for an unknown login, a wrong password, a wrong authenticator code, an inactive account, a paused account and a refused attempt. The real reason is recorded for the Owner, never shown to the person signing in |
| FR-AUTH-003 | An inactive user cannot sign in, and their existing sessions end immediately when they are deactivated |
| FR-AUTH-004 | Sign-out ends the session on the server |
| FR-AUTH-005 | A user has a role: `Owner` or `Sales Staff`. Sales Staff may additionally hold "Allow purchase entry" |
| FR-AUTH-006 | The Owner can create users (name, login, role, password, active, allow purchase entry) and edit them, including setting a temporary password, which expires after 72 hours and must be changed at first use |
| FR-AUTH-007 | At least one active Owner must always exist. A change that would break this is refused (`LAST_OWNER`) |
| FR-AUTH-008 | A user can change their own password by giving the current one |
| FR-AUTH-009 | After sign-in the Owner lands on the Dashboard; Sales Staff land on Inventory |
| FR-AUTH-010 | A request for a screen or action the user may not use shows "Owner access required" and the API returns `FORBIDDEN`. A request for a single record the user may not see (another seller's sale, a device in a hidden status) returns `NOT_FOUND` |
| FR-AUTH-011 | A user whose password was set by the Owner must choose a new password at their next sign-in before doing anything else |
| FR-AUTH-012 | Sign-in is throttled, not locked (document 09 §2.5). Five failures for one account from one network address refuse further attempts for that account from that address for 15 minutes. Twenty failed attempts from one address in 15 minutes are refused (`429 RATE_LIMITED`); successful sign-ins are not counted. Thirty failures for one staff account from any addresses pause it for 15 minutes; an Owner can release it. An Owner account is never paused: its attempts are slowed, and the right password with a valid code still signs in |
| FR-AUTH-013 | If no Owner can sign in, an operator runs the recovery tool on the server after confirming identity by calling back the Owner's number on file and hearing the recovery phrase. The tool sets a temporary password, clears the authenticator, ends that account's sessions, and is recorded and shown to every Owner at next sign-in. It is never available through the web application |
| FR-AUTH-014 | Every Owner account uses a second factor: a 6-digit code from an authenticator app, entered after the password. Enrolment is forced at the Owner's first sign-in and completes only when a valid code is entered |
| FR-AUTH-015 | At enrolment the Owner receives 10 single-use backup codes, shown once. A backup code can replace the authenticator code at sign-in (not in an approval). The Owner can regenerate them, which cancels the old set |
| FR-AUTH-016 | An authenticator code is accepted once. Another Owner, or the recovery tool, can reset an Owner's authenticator; that ends the account's sessions |
| FR-AUTH-017 | An Owner is signed out after 30 minutes without activity and in any case after 12 hours. Staff are signed out after 2 hours without activity and after 7 days |
| FR-AUTH-018 | A user can see their own active sessions (start, last use, address, browser) and end all the others |
| FR-AUTH-019 | When an Owner signs in, a notice lists security events since their last sign-in (document 09 §2.7) and stays until acknowledged |
| FR-AUTH-020 | A password must be 10 to 128 characters and must not be the login name, the display name, the shop name or a commonly used password (`PASSWORD_TOO_COMMON`) |
| FR-AUTH-021 | The system is set up for go-live with two Owner accounts, so the loss of one password or phone does not need the recovery tool |
| FR-AUTH-022 | A failed approval (FR-SAL-035) is counted against the seller who sent it, never as a failed sign-in of the named Owner at that address. After three failed approvals in 15 minutes that seller's approval requests are refused for 15 minutes (`APPROVAL_BLOCKED`) and every Owner is told at their next sign-in |
| FR-AUTH-023 | Creating or editing a user, resetting a password or an authenticator and releasing a paused account ask for the acting user's password every time; the 10-minute window of FR-GEN-020 does not cover them |
| FR-AUTH-024 | An Owner can replace their own authenticator (a new phone) by giving the password and either a current code or a backup code. The old authenticator works until the new one is confirmed; confirming it issues a new set of backup codes |
| FR-AUTH-025 | Five wrong passwords at re-entry (FR-GEN-020, FR-AUTH-023) end the session. They are not counted toward the sign-in throttling of FR-AUTH-012 |
| FR-AUTH-026 | When a session ends while a form is open, the sign-in dialog opens over the form and what was typed is kept. After the same user signs in, the save is repeated and cannot be applied twice. If a different user signs in, the draft is discarded |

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
    Sold --> Quarantined: Customer return, held for inspection
    Sold --> InStock: Customer return, good condition, back to stock
    Quarantined --> Sold: Return voided the same day
    InStock --> Sold: Return voided the same day
    InStock --> Quarantined: Quarantine
    Quarantined --> InStock: Release after inspection
    InStock --> WrittenOff: Write off
    Quarantined --> WrittenOff: Write off
    WrittenOff --> Quarantined: Recover
    InStock --> ReturnedToSupplier: Supplier return
    Quarantined --> ReturnedToSupplier: Supplier return
    ReturnedToSupplier --> InStock: Supplier return voided the same day
    ReturnedToSupplier --> Quarantined: Supplier return voided the same day
    InStock --> Voided: Purchase voided the same day, or opening-stock import undone
    ReturnedToSupplier --> [*]
    Voided --> [*]
```

| ID | Requirement |
|---|---|
| FR-INV-001 | A device is in exactly one of: `In Stock`, `Sold`, `Quarantined`, `Written Off`, `Returned to Supplier`, `Voided`. Voided means the purchase the phone came from was voided on the day it was entered (§7.4), or its opening-stock import was undone (FR-MIG-013): the phone counts in no figure and is shown only to the Owner |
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
| FR-SUP-001 | Create and edit suppliers with the fields above (`SUPPLIER_MOBILE_EXISTS` on duplicate mobile). **Δ C-33** A supplier name is unique, ignoring case and spacing (`SUPPLIER_NAME_EXISTS`), because purchases and the opening-stock import find a supplier by name |
| FR-SUP-002 | Supplier list: search by name, mobile, address; filter by Active / Inactive; columns Supplier, Mobile, Address, Status; CSV export |
| FR-SUP-003 | Supplier profile: header (name, mobile, address); cards Total purchases (sum of purchase totals) and Transactions (count of purchases), where a voided purchase counts as zero and is not a transaction; tabs Overview, Purchases, Payments, Devices |
| FR-SUP-004 | Supplier payment history: every supplier payment and supplier refund with receipt number, date, type, amount |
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
| FR-CAT-002 | Create and edit models (`MODEL_EXISTS`). A model is created under, or moved to, an active brand only; a model whose brand has been switched off can still be edited and keeps that brand |
| FR-CAT-003 | Create and edit variants. The combination model + ROM + RAM + colour + region must be unique (`VARIANT_EXISTS`), whatever the letter case; a variant without a region and one with a region are two variants. A model code, when given, belongs to one variant (`VARIANT_CODE_EXISTS`). A variant is created under an active model, and can be moved only to an active model |
| FR-CAT-004 | Products screen: tabs Product models (card grid: image, status, brand, variant count, available count), Brands, Variants; search; brand filter; "Show inactive" |
| FR-CAT-005 | Model detail: Available units; Available stock value (needs `cost.view`); Units sold = number of sale lines for the model that are not returned or cancelled **Δ C-18** (the demo counted devices currently Sold); variant table |
| FR-CAT-006 | An inactive brand, model or variant cannot be used on a new purchase. Existing stock of an inactive variant can still be sold |
| FR-CAT-008 | Changing the ROM, RAM, colour or region of a variant that already has phones, or moving the variant to another model, renames every one of them, sold or not, in lists and future reports (printed invoices keep what they showed). The edit therefore needs step-up, and the dialog states how many unsold and sold phones it affects. To move one wrongly recorded phone to another variant, use the correction of §8.3 instead |
| FR-CAT-007 | Suggestion lists for ROM, RAM, colour and region come from settings plus values already used on active variants **Δ C-39** (the demo took the values of every variant). The settings list comes first, in the Owner's order; then the other values in use, each once whatever its letter case, ordered as text. A value used only on switched-off variants is not suggested. Typing a value not on the list is allowed |

## 7. Purchases (`PUR`)

### 7.1 New purchase

Header fields:

| Field | Type | Required | Rule |
|---|---|---|---|
| Supplier name | pick or type | Yes | Picking an existing active supplier fills mobile and address read-only |
| Mobile number | text | Yes | FR-GEN-007 |
| Address | text | Yes | |
| Purchase date | date | Yes | FR-GEN-004, FR-GEN-005 |
| Bill number | text 1–60 | Yes | Unique for the supplier **Δ C-11** |

Phone rows (one per physical device, at least one):

| Field | Type | Required | Rule |
|---|---|---|---|
| Brand | pick or type | Yes | |
| Model | pick or type | Yes | |
| ROM | pick or type | Yes | |
| RAM | pick or type | Yes | |
| Colour | pick or type | Yes | |
| Region | pick | Conditional **Δ C-17** | Shown and required only when more than one active variant matches the row's model, ROM, RAM and colour |
| IMEI | 15 digits, typed or scanned | Yes | FR-PUR-004 |
| IMEI 2 | 15 digits | No | Same rules as IMEI |
| Purchase rate | money | Yes | ≥ ৳0.01 |
| Target price | money | Yes | > 0 |

| ID | Requirement |
|---|---|
| FR-PUR-001 | A user with `purchase.create` can record a purchase with the header and rows above |
| FR-PUR-002 | If the typed supplier does not exist, it is created with the purchase. This needs Owner role; otherwise `OWNER_REQUIRED_FOR_NEW_MASTER`. A typed mobile that belongs to another supplier is refused. A typed name matching an inactive supplier is refused (`SUPPLIER_INACTIVE`), and a typed name matching an active supplier that has another mobile is refused (`SUPPLIER_NAME_EXISTS`) |
| FR-PUR-003 | If a typed brand, model or variant does not exist, it is created with the purchase (Owner only, same error). Existing items are matched ignoring case and spacing. The supplier, brand, model and variant used must be active |
| FR-PUR-004 | Each IMEI must be exactly 15 digits, pass the Luhn check (`IMEI_INVALID`), differ from every other IMEI in the same request, and never have been recorded on any device in either slot (`IMEI_EXISTS`) |
| FR-PUR-005 | Purchase total = sum of purchase rates. Discount and extra costs are zero in v1 |
| FR-PUR-006 | Device cost = its purchase rate |
| FR-PUR-007 | The purchase is paid in full in Cash at entry: one supplier payment equal to the total, dated the purchase date, allocated to this purchase |
| FR-PUR-008 | On save, in one transaction: any new supplier and catalog items; the purchase with a `PUR-` number; one purchase line and one device per row (status In Stock, condition New, acquired = purchase date); a "Purchased / Received" device event per device; the supplier payment; audit entries |
| FR-PUR-009 | The form shows a running summary: phone count, "Paid in Cash", purchase total. After saving, the user is taken to the purchase detail |
| FR-PUR-010 | A posted purchase cannot be edited or deleted. **Δ C-35** It can be voided as a whole on the day it was entered (§7.4), and the details of a phone on it can be corrected (§8.3) |
| FR-PUR-016 | **Δ C-27** The New purchase page has a "Scan IMEI" field above the phone boxes, focused when the page opens. Each IMEI scanned (or typed and confirmed with Enter) opens a new "Phone N" box, as "Add phone" does, with that IMEI stored in the box's IMEI field. Focus then returns to the scan field |
| FR-PUR-017 | At the moment of scanning the IMEI is checked: 15 digits and a valid check digit (`IMEI_INVALID`); not already in another box of this purchase; not already recorded in the system (`IMEI_EXISTS`, checked on the server at once). A failed scan opens no box and shows the reason beside the scan field. All checks run again when the purchase is saved |
| FR-PUR-018 | A box opened by a scan has Brand, Model, ROM, RAM, Colour, Purchase rate and Target price empty. Each box after the first has a "Same as phone above" button that copies those seven values from the previous box. Nothing is copied unless the button is pressed |
| FR-PUR-019 | Scanning while the cursor is in a box's own IMEI or IMEI 2 field fills that field and opens no new box. The page shows a running count of phones. "Add phone", manual typing and "Remove" work as before |

### 7.2 Purchase history and detail

| ID | Requirement |
|---|---|
| FR-PUR-011 | Purchase history: search by purchase number, bill number, supplier, model, IMEI; filter by supplier and date range; columns Purchase / supplier, Date, Products / units, Total, Paid; CSV export (needs `cost.view` and step-up). A user without `cost.view` sees only the purchases they entered |
| FR-PUR-012 | Purchase detail: cards Invoice total (with bill number) and Paid (with any supplier refunds); Received devices (product, IMEI, acquisition cost if `cost.view`, target price, condition, status); Associated payments (Owner); print summary |
| FR-PUR-020 | **Δ C-28** A user without `cost.view` can open only purchases they entered themselves; any other purchase is "not found" to them |

### 7.3 Supplier return

| Field | Type | Required | Rule |
|---|---|---|---|
| Refund amount | money | Yes | > 0 and ≤ device cost. Default = cost |
| Return date | date | Yes | FR-GEN-004 to 006; ≥ acquired date |
| Return reason | text 1–300 | Yes | |

| ID | Requirement |
|---|---|
| FR-PUR-013 | A user with `inventory.adjust` can return a device that is In Stock or Quarantined to its original supplier. A device loaded as opening stock without a supplier cannot be returned to a supplier (`SUPPLIER_UNKNOWN`) |
| FR-PUR-014 | On save: a supplier return with an `SR-` number (settlement Refund); a supplier refund payment allocated to it; device status Returned to Supplier; a "Returned to supplier" event |
| FR-PUR-015 | **Δ C-10** If the refund is less than the device cost, the difference is recorded as a stock loss on the return date |

### 7.4 Voiding a purchase or a supplier return

**Δ C-35.** A purchase or a supplier return entered by mistake can be undone on the same day and entered again. This is the only way to correct a wrong purchase rate, supplier or bill.

| Field | Type | Required | Rule |
|---|---|---|---|
| Reason | text 1–300 | Yes | |

| ID | Requirement |
|---|---|
| FR-PUR-021 | A user with `inventory.adjust` can void a purchase, after step-up, only when: it was entered today; it is not already voided; and every phone on it is still In Stock with nothing recorded on it since it was received. Otherwise `PURCHASE_NOT_VOIDABLE`, naming the phones that prevent it |
| FR-PUR-022 | On void of a purchase, in one transaction: the purchase is marked voided with the reason, the user and the time; every phone on it → Voided with a "Purchase voided" event; its IMEIs become free; the Cash payment is cancelled by a reversal entry of the same amount and date |
| FR-PUR-023 | A voided purchase and its phones count in no stock figure, report total or supplier total. The purchase stays in purchase history and the audit history marked "Voided", for users with `cost.view`. The same bill number and the same IMEIs can be entered again |
| FR-PUR-024 | A user with `inventory.adjust` can void a supplier return, after step-up, only when it was entered today, is not already voided, and nothing has been recorded on the phone since (`SUPPLIER_RETURN_NOT_VOIDABLE`) |
| FR-PUR-025 | On void of a supplier return: the return is marked voided; the phone goes back to the status it had before the return (In Stock or Quarantined) with a "Supplier return voided" event; the refund is cancelled by a reversal entry of the same amount and date; any stock loss recorded for it is withdrawn |

## 8. Inventory (`INV`)

| ID | Requirement |
|---|---|
| FR-INV-005 | Inventory header cards: Available devices (In Stock count); Available stock value (`cost.view`) or Available models (others); Quarantined devices, with Quarantined stock value beneath the count for users with `cost.view` |
| FR-INV-006 | All devices tab: columns Target price, Device / product, IMEI / ID, Supplier and Acquisition cost (`cost.view`), Received / age, Status, action Sell (In Stock) or Details |
| FR-INV-007 | Stock overview tab: one row per model with matching units, suppliers (`cost.view`), variants, available stock value (`cost.view`), badge Low stock / Available, link to that model's devices |
| FR-INV-008 | Filters for both tabs: search (model, IMEI, device code); Status (default In Stock); Supplier (`cost.view`); Brand; Region; ROM; Colour; received date range. CSV export of the filtered list (needs `cost.view` and step-up; staff have no exports) |
| FR-INV-009 | Model stock screen: the device table for one model with an added Variant filter, plus Supplier breakdown (`cost.view`) and Variant breakdown; clicking a breakdown row filters the table |
| FR-INV-010 | Device details: device code, IMEI 1, IMEI 2, brand, model, ROM / RAM, colour / region, model code, condition, warranty, target price, received date and age; with `cost.view` also supplier, the purchase or opening-stock batch it came from, acquisition cost and internal notes; timeline of events (for a user without `cost.view`: without events into or out of a status that user cannot see, and without correction events); linked sales (selling price; gross profit with `cost.view`) |
| FR-INV-011 | Age in days = today − acquired date |
| FR-INV-012 | A model is low stock when its count of In Stock devices ≤ the low-stock threshold |
| FR-INV-013 | Global IMEI search: from 3 typed digits, match any part of IMEI 1 or IMEI 2 across all statuses the user may see; up to 7 results; selecting one opens device details. A full 15-digit entry followed by Enter, as a scanner sends it, opens that device directly when it exists and the user may see it |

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
| FR-INV-016 | **Δ C-10** A write-off records a stock loss equal to the device cost. A recover records the reversal of that loss |
| FR-INV-017 | Adjustment history: Reference, Device, Action, Date, Reason, From → To |
| FR-INV-018 | The stock action button is not offered for Sold or Returned to Supplier devices |

### 8.2 Stock verification

| ID | Requirement |
|---|---|
| FR-INV-019 | A user with `inventory.adjust` can start a verification and enter IMEIs by scanning or pasting (separated by spaces, new lines, commas or semicolons), at most 20,000 in one session |
| FR-INV-020 | The screen shows: Expected (In Stock devices), Matched, Missing (expected but not scanned) and Unexpected (scanned but not In Stock, with their actual status or "Not registered"), and **Changed during the count**: phones that were sold, bought, returned or adjusted after the count started. These are listed with what happened and are never shown as missing or unexpected, so a count taken while the shop is open gives no false alarms |
| FR-INV-021 | **Δ C-22** The session can be saved with its scans and results, reopened and printed |
| FR-INV-022 | Verification never changes device status |

### 8.3 Correcting a phone's details

**Δ C-36.** What was typed about a phone at purchase can be corrected while the phone has never been sold.

| Field | Type | Required | Rule |
|---|---|---|---|
| IMEI | 15 digits, typed or scanned | No | FR-PUR-004 |
| IMEI 2 | 15 digits, or empty to remove it | No | FR-PUR-004 |
| Brand → Model → ROM → RAM → Colour → Region | pick | No | An existing active variant |
| Cost; Supplier | money; pick, or none | No | Opening-stock phones only (FR-INV-025) |
| Reason | text 1–300 | Yes | |

| ID | Requirement |
|---|---|
| FR-INV-023 | A user with `inventory.adjust` can correct, after step-up and with a reason, the IMEI, the IMEI 2 and the variant of a phone that is In Stock or Quarantined and has never been on a sale. A phone that has been sold at any time keeps what its invoice shows (`DEVICE_NOT_CORRECTABLE`) |
| FR-INV-024 | A corrected IMEI follows every rule of FR-PUR-004. The old number is kept in the phone's history and becomes free to be recorded on another phone |
| FR-INV-025 | For a **purchased** phone, the purchase rate, cost and supplier cannot be corrected this way; they are corrected by voiding the purchase on the day it was entered (§7.4). **Δ C-38** For an **opening-stock** phone that has never been sold, a separate correction, Owner only like every import action (FR-MIG-017), may change its cost (> 0) and its supplier (an active supplier, or none), because no purchase and no payment depend on them; the batch's total follows. The acquired date is never corrected |
| FR-INV-026 | Each correction adds a "Details corrected" entry to the phone's timeline and an audit entry with the old and new values and the reason |

### 8.4 Changing a target price

**Δ C-37.** Phone prices fall over time. The target price set at purchase can be changed for phones not yet sold.

| ID | Requirement |
|---|---|
| FR-INV-027 | A user with `inventory.adjust` can change, after step-up, the target price (> 0) of one phone that is In Stock or Quarantined |
| FR-INV-028 | The same user can set one new target price for every In Stock and Quarantined phone of a variant in one action (at most 2,000 phones). The screen shows how many phones will change and their current prices before confirmation |
| FR-INV-029 | A sold phone is not affected: each sale keeps the target price in force when it was confirmed, for the below-target flag and for the staff price limit (FR-SAL-033). The purchase detail keeps the target price entered at purchase |
| FR-INV-030 | Every change is in the audit history with the old and new price, appears on the phone's timeline, and is listed in the Owner review list (FR-DSH-008) |

## 9. Customers (`CUS`)

| Field | Type | Required | Rule |
|---|---|---|---|
| Customer name | text 1–120 | Yes | Names may repeat |
| Mobile | text | Yes **Δ C-01** | FR-GEN-007; unique among customers (`CUSTOMER_MOBILE_EXISTS`) |
| Address | text ≤ 250 | Yes **Δ C-01** | |
| Email | text ≤ 254 | No | Basic email format when given |
| Notes | text ≤ 500 | No | |
| Active | boolean | Yes | Only the Owner may change it |

| ID | Requirement |
|---|---|
| FR-CUS-001 | A user with `sales.create` can create and edit customers |
| FR-CUS-002 | Customer list: search by name, mobile, address; status filter. **Δ C-29** CSV export needs `cost.view` and step-up; staff cannot export the customer list |
| FR-CUS-003 | Customer profile: cards Net sales (sum of the net revenue of the customer's sales, §13.2) and Transactions; tabs Overview, Sales, and Payments (Owner). Staff see only sales they created, and totals computed from those |
| FR-CUS-004 | An inactive customer cannot be chosen for a new sale |
| FR-CUS-005 | The Owner can **redact** a customer on that person's request, giving a reason. Redaction clears the address, email and notes on the customer record, marks the record redacted and inactive, and keeps the name and mobile so the customer's invoices can still be found |
| FR-CUS-006 | A redacted customer cannot be chosen for a sale. If the person buys again, the Owner restores the record by entering the address again, which clears the redaction and makes the customer active again |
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
| Discount amount | money | No | ≥ 0 and < subtotal |

| ID | Requirement |
|---|---|
| FR-SAL-001 | A user with `sales.create` can create a sale |
| FR-SAL-002 | Each cascade level offers only values that exist among In Stock devices matching the levels above. An IMEI chosen in another row is not offered. Changing a level clears the levels below it |
| FR-SAL-003 | Price per phone is typed, required, ≥ ৳0.01. It is not limited by cost or target price |
| FR-SAL-004 | A typed customer that does not exist is created with the sale. A typed mobile that belongs to another customer is refused (`CUSTOMER_MOBILE_EXISTS`, "Select their profile instead") |
| FR-SAL-005 | The customer must be active and have name, valid mobile and address (`CUSTOMER_INCOMPLETE`) |
| FR-SAL-006 | Subtotal = sum of prices. Total = subtotal − discount. The discount must be less than the subtotal (`DISCOUNT_TOO_LARGE`) |
| FR-SAL-007 | The discount is shared across lines in proportion to price using the allocation rule in §13.1. Line amount = price − line discount |
| FR-SAL-008 | The sale is paid in full: one sale receipt payment equal to the total, in Cash, dated today |
| FR-SAL-009 | **Δ C-23** Every sale is paid in Cash. The form shows "Cash" as fixed text. No other payment method is offered, accepted by the API or recorded |
| FR-SAL-010 | Sale date = today (FR-GEN-005), except for an outage sale (FR-SAL-027) |
| FR-SAL-011 | "Preview invoice" runs every rule and returns the invoice exactly as it would be saved, marked "not yet saved" with a full-page "NOT SAVED · NOT A RECEIPT" watermark. A preview cannot be printed or saved as PDF, with a placeholder in place of the invoice number. It saves nothing and uses no invoice number |
| FR-SAL-012 | "Confirm sale" re-runs every rule. Each device must still be In Stock (`DEVICE_NOT_AVAILABLE`); two simultaneous confirmations of the same device result in exactly one sale |
| FR-SAL-013 | On confirm, in one transaction: any new customer; the sale with the next invoice number (§10.3); sale lines with snapshots (FR-SAL-014); devices → Sold with a "Sold" event; the sale receipt payment; audit entries. The user is taken to the invoice |
| FR-SAL-014 | Each sale stores snapshots taken at confirmation: customer name, mobile, address, email; business name, address, phone, logo, warranty text, terms; per line the device cost, description (`Model · ROM / Colour / Region / RAM`), IMEI 1 and warranty text |
| FR-SAL-015 | Starting a sale from a device opens the form with that device selected |
| FR-SAL-016 | If no device is In Stock, the form says so and offers "Record a purchase" to users with `purchase.create` |
| FR-SAL-032 | **Δ C-26** The New sale page has a "Scan IMEI" field above the phone rows. Scanning the IMEI (either slot) of an In Stock device adds a row for it with Brand, Model, ROM, RAM, Colour and IMEI filled and the cursor in Price. A scan of a device that is not In Stock, is unknown, or is already on the form adds nothing and says why (`SCAN_NOT_IN_STOCK`). Choosing a phone through the lists (FR-SAL-002) is unchanged |
| FR-SAL-033 | **Δ C-30** The Owner sets a staff price limit: the percentage below a phone's target price at which staff may sell, 0 to 100, default 0. For a sale made by a user who is not an Owner, each phone's amount after its share of the discount must be at least target price × (1 − limit ÷ 100) |
| FR-SAL-034 | A staff sale below the limit is refused (`PRICE_BELOW_LIMIT`, naming the phones) unless it carries a valid approval |
| FR-SAL-035 | An approval is given by an Owner entering their login, password and authenticator code in an approval dialog on the seller's screen. It applies to that exact sale (same customer, phones, prices and discount), can be used once, and expires after 5 minutes (`APPROVAL_INVALID`). It does not sign the Owner in on that computer. Only the authenticator code is accepted, not a backup code, and the approver must still be active when the sale is confirmed |
| FR-SAL-036 | A sale made with an approval records who approved it, shows in the sale detail for users with `cost.view`, and appears in the Owner review list |

### 10.1a Outage sales

Used only to enter sales that were written on paper while the system was unavailable (document 11 §11).

| ID | Requirement |
|---|---|
| FR-SAL-027 | A user with Owner role can confirm a sale as an **outage sale** by giving three extra values: the date of the paper sale (not in the future), the paper invoice number (1–30 characters) and a reason (1–300 characters) |
| FR-SAL-028 | An outage sale follows every other sale rule. Its sale date and its payment date are the paper date whenever the rules allow it. When they do not, because the paper date is more than 7 days before today or a phone on the sale has had a later event (FR-GEN-006), the sale is still accepted: it is dated with the earliest date that is allowed, and the paper date is kept beside it and shown on the invoice, the sale detail and the Sales Report. The form shows the date that will be used before the Owner confirms |
| FR-SAL-029 | The system invoice number is issued at entry, in sequence. The invoice shows the paper date as its date and prints "Paper invoice: {number}" |
| FR-SAL-030 | The same paper invoice number cannot be entered twice (`PAPER_INVOICE_EXISTS`) |
| FR-SAL-031 | Outage sales are marked in the sales history, the Sales Report and the audit history, with the paper number, the reason and who entered them |

### 10.2 Payment records

Every sale, purchase and refund is Cash **Δ C-23**. The system stores no bank account, wallet or card details and no transaction references.

| ID | Requirement |
|---|---|
| FR-PAY-001 | Every payment and refund is recorded as Cash. A request that names a payment method, a transaction reference or account details is rejected (`VALIDATION_FAILED`) |
| FR-PAY-002 | Every money movement is a payment record with a `PAY-` number, date, direction (in or out), kind (sale receipt, customer refund, purchase payment, supplier refund), party, amount, and what it settles |

### 10.3 Invoice number

| ID | Requirement |
|---|---|
| FR-SAL-017 | Invoice number = `{prefix}-{number padded to 5 digits}`, e.g. `BT-01001`. The number is taken at confirmation and then increases by one |
| FR-SAL-018 | Invoice numbers are unique. Under simultaneous sales, numbers are issued without duplicates and without gaps |
| FR-SAL-019 | If the Owner sets the next number to one already used with the current prefix, the settings change is refused **Δ C-21** (the demo failed later, at the next sale) |

### 10.4 Sale status

```mermaid
stateDiagram-v2
    [*] --> Completed: Confirm sale
    Completed --> PartiallyReturned: Some lines returned
    PartiallyReturned --> Returned: Last line returned
    Completed --> Returned: All lines returned
    Completed --> Cancelled: Cancel sale, or its exchange voided
    PartiallyReturned --> Completed: Its only return voided
    Returned --> PartiallyReturned: One of its returns voided
    Returned --> Completed: Its only return voided
```

### 10.5 Invoice document

| ID | Requirement |
|---|---|
| FR-SAL-020 | The invoice shows, from the sale's snapshots: business name, address, phone, logo; "INVOICE", number, date, status; Bill To (name, mobile, address, email); Payment ("Cash", device count; on a replacement sale also "Exchange credit (return RET-…)" and the Cash actually paid); lines (description, IMEI, warranty, quantity 1, price, discount, amount); Subtotal, Discount, Grand total, Paid, Refunded (if any); a payment history table when there has been a return, exchange or cancellation (on the original sale of an exchange it includes the line "Exchange credit to invoice {number}", so the invoice does not show money as still held that now sits on the replacement invoice); warranty and terms; closing thanks line |
| FR-SAL-021 | The invoice never shows cost, supplier, profit or internal notes |
| FR-SAL-022 | The invoice can be printed (A4) and downloaded as PDF. Both have the same content. PDF text is selectable |
| FR-SAL-023 | A cancelled sale's invoice remains viewable and shows "Cancelled" with the date and reason |

### 10.6 History and detail

| ID | Requirement |
|---|---|
| FR-SAL-024 | Sales history: search by invoice (the system number or a paper invoice number), customer, mobile, model, IMEI; filter by status, date range; columns Invoice / customer, Date, Product / IMEI, Amount, Status. Sales Staff see only sales they created (row rule in 09) |
| FR-SAL-025 | Sales CSV export needs `cost.view` and step-up |
| FR-SAL-026 | Sale detail: cards Invoice total and status; Refunded and net revenue; Adjusted gross profit (`cost.view`); the invoice; Linked returns and exchanges (return, date, value, Cash refunded, exchange credit, replacement sale link); a notice when the sale is a replacement |

## 11. Returns, exchange, cancellation (`RET`)

### 11.1 Customer return

The Owner inspects the phone before anything is recorded and takes it back only if satisfied. The system enforces no time limit.

| Field | Type | Required | Rule |
|---|---|---|---|
| Device | pick | Yes | Lines of this sale not yet returned |
| Verify physical IMEI | 15 digits, typed or scanned | Yes | Must equal either IMEI recorded for the device, IMEI 1 or IMEI 2 (`IMEI_MISMATCH`). The system records which one was entered |
| Return value | money | Yes | Decided by the Owner. 0 < value ≤ line amount; if the line amount is 0 the value is 0 |
| Condition | Good / Faulty / Damaged | Yes **Δ C-25** | |
| Destination | Hold for inspection / Back to stock now | Yes **Δ C-25** | Default "Hold for inspection". "Back to stock now" is allowed only when the condition is Good (`RESTOCK_NOT_ALLOWED`) |
| Return date | date | Yes | FR-GEN-004 to 006; ≥ sale date; ≥ the latest payment or return on this sale. Always today for an exchange |
| Return reason | text 1–300 | Yes | |
| Settlement | Refund / Exchange | Yes | "Exchange" opens §11.2 |

| ID | Requirement |
|---|---|
| FR-RET-001 | A user with `sales.refund` can return one device from a sale whose status is Completed or Partially Returned |
| FR-RET-002 | The device must be Sold and on a line of this sale that is not already returned (`LINE_NOT_RETURNABLE`) |
| FR-RET-003 | The return value may not exceed the amount collected on the sale (`REFUND_EXCEEDS_COLLECTED`). With settlement Refund, the whole return value is paid to the customer in Cash |
| FR-RET-004 | On save: a customer return with a `RET-` number, its settlement, condition and destination; the sale line closed as returned; device → Quarantined (event "Customer return · Held for inspection") or → In Stock (event "Customer return · Back to stock"); sale status → Returned if every line is now returned, otherwise Partially Returned; with settlement Refund, a customer refund payment when the value > 0 |
| FR-RET-005 | If the return value is less than the line amount, the difference is recorded as "return fee retained" |

### 11.2 Exchange

**Δ C-24.** An exchange is one command. The return of §11.1 and a replacement sale are saved together, and only the difference changes hands.

Extra fields when the settlement is Exchange:

| Field | Type | Required | Rule |
|---|---|---|---|
| Replacement phones | one or more rows, as on a sale (§10.1), by selection or scan | Yes | In Stock; not the phone being returned |
| Price per phone | money | Yes | ≥ ৳0.01 |
| Discount on the replacement | money | No | ≥ 0 and < replacement subtotal |

| ID | Requirement |
|---|---|
| FR-RET-006 | A user with `sales.refund` can exchange: the return and the replacement sale are saved in one transaction, or neither is. The replacement sale is made to the customer of the original sale, is dated today, and follows every sale rule of §10. A customer who is inactive or redacted can be refunded but cannot exchange (`CUSTOMER_INACTIVE`); the dialog then offers Refund only and says why |
| FR-RET-007 | Settlement, where V is the return value and T the replacement total: the **exchange credit** is `min(V, T)`. If T > V the customer pays `T − V` in Cash (one sale receipt). If T < V the shop pays `V − T` in Cash (one customer refund). If T = V no payment is recorded |
| FR-RET-008 | The dialog shows V, T and the difference with its direction ("Customer pays" or "Shop pays") before confirmation, and offers a preview of the replacement invoice. Previewing saves nothing |
| FR-RET-009 | **Δ C-09** A replacement sale cannot be cancelled (`EXCHANGE_NOT_CANCELLABLE`). The screen states that it is reversed by returning its device. When such a device is returned, its return value may be paid out in Cash up to the amount collected on the replacement sale, where collected includes the exchange credit |
| FR-RET-013 | The Daily Payment Summary shows only the Cash that changed hands in an exchange. The Sales Report shows the return and the replacement sale as two events |

Worked examples (the customer returns a phone and the Owner agrees a return value of ৳9,000):

| Replacement total | Exchange credit | Cash received | Cash refunded | Check: value = credit + refunded | Check: total = credit + received |
|---|---|---|---|---|---|
| 12,000 | 9,000 | 3,000 | 0 | 9,000 = 9,000 + 0 | 12,000 = 9,000 + 3,000 |
| 7,000 | 7,000 | 0 | 2,000 | 9,000 = 7,000 + 2,000 | 7,000 = 7,000 + 0 |
| 9,000 | 9,000 | 0 | 0 | 9,000 = 9,000 + 0 | 9,000 = 9,000 + 0 |

### 11.3 Sale cancellation

| Field | Type | Required | Rule |
|---|---|---|---|
| Reason | text 1–300 | Yes | |

| ID | Requirement |
|---|---|
| FR-RET-010 | A user with `sales.refund` can cancel a sale only when: status is Completed; it is not a replacement sale; every device on it is still Sold (`SALE_NOT_CANCELLABLE`) |
| FR-RET-011 | Cancellation date = today |
| FR-RET-012 | On save: a cancellation record (date, reason, refunded amount, user); sale status → Cancelled; every line closed as cancelled; every device → In Stock with a "Sale cancelled · Stock restored" event; a customer refund payment equal to the amount collected |

### 11.4 Voiding a return

**Δ C-34.** A return entered by mistake (wrong value, condition, destination or phone) can be undone on the same day and entered again. Without this, a mistyped return value would stay in the cash figures permanently.

| Field | Type | Required | Rule |
|---|---|---|---|
| Reason | text 1–300 | Yes | |

| ID | Requirement |
|---|---|
| FR-RET-014 | A user with `sales.refund` can void a customer return, after step-up, only when: it was entered today; it is not already voided; and nothing has happened to the returned phone since (it has not been released, sold, written off or sent to the supplier). Otherwise `RETURN_NOT_VOIDABLE` |
| FR-RET-015 | On void of a return settled by Refund, in one transaction: the return is marked voided with the reason, the user and the time; the sale line is open again; the phone → Sold with a "Return voided" event; the sale status is recomputed; the Cash refund is cancelled by a reversal entry of the same amount and date |
| FR-RET-016 | An exchange is voided as a whole. In addition to FR-RET-015, the replacement sale is cancelled, its phones → In Stock, and any Cash the customer paid for the difference is refunded. This is allowed only while every replacement phone is still Sold on that sale |
| FR-RET-017 | A voided return counts in no revenue, profit or return figure. The return, the refund and the reversal all remain visible in the sale detail, the payment history and the audit history, marked "Voided" |
| FR-RET-018 | After a void, the same line can be returned or exchanged again |
| FR-RET-019 | The invoice number of a replacement sale withdrawn by a void is not reused; the invoice remains viewable and shows "Cancelled · exchange voided" |

## 12. Settings and audit (`SET`, `AUD`)

| Section | Field | Rule |
|---|---|---|
| Business details | Business name | Required |
| | Contact number, Shop address | Optional text |
| | Logo | PNG or JPEG ≤ 2 MB; can be removed |
| | Currency, Timezone | Fixed: BDT, Asia/Dhaka; shown read-only |
| Invoicing | Invoice prefix | Required; letters, digits and `-` |
| | Next invoice number | Positive integer; FR-SAL-019 |
| | Warranty text, Invoice / return terms | Text; applies to new invoices only |
| Sales | Staff price limit | Whole percentage 0 to 100; default 0 (staff may not sell below target price without approval) |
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
| FR-AUD-002 | Sign-in, sign-out, password change and user changes are audited. A failed sign-in is recorded as a security event, kept 90 days, not in the permanent audit history (document 09 §7) |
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
| FR-MIG-006 | Each opening-stock row carries: brand, model, ROM, RAM, colour, optional region, IMEI 1, optional IMEI 2, acquisition cost (required, > 0), target price (required, > 0), acquisition date (optional; defaults to the stock-count date; may be earlier than it; not in the future) and supplier (optional). Every IMEI rule of FR-PUR-004 applies |
| FR-MIG-007 | The system never invents a cost. A row without a cost is an error |
| FR-MIG-008 | A file is identified by the fingerprint (SHA-256) of its content. A file that was already imported successfully is refused (`IMPORT_DUPLICATE`), so repeating an import cannot create stock twice |
| FR-MIG-009 | Limits: file size 5 MB; 5,000 data rows per file. A larger stock is loaded as several files. Each file is saved in one transaction |
| FR-MIG-010 | Each import batch records its status (validated, imported, failed), start and end time, and counts of rows saved, errors and warnings. The error report of a failed run can be downloaded again |
| FR-MIG-011 | Opening-stock devices appear in stock reports with source "Opening stock" and their batch number. They do not appear in the Purchase Report or the Daily Payment Summary |
| FR-MIG-012 | Uploaded import files and their error reports can be downloaded only by an Owner, after step-up. They are deleted 30 days after the import; the batch record with its fingerprint and counts stays |
| FR-MIG-013 | **Δ C-38** The Owner can undo an imported opening-stock batch, after step-up and with a reason, at any time while every phone of the batch is still In Stock with nothing recorded on it since the import (`IMPORT_NOT_VOIDABLE`, stating how many phones prevent it) |
| FR-MIG-014 | Undoing a batch marks it "Voided" in the import history; its phones → Voided and count in no figure; their IMEIs become free. Suppliers and catalog items the import created stay. A corrected file, or the same file, can then be imported |
| FR-MIG-015 | Supplier, catalog and customer imports never change an existing record. A row identical to an existing record is skipped and counted as "already present"; a row with the same name or mobile as an existing record but other details is an error that names the difference |
| FR-MIG-016 | A CSV file must be UTF-8 (with or without a byte-order mark); any other encoding is refused (`IMPORT_ENCODING`) with the instruction to save the file as "CSV UTF-8". Names in Bangla are loaded unchanged |
| FR-MIG-017 | The Owner can correct, after step-up and with a reason, the cost and the supplier of an opening-stock phone that is In Stock or Quarantined and has never been sold (`DEVICE_NOT_CORRECTABLE` otherwise, and always for a purchased phone). The batch's recorded total cost follows. The correction is on the phone's timeline and in the audit history with old and new values |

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
| Collected | Σ Cash receipts for the sale + exchange credit applied to it − Σ Cash refunds paid on it − exchange credit carried from its returns to replacement sales. (When a phone from this sale is exchanged, the part of its value set against the new sale is no longer held on this one.) Amount due on a sale = net revenue − collected, and is always zero in version 1 |
| Exchange credit | In an exchange, the part of the return value that is set against the replacement sale instead of being paid out in Cash |
| Return fee retained | line amount − return value, per return |
| Voided return | A voided return (§11.4) is left out of every figure in this table. Its refund is cancelled by its reversal in Collected, and its exchange credit no longer counts on either sale |
| **Net revenue of a sale** | 0 if cancelled; otherwise total − Σ line amount of returned lines + Σ return fees retained. This equals **total − Σ return values** (a return value counts whether it was paid out in Cash or used as exchange credit), and equals the sum of the sale's financial events in §13.3 |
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

Return fees retained are part of net revenue and gross profit, and are also shown as their own line ("Return fees retained") in the Sales Report and Gross Profit report so the Owner can see them separately.

A cancellation reverses each sale line exactly once: a sale can have only one cancellation, and a cancelled sale cannot be returned or cancelled again.

A voided return (§11.4) produces no financial event: its "Customer return" and "Return fee retained" rows are withdrawn. Voiding an exchange also cancels the replacement sale, whose lines are reversed on the same day they were sold.

**Worked example.** A phone is sold for ৳100,000; its cost is ৳80,000. The customer returns it and is refunded ৳90,000.

| Event | Revenue | Cost | Units |
|---|---|---|---|
| Sale line | +100,000 | +80,000 | +1 |
| Customer return | −100,000 | −80,000 | −1 |
| Return fee retained | +10,000 | 0 | 0 |
| **Net** | **10,000** | **0** | **0** |

Net revenue 10,000 = total 100,000 − refund 90,000. Gross profit 10,000. The phone is back in the shop (Quarantined) at its cost of 80,000.

Stock loss events (reported separately from gross profit):

| Event | Date | Loss |
|---|---|---|
| Write off | Adjustment date | + device cost |
| Recover | Adjustment date | − device cost |
| Supplier return below cost | Return date | + (cost − refund) |

A device may be written off and recovered any number of times. Each write-off adds a loss equal to its cost and each recover subtracts the same amount, so the net stock loss of a device is its cost while it is Written Off and zero otherwise.

A voided purchase or supplier return (§7.4) counts in none of the figures of this section: not in stock value, not in purchase totals, not in stock losses.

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
| FR-RPT-002 | Every report can be printed and exported to Excel and CSV. Exports contain all matching rows; an export of more than 100,000 rows is refused with the row count (`EXPORT_TOO_LARGE`) and asks for a shorter date range. It is never cut short silently. Amounts are exported as numbers in taka under headers ending "BDT" |
| FR-RPT-003 | CSV files are UTF-8 with a byte-order mark; cells beginning with `=`, `+`, `-` or `@` are escaped. A mobile number is written as it is stored (`01712345678`), as in the demo; a spreadsheet that reads the column as a number may hide the leading 0 |
| FR-RPT-004 | Report totals are summed in poisha, never from rounded display values **Δ C-20** |
| FR-RPT-011 | The Daily Payment Summary marks a payment that was entered on a later day than its own date (a backdated return, an outage sale) as "entered later", with the day it was entered, A payment that belongs to a voided return, purchase or supplier return, and the reversal entry that cancels it, are left out of every total of the report and listed in a separate "Voided" block, so nothing is hidden and no total shows money that did not move. A day's total that changes after the cash was counted can then be explained |
| FR-RPT-012 | Wherever a report or list filters by supplier, the choices include "Unknown supplier", which selects opening-stock phones loaded without one |

| ID | Report | Rows | Columns | Filters | Headline |
|---|---|---|---|---|---|
| FR-RPT-005 | Stock Summary | In Stock and Quarantined devices | Model / variant, Supplier, Source (purchase or opening-stock batch number), IMEI, Acquired, Age (days), Status, Acquisition cost, Target price | Acquired date, product, supplier, status | Three figures for the filtered rows: Available stock value, Quarantined stock value, Total held inventory value |
| FR-RPT-006 | Stock Aging | In Stock devices | As above with Age band in place of Status | Acquired date, product, supplier | Available stock value of the filtered rows |
| FR-RPT-007 | Purchase Report | Purchases | Purchase, Date, Supplier, Units, Total, Paid, Refunds | Date, supplier, product | Σ Total |
| FR-RPT-008 | Sales Report | Financial events (§13.3) | Event date, Invoice, Customer, Product, IMEI, Event, Net revenue, Below target flag | Date, product, supplier | Σ net revenue |
| FR-RPT-009 | Gross Profit | Financial events | Event date, Invoice, Product, IMEI, Event, Net sales, Cost, Gross profit | Date, product, supplier | Σ gross profit; second card "Stock losses" for the period **Δ C-10** |
| FR-RPT-010 | Daily Payment Summary | Payments | Date, Type, Reference, Received, Paid / refunded | Date, supplier | Payments received; payments made. **Δ C-15** Above the list: totals per day |

In the payment report, "Received" is sale receipts and supplier refunds; "Paid / refunded" is purchase payments and customer refunds. The three reversal kinds (of a customer refund, a purchase payment and a supplier refund) are never counted on either side, and neither is the payment each one cancels: together they are the "Voided" block (FR-RPT-011). The same rule applies to the Dashboard, the supplier profile's Payments tab totals and the customer profile.

Dashboard (`reports.view`):

| ID | Requirement |
|---|---|
| FR-DSH-001 | Period selector: Today, Last 7 days, Last 30 days. Start date = today − (days − 1) |
| FR-DSH-002 | Cards for the period, from financial events: Sales (Σ revenue, "Net of linked refunds"), Units sold (Σ units), Gross profit (Σ revenue − cost, "Before expenses"). Current position cards: Available inventory (In Stock count), Available stock value, and Quarantined stock value (shown only when greater than zero, labelled "Held for inspection") |
| FR-DSH-003 | Quick actions: New purchase, New sale, Payment history, Find IMEI |
| FR-DSH-004 | Business activity chart: daily net sales revenue against daily purchase totals. **Δ C-19** It covers the selected period (the demo always showed 7 days); "Today" shows the last 7 days |
| FR-DSH-005 | Recent suppliers (last 4 created, with purchase count); Recent sales and Recent purchases within the period |
| FR-DSH-006 | Stock needs attention: active models that are low stock (FR-INV-012), including those with zero. **Δ C-13** inactive models are excluded |
| FR-DSH-007 | Aging stock: the three oldest In Stock devices older than the first aging boundary, with a link to Stock Aging |
| FR-DSH-008 | Owner review list, for the selected period: sales below target price; every discount; every approval with its approver; purchases entered by staff; outage sales; returns with a retained fee; returns sent straight back to stock; write-offs; every void (of a return, a purchase, a supplier return, an import); every correction of a phone and every target-price change; failed approvals. Each row links to its record |

## 15. Error catalogue

The API returns the code; the web app shows the message. Messages keep the demo's wording where one existed.

| Code | HTTP | Message |
|---|---|---|
| `AUTH_INVALID` | 401 | Login or password is incorrect. |
| `AUTH_REQUIRED` | 401 | Please sign in again. |
| `FORBIDDEN` | 403 | Owner authorization is required for this action. |
| `STEP_UP_REQUIRED` | 403 | Enter your password to continue. |
| `SECOND_FACTOR_REQUIRED` | 403 | Set up your authenticator app to continue. |
| `CODE_ALREADY_USED` | 409 | That code was already used. Wait for the next code and try again. |
| `PASSWORD_TOO_COMMON` | 422 | Choose a password that is harder to guess. |
| `PRICE_BELOW_LIMIT` | 422 | This price is below what staff may sell at. Ask the owner to approve the sale. |
| `APPROVAL_INVALID` | 409 | This approval has expired or does not match the sale. Ask the owner to approve again. |
| `APPROVAL_BLOCKED` | 429 | Too many failed approvals were sent from this account. Try again in 15 minutes. |
| `OWNER_REQUIRED_FOR_NEW_MASTER` | 403 | Only the owner may create suppliers or products during a purchase. |
| `LAST_OWNER` | 409 | At least one owner must remain active. |
| `VALIDATION_FAILED` | 422 | Some fields need attention. Check the message beside each one. |
| `MOBILE_INVALID` | 422 | Use a valid Bangladesh mobile number. |
| `MONEY_INVALID` | 422 | Enter an amount in taka with at most two decimal places. |
| `DATE_INVALID` | 422 | Use a valid date that is not in the future. |
| `DATE_BEFORE_DEVICE_EVENT` | 422 | Transaction date cannot precede the device's latest lifecycle event. |
| `DATE_BEFORE_SETTLEMENT` | 422 | Date cannot precede the invoice's latest settlement event. |
| `BACKDATE_NOT_ALLOWED` | 403 | Only the owner may record a past date. |
| `PAPER_INVOICE_EXISTS` | 409 | This paper invoice number has already been entered. |
| `SUPPLIER_MOBILE_EXISTS` | 409 | A supplier with this mobile already exists. Select their profile instead. |
| `SUPPLIER_NAME_EXISTS` | 409 | A supplier with this name already exists. Select their profile instead. |
| `CUSTOMER_MOBILE_EXISTS` | 409 | A customer with this mobile already exists. Select their profile instead. |
| `SUPPLIER_INACTIVE` | 422 | Select an active supplier. |
| `CUSTOMER_INACTIVE` | 422 | Select an active customer. |
| `CUSTOMER_INCOMPLETE` | 422 | Customer name, valid mobile number and address are required. |
| `BILL_EXISTS` | 409 | This bill number is already recorded for the supplier. |
| `BRAND_EXISTS` | 409 | This brand already exists. |
| `MODEL_EXISTS` | 409 | This model already exists for the brand. |
| `VARIANT_EXISTS` | 409 | This variant combination already exists. |
| `VARIANT_CODE_EXISTS` | 409 | This variant code is already used. |
| `LOGIN_EXISTS` | 409 | This login name is already taken. |
| `VARIANT_AMBIGUOUS` | 422 | More than one variant matches. Choose the region. |
| `CATALOG_INACTIVE` | 422 | Select an active product and variant. |
| `IMEI_INVALID` | 422 | IMEI must be 15 digits and pass the check digit. |
| `IMEI_EXISTS` | 409 | This IMEI is already recorded. |
| `IMEI_MISMATCH` | 422 | Verify the physical IMEI and return date. |
| `DEVICE_NOT_AVAILABLE` | 409 | This device is no longer in stock. |
| `SCAN_NOT_IN_STOCK` | 409 | This phone is not in stock, so it cannot be added. |
| `DEVICE_DUPLICATED` | 422 | A device can appear only once per invoice. |
| `INVALID_DEVICE_STATE` | 409 | This action is not available for the device's current status. |
| `DISCOUNT_TOO_LARGE` | 422 | Discount must be less than the subtotal. |
| `LINE_NOT_RETURNABLE` | 409 | This device has already been refunded or is not on the invoice. |
| `REFUND_EXCEEDS_LINE` | 422 | Refund exceeds the device's eligible net sale amount. |
| `REFUND_EXCEEDS_COLLECTED` | 422 | Refund exceeds the invoice's remaining net collections. |
| `REFUND_EXCEEDS_COST` | 422 | Return value cannot exceed acquisition cost. |
| `RESTOCK_NOT_ALLOWED` | 422 | Only a phone in good condition can go straight back to stock. |
| `SALE_NOT_CANCELLABLE` | 409 | Only an unreturned completed sale can be cancelled. |
| `EXCHANGE_NOT_CANCELLABLE` | 409 | A replacement sale is reversed by returning its device. |
| `RETURN_NOT_VOIDABLE` | 409 | This return can no longer be undone. A return can be voided only on the day it was entered and before anything else happens to the phone. |
| `INVOICE_NUMBER_IN_USE` | 409 | Invoice number already exists. Choose a higher number. |
| `SETTINGS_INVALID` | 422 | Some settings need attention. Check the message beside each one. |
| `IMPORT_INVALID` | 422 | The file has errors. Download the error report, correct the rows and try again. |
| `IMPORT_DUPLICATE` | 409 | This file has already been imported. |
| `IMPORT_TOO_LARGE` | 413 | The file is too large. Split it into files of at most 5,000 rows. |
| `EXPORT_TOO_LARGE` | 422 | This export has more than 100,000 rows. Choose a shorter date range. |
| `IMPORT_ENCODING` | 422 | The file is not in UTF-8. In Excel choose Save As → "CSV UTF-8" and try again. |
| `IMPORT_NOT_VOIDABLE` | 409 | This import can no longer be undone, because some of its phones have been sold or changed. |
| `SUPPLIER_UNKNOWN` | 409 | This device has no recorded supplier and cannot be returned to one. |
| `PURCHASE_NOT_VOIDABLE` | 409 | This purchase can no longer be undone. A purchase can be voided only on the day it was entered and while all its phones are untouched in stock. |
| `SUPPLIER_RETURN_NOT_VOIDABLE` | 409 | This supplier return can no longer be undone. It can be voided only on the day it was entered. |
| `DEVICE_NOT_CORRECTABLE` | 409 | Only a phone that is in the shop and has never been sold can be corrected. |
| `PASSWORD_CHANGE_REQUIRED` | 403 | Choose a new password to continue. |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | This request cannot be processed. Reload the page and try again. |
| `IF_MATCH_REQUIRED` | 428 | This request cannot be processed. Reload the page and try again. |
| `STALE_VERSION` | 412 | This record was changed by someone else. Review the latest details and try again. |
| `IDEMPOTENCY_CONFLICT` | 422 | This request was already submitted with different details. |
| `BAD_REQUEST` | 400 | The request could not be read. |
| `PAYLOAD_TOO_LARGE` | 413 | The request is too large. |
| `NOT_FOUND` | 404 | Record not found. |
| `RATE_LIMITED` | 429 | Too many attempts. Try again shortly. |
| `BUSY` | 409 | Someone else is changing this record. Try again. |
| `SERVICE_UNAVAILABLE` | 503 | The system is busy or restarting. Try again in a moment. |
| `INTERNAL_ERROR` | 500 | Something went wrong on our side. Try again; if it happens again, give support the reference shown. |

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
| Custom attribute names; variant free-text attributes | Dropped |
| Bank transfer and Mobile wallet on a sale; payment details on refunds; the accepted-payment-methods setting; payment-method filters and columns (**Δ C-23**, which makes C-03, C-04 and C-16 no longer applicable) | Dropped from v1; listed as possible later in the BRD |
| Account switching without password | Dropped |
| Reset workspace | Dropped |
| Whole-workspace optimistic check and cross-tab sync | Replaced by FR-GEN-010, FR-GEN-011 and database locking |
| Legacy customer migration (`migrateCustomers`) | Dropped; demo data is not migrated |
