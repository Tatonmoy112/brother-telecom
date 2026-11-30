# 10. Test strategy

This document defines how the production system is tested, which of the demo's tests are carried over, and the catalogue of test cases (`TC-`). Requirements are in [03-srs.md](03-srs.md); test cases here refer to requirement groups (for example `FR-SAL`). The exact `FR-` numbers per test case are mapped in [15-traceability-matrix.md](15-traceability-matrix.md).

## 1. Scope and objectives

In scope: the web app (`apps/web`), the API (`apps/api`), shared packages (`packages/domain`, `packages/contracts`), database constraints and views, exports, the invoice PDF, backup and restore.

Out of scope for v1: the deferred features (credit sales, collections, supplier dues, purchase discount and extra costs, advances, opening balances, supplier return as credit). The only tests on them are that they are not reachable.

Objectives, in priority order:

1. **Money and stock are never wrong.** Totals, discount split, cost, profit and refunds are exact to the poisha; a device can never be sold twice; an IMEI can never exist twice.
2. **Production behaves like the confirmed demo**, except for the deliberate deviations C-01 to C-17 in [14-decisions-and-open-questions.md](14-decisions-and-open-questions.md).
3. **Staff never receive restricted data.** Cost, supplier and profit are absent from API responses and exports for staff, not merely hidden on screen.
4. **A save happens once or not at all.** Retries, double clicks and concurrent users cannot create duplicates or partial records.
5. **The confirmed screens still look and fit as approved** at the tested widths.
6. **Data can be restored** from backup within the agreed time.

## 2. Test levels and tooling

```mermaid
flowchart TB
    UAT["UAT: client scenarios on staging (manual)"]
    E2E["E2E and visual regression: Playwright against web + API + PostgreSQL"]
    DIFF["Differential: demo transact() vs API, same command script"]
    CONC["Concurrency: parallel requests against API + PostgreSQL"]
    INT["API integration: Vitest + Supertest + Testcontainers PostgreSQL"]
    UNIT["Unit: Vitest in packages/domain and packages/contracts"]
    UAT --> E2E --> DIFF --> CONC --> INT --> UNIT
```

The widest layer is at the bottom: most cases are unit and API integration tests; e2e covers workflows and layout only.

| Level | Tool | Runs against | What belongs here | When it runs |
|---|---|---|---|---|
| Unit | Vitest | `packages/domain`, `packages/contracts`, pure web helpers | IMEI Luhn, mobile normalisation, proportional split, discount and refund maths, status transitions, date rules, invoice document builder, Zod schemas | Every push |
| API integration | Vitest + Supertest, Testcontainers PostgreSQL | `apps/api` with a real database, migrations applied | Every endpoint: validation, permissions, field filtering, transaction side effects, audit rows, constraints, reports and views | Every push |
| Concurrency | Vitest, parallel HTTP clients | Same as integration | Row locks, unique constraints, invoice counter, idempotency, If-Match | Every push (tagged `@concurrency`, repeated 20 times nightly) |
| Differential | Vitest | Demo `transact()` (from the frozen demo) and the API | Same command script through both; compare normalised state | Nightly and before each milestone |
| E2E | Playwright (Chromium; WebKit and Firefox smoke) | Web + API + PostgreSQL in Docker Compose | The confirmed workflows through the real UI | Every pull request |
| Visual regression | Playwright screenshots | Same | Layout at the approved widths | Every pull request that touches `apps/web` |
| Database | SQL assertions in integration tests; nightly reconciliation job | PostgreSQL | CHECK, unique and foreign-key constraints; reconciliation queries ported from `src/domain/validation.ts` | Every push; nightly on staging and production |
| Non-functional | k6 (load), restore drill, dependency and secret scanning | Staging | Targets in [04-nfr.md](04-nfr.md) | Before each milestone; restore drill quarterly |
| UAT | Manual, by the client | Staging with generated data; the opening-stock scenario (U-18) in the temporary rehearsal instance | Scenarios in section 6 | Before go-live |

Rules for all automated tests:

- No mocks for the database. Integration tests use real PostgreSQL so locks and constraints are exercised.
- Each integration test file gets its own schema (or a truncate between tests); tests never depend on order.
- "Today" comes from the injectable clock; tests fix it (the demo fixtures use `2026-11-27` as the anchor).
- Money assertions compare integer poisha, never formatted strings or floats.

### Differential test

The demo is the behavioural oracle. A script of commands (purchase, sale, return, exchange, cancellation, supplier return, adjustments, master-data edits) is replayed through:

1. the demo's `transact()` in `src/domain/engine.ts`, and
2. the production API.

Both end states are normalised to the same shape (IDs replaced by stable keys such as IMEI and invoice number; timestamps dropped) and compared: device statuses and costs, sale totals and line discounts, payment amounts and kinds, return amounts, financial events, report totals.

Differences are allowed only for the entries in the allow-list, one per deliberate deviation:

| Allow-list entry | Expected difference |
|---|---|
| C-01, C-02 | API rejects a contact without mobile or address, and a variant without RAM, where the demo's contact commands accept them |
| C-23 | The demo offers Cash, Bank transfer and Mobile wallet on a sale and asks for a refund method; the API takes no payment method and records Cash. The differential script uses Cash throughout |
| C-04 | API rejects disabling Cash |
| C-05 | API rejects a supplier whose normalised mobile already exists |
| C-06 | Device display codes start with `DEV-` |
| C-07 | Audit rows carry timestamps and before/after values; no reset command |
| C-09 | Cancel on an exchange sale is rejected by both; message differs |
| C-24 | The demo records an exchange as a full refund plus a fully paid sale; the API records one exchange with Cash only for the difference. The script compares stock, sale status and net revenue, not payments, for exchanges |
| C-25 | The demo always quarantines a returned phone; the script uses "hold for inspection" so the states match |
| C-10 | API reports stock losses for write-offs and below-cost supplier refunds |
| C-11 | API rejects a repeated bill number for the same supplier |
| C-12 | No custom attribute lists |
| C-13 | Low-stock list omits inactive models |
| C-14 | Staff backdating is rejected |
| C-15 | Payment report has daily totals |
| C-17 | Region asked when more than one variant matches |
| Idempotency | A replayed key returns the stored response; the demo raises "already submitted" |

Any difference not on the list fails the build.

## 3. Test data

The demo's fixtures are converted from "build a `DemoState` blob" to builders that write through the API or directly to the database.

| Demo fixture | Content | Production form |
|---|---|---|
| `tests/fixtures/seed.ts` (`createLegacySeed`, `createSeed`) | Deterministic shop: suppliers, iPhone catalog, purchases and sales anchored to a date. Includes the "ten iPhones from five suppliers, two each" stock picture | `seedShop(anchorDate)` builder used by integration and e2e tests; the credit-era parts of the legacy seed are dropped |
| `tests/fixtures/seed-expansion.ts` (`enrichSeed`) | Larger history: 12 suppliers, 18 models, 40 variants, 250 devices, 60 purchases, 100 sales | `seedLargeShop()` for report, pagination and load tests |
| `tests/fixtures/payment-tracking.ts` | Adds bank or wallet details to commands | Dropped: every payment is Cash (C-23) |
| `tests/fixtures/transactions.ts` (`enter`, `purchaseDraft`, `savePurchase`, `saleDraft`, `confirmSale`, `fits`) | Playwright helpers for login, draft entry and overflow check | Kept; `enter` becomes a real login, `state()` (reads `localStorage`) becomes API reads |
| `tests/fixtures/select.ts` | Helpers for the custom select and account menu | Kept unchanged |
| `tests/fixtures/browser.ts` | Seeds `localStorage` before page load | Replaced by an API seeding fixture that resets the test database and logs in |

Additional production builders: users with each permission set, sessions, and `makeImei()` (ported from the demo engine) for valid unique IMEIs.

No production data is used in tests. Shared staging never holds real client data (document 11 §1): UAT runs there on generated data, and the one scenario that needs the client's real opening stock file (U-18) runs in the temporary rehearsal instance, which is destroyed afterwards.

## 4. Demo-suite reuse map

Status meanings: **Kept** (moves with small edits), **Adapted** (same assertions, new driver or seeding), **Rewritten** (same intent, new mechanism), **Dropped** (no longer applies).

### Vitest (`tests/*.test.ts`)

| Demo file | Covers | Production level | Status | Notes |
|---|---|---|---|---|
| `domain.test.ts` – IMEI and integer money | Luhn, length, leading zeros; allocation remainders | Unit (`packages/domain`) | Kept | |
| `domain.test.ts` – purchase | Full Cash payment; deferred and standalone payments rejected; duplicate IMEI across slots, submission and history; quantity mismatch | API integration | Adapted | "Standalone supplier payment rejected" becomes "no such endpoint" |
| `domain.test.ts` – sales, returns, corrections | Exact device sold and profit; underpayment, duplicate lines, stale stock; duplicate request key; return quarantine and release; refund on event date; cancellation; owner-only adjustments; staff blocked from supplier, settings and corrections | API integration | Adapted | Duplicate key now returns the stored response |
| `domain.test.ts` – reconciled seed, reset | Seed determinism; supplier ledger reconciliation; reset | Integration (seed builder) | Adapted / Dropped | Ledger reconciliation becomes a view test; reset is dropped (C-07) |
| `immediate-payment.test.ts` | Per-device target price; invalid target price values; discount split 101 → 51/50; invalid discounts; complete customer required; credit, advances and supplier credit returns blocked; zero-net line return | Unit + API integration | Adapted | "Purchases remain payable in Cash" is covered by C-04. "Reads historical credit records" and "devices without target prices" are dropped: production has no legacy data |
| `customers.test.ts` – identity and checkout | Safe-integer totals; mobile normalisation and duplicates; failed checkout leaves nothing behind; invoice snapshot frozen; staff may maintain contacts but not deactivate | Unit + API integration | Adapted | |
| `customers.test.ts` – immediate settlement | Whole invoice paid, no balance; credit and collection blocked | API integration | Adapted | |
| `customers.test.ts` – customer migration | Migration of pre-customer sales in `localStorage` | — | Dropped | Demo-storage concern only |
| `purchase-entry.test.ts` | Purchase with inline supplier and product saved together; rollback on IMEI, payment or variant failure; reuse of existing records; one copy of a repeated new product; inactive and mismatched records; staff may not create inline; newer snapshot | API integration | Adapted | "Newer snapshot" becomes a concurrency case |
| `invoice-document.test.ts` | Invoice built from snapshots; no acquisition data exposed | Unit + API integration | Kept | |
| `payment-details.test.ts` | Method-only payment; optional tracking validated when supplied; masking | — | Dropped | Every payment is Cash (C-23) |
| `ui-preferences.test.ts` | Per-account tab visibility | Unit (web) | Adapted | Only if preferences stay in browser storage; otherwise integration |
| `workspace.test.ts` | Seed expansion; `localStorage` load, migration, corruption, cross-tab, reset | — | Rewritten / Dropped | Replaced by session and persistence tests (TC-AUTH) and seed-builder tests. Corrupt-storage and cross-tab cases are dropped |

### Playwright (`tests/browser/*.spec.ts`)

| Demo file | Covers | Status | Notes |
|---|---|---|---|
| `checkout.spec.ts` | Discounted total received by each method; three boxes at each width; cascade clears dependants, price starts blank | Adapted | API seeding |
| `purchase-entry.spec.ts` | Purchase saves supplier, catalog, target prices and Cash payment; invalid IMEI rolls back and keeps the draft; later purchase reuses records | Adapted | |
| `purchase-product-typing.spec.ts` | Typing in one phone row leaves the others intact | Kept | |
| `transaction-controls.spec.ts` | Preview is read-only; Back keeps values; Confirm posts once; stale preview cannot post | Adapted | "Stale" is now a stock change by another user |
| `customers.spec.ts` | Inline customer saves with the sale; snapshot on invoice; invalid mobile saves nothing | Adapted | "Denied storage" part dropped |
| `payment-tracking.spec.ts` | Cancellation refunds the full receipt; supplier return refunds immediately | Adapted | |
| `collection-access.spec.ts` | No deferred-payment controls on any route; removed report routes redirect | Kept | Guards the v1 scope |
| `demo.spec.ts` | Purchase and sale update inventory and reports; staff can sell but cannot reach costs or settings | Adapted | Reset part dropped |
| `invoice-pdf.spec.ts` | PDF has selectable text, full settlement, A4 layout; totals reachable at nine widths and in print; failure recovers, one download per click; logo proportions | Kept | |
| `shell.spec.ts` | Shell at each width; account menu keyboard use and sign-out; drafts preserved; IMEI search on either slot; footer | Adapted | "Switch account" becomes sign-out and sign-in |
| `ui-controls.spec.ts` | Manage tabs; hidden routes stay permission-safe; select menus keyboard and containment | Adapted | Cross-tab and failed-write cases dropped |
| `presentation-polish.spec.ts` | Empty and filtered Products states; Inventory default tab once per account | Adapted | |
| `laptop-layout.spec.ts`, `purchase-layout.spec.ts`, `responsive.spec.ts`, `reference.spec.ts` (+ snapshots) | Compact laptop layout, two-box purchase, all modules at each width, breadcrumbs, focus containment, screenshot baselines | Kept | Baselines re-recorded once on the production build and reviewed against the demo |
| `wording.spec.ts` | Neutral business wording on client-facing pages | Kept | |
| `workspace.spec.ts` | Empty start, cross-tab retention, denied storage | Rewritten | Becomes "fresh install has empty modules that fit all widths" plus session tests |

## 5. Test case catalogue

Levels: U = unit, I = API integration, C = concurrency, D = differential, E = e2e, V = visual, M = manual.

### AUTH: login, sessions, users, permissions

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-AUTH-01 | Valid login creates a session cookie (HttpOnly, Secure, SameSite); wrong password is rejected with a generic message | I | FR-AUTH |
| TC-AUTH-02 | Throttling: five failures from one address refuse that account from that address only; the 21st attempt in 15 minutes from one address gets 429; counters survive an API restart | I | FR-AUTH, NFR-SEC |
| TC-AUTH-13 | Unknown login, wrong password, inactive account and locked account (with the right password) return byte-identical responses with timing inside the same band; the audit history records the four different reasons | I | FR-AUTH, NFR-SEC |
| TC-AUTH-14 | Changing the session pepper invalidates every session; the cookie is always named `__Host-bt_session` with its attributes whatever the environment variables say | I | NFR-SEC |
| TC-AUTH-15 | The Owner cannot be shut out: after 30 failures across addresses the Owner account is delayed, never refused, and the right password with a valid code signs in; a staff account is paused and an Owner can release it | I | FR-AUTH |
| TC-AUTH-16 | Idle and absolute timeouts by role: Owner 30 minutes and 12 hours; staff 2 hours and 7 days (clock injected) | I | FR-AUTH |
| TC-AUTH-17 | Step-up: every ⚿ route returns `STEP_UP_REQUIRED` without a recent password entry, succeeds within 10 minutes of one, and the retried request reuses its idempotency key | I | FR-GEN, FR-AUTH |
| TC-AUTH-18 | A download without `Sec-Fetch-Site: same-origin` is refused; the session cookie is not sent on a cross-site navigation | I, E | NFR-SEC |
| TC-AUTH-19 | For every list endpoint and every hidden field: a staff request to sort or filter by it gets the same error as an unknown field, and `summary` holds no hidden figure (generated from the view definitions) | I | FR-GEN, NFR-SEC |
| TC-AUTH-20 | One hundred simultaneous sign-ins: at most 4 hash at once, memory stays bounded, the rest wait or get 429; a 10,000-character password is rejected without hashing | I | NFR-SEC |
| TC-AUTH-21 | Second factor: an Owner cannot finish sign-in without a valid code; the same code twice fails; a backup code works once; enrolment is forced; reset by another Owner ends sessions; staff accounts are not asked | I, E | FR-AUTH |
| TC-AUTH-22 | Security notice: creating an Owner, resetting a password or authenticator, the recovery tool and a new sign-in address each appear at the next Owner sign-in and stay until acknowledged | I | FR-AUTH |
| TC-AUTH-23 | Recovery tool: refuses a non-Owner or inactive account; sets a 72-hour temporary password; clears the authenticator and sessions; audits the operator | I | FR-AUTH |
| TC-AUTH-24 | Passwords: the login name, shop name and listed common passwords are rejected; a temporary password stops working after 72 hours | U, I | FR-AUTH |
| TC-AUTH-25 | A seller sends wrong approvals naming the Owner: after three the seller is refused (`APPROVAL_BLOCKED`); the Owner can still sign in from the same address, re-enter the password and approve for another seller; the notice lists the failed approvals | I | FR-AUTH, FR-SAL |
| TC-AUTH-26 | Ten users sign in from one address within a minute with six mistyped passwords among them: nobody is refused; the twenty-first failed attempt is | I | FR-AUTH |
| TC-AUTH-27 | After the session secret is rotated, an Owner signs in with a backup code issued before the rotation | I | FR-AUTH |
| TC-AUTH-28 | Server clock two minutes fast (clock injected): authenticator codes fail, a backup code signs in, the clock check raises the alert and the notice | I | FR-AUTH, NFR-OPS |
| TC-AUTH-29 | After a re-entry for a refund, a user create, edit, password reset and authenticator reset each still require the password in the request; five wrong passwords end the session and add no failed sign-in | I | FR-AUTH |
| TC-AUTH-30 | An Owner replaces their own authenticator: refused with the password alone, accepted with a current code or a backup code; the old authenticator works until the new one is confirmed; old backup codes then fail | I | FR-AUTH |
| TC-AUTH-31 | Session expires during a 20-phone purchase: the sign-in dialog opens over the form, the draft is intact, the save succeeds once; signing in as another user discards the draft. An approval is refused once its approver has been deactivated | E, I | FR-AUTH, FR-SAL |
| TC-AUTH-03 | Deactivating a user ends their sessions at once; the next request returns 401 | I | FR-AUTH |
| TC-AUTH-04 | Session expires after the idle timeout; sign-out invalidates it | I | FR-AUTH |
| TC-AUTH-05 | The last active Owner cannot be deactivated or demoted | I | FR-AUTH |
| TC-AUTH-06 | Every endpoint rejects an unauthenticated request (generated from the OpenAPI file) | I | FR-AUTH, NFR-SEC |
| TC-AUTH-07 | Permission matrix: each endpoint returns 403 for each role and permission set that lacks access | I | FR-AUTH |
| TC-AUTH-08 | Staff never receive cost, supplier, profit or internal notes in any device, inventory, purchase, sale or customer response | I | FR-AUTH, FR-INV, FR-SAL |
| TC-AUTH-09 | Staff list and read only their own sales; another seller's invoice returns 404 | I | FR-AUTH, FR-SAL |
| TC-AUTH-10 | Staff see Inventory, Customers and Sales only (plus Products with purchase permission); a restricted URL shows "Owner access required" | E | FR-AUTH |
| TC-AUTH-11 | Owner creates a user, grants purchase permission, resets a password; the user must change it at first login | I, E | FR-AUTH |
| TC-AUTH-12 | A mutating request from a foreign Origin is rejected | I | NFR-SEC |

### SET: business settings

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-SET-01 | Business details and logo save; an oversized or wrong-type logo is rejected | I, E | FR-SET |
| TC-SET-02 | Invoice prefix format is enforced; the next number must be positive; a clashing number is rejected at sale time | I | FR-SET, FR-SAL |
| TC-SET-03 | Settings has no payment-method option; a settings request that names payment methods is rejected (C-23) | I | FR-SET |
| TC-SET-04 | Aging boundaries must be three increasing whole numbers; low-stock threshold must be zero or more | I | FR-SET |
| TC-SET-05 | Changing warranty text, terms or logo does not alter existing invoices | I | FR-SET, FR-SAL |
| TC-SET-06 | A stale If-Match on a settings update is rejected with 412 | C | FR-SET |
| TC-SET-07 | Only the Owner can read or change settings | I | FR-SET, FR-AUTH |
| TC-SET-08 | Image upload: a file over 2 MB, over 4,096 pixels on a side, animated, SVG or with a false type is rejected; an accepted image is re-encoded and served with its fixed type | I | FR-SET, NFR-SEC |

### SUP and CUS: contacts

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-SUP-01 | Supplier needs name, valid mobile and address (C-01) | I | FR-SUP |
| TC-SUP-02 | A second supplier with the same normalised mobile is rejected (C-05) | I | FR-SUP |
| TC-SUP-03 | An inactive supplier cannot be used on a purchase; history stays visible | I | FR-SUP, FR-PUR |
| TC-SUP-04 | Supplier profile shows purchases, payments and devices, and its totals equal the purchase settlement view | I | FR-SUP |
| TC-SUP-05 | Staff cannot list, read or export suppliers | I | FR-SUP, FR-AUTH |
| TC-CUS-01 | Mobile normalisation: `+880 17…`, `880…` and `01…` are the same number; invalid numbers are rejected | U | FR-CUS |
| TC-CUS-02 | Duplicate normalised mobile is rejected; duplicate names are allowed | I | FR-CUS |
| TC-CUS-03 | Customer needs name, valid mobile and address; email is validated when given (C-01) | I | FR-CUS |
| TC-CUS-04 | Staff can create and edit customers but cannot change active status | I | FR-CUS, FR-AUTH |
| TC-CUS-05 | Editing a customer leaves earlier invoices unchanged; new sales use the edited details | I, E | FR-CUS, FR-SAL |
| TC-CUS-07 | Redaction clears address, email and notes, deactivates the customer and blocks sales; invoices are unchanged; the audit entry holds no personal values; restoring an address makes the customer usable again; staff cannot redact | I | FR-CUS, NFR-SEC |
| TC-CUS-08 | Staff cannot export the customer list; the list is paged and rate limited, so it cannot be pulled in one request | I | FR-CUS, NFR-SEC |
| TC-CUS-06 | Staff see only their own sales on a customer profile and no ledger or payments | I | FR-CUS, FR-AUTH |

### CAT: product catalog

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-CAT-01 | Brand name is unique ignoring case; model name is unique within its brand | I | FR-CAT |
| TC-CAT-02 | Variant needs ROM, RAM and colour; region is optional (C-02) | I | FR-CAT |
| TC-CAT-03 | A duplicate variant (same model, ROM, RAM, colour, region) is rejected | I | FR-CAT |
| TC-CAT-04 | Inactive brand, model or variant cannot be purchased; existing stock can still be sold | I | FR-CAT, FR-PUR |
| TC-CAT-05 | Nothing in the catalog can be deleted | I | FR-CAT |
| TC-CAT-06 | Only the Owner can create or edit catalog records; staff with purchase permission can read | I | FR-CAT, FR-AUTH |
| TC-CAT-07 | Empty and filtered Products states show the right actions | E | FR-CAT |

### PUR: purchases and supplier returns

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-PUR-01 | A purchase creates devices In Stock with cost and target price, a Cash payment for the full total, device events and an audit row, in one transaction | I | FR-PUR, FR-INV, FR-PAY |
| TC-PUR-02 | A purchase with a new supplier and new brand, model and variant saves everything together | I, E | FR-PUR |
| TC-PUR-03 | A failure on any line (bad IMEI, inactive variant) saves nothing, including inline records; the draft stays editable | I, E | FR-PUR |
| TC-PUR-04 | The same new product typed on several rows is created once; existing records are matched ignoring case and spacing | I | FR-PUR |
| TC-PUR-05 | IMEI must be 15 digits with a valid check digit | U, I | FR-PUR |
| TC-PUR-06 | Duplicate IMEI is rejected: within the submission, against IMEI 1 or IMEI 2 of any device, in any status | I | FR-PUR, FR-INV |
| TC-PUR-07 | Purchase rate and target price must be whole poisha above zero (0, −1, 1.5 and NaN rejected) | U, I | FR-PUR |
| TC-PUR-08 | Two identical variants on one purchase can carry different target prices | I | FR-PUR |
| TC-PUR-09 | A future purchase date is rejected; staff cannot backdate (C-14) | I | FR-PUR |
| TC-PUR-10 | The same bill number for the same supplier is rejected (C-11) | I | FR-PUR |
| TC-PUR-11 | Staff with purchase permission must use existing supplier and variant; inline creation is refused | I | FR-PUR, FR-AUTH |
| TC-PUR-12 | A payment-method field, discount, extra cost or partial payment is refused (deferred features) | I | FR-PUR |
| TC-PUR-13 | Supplier return: device In Stock or Quarantined, amount above zero and not above cost, reason required; device becomes Returned to Supplier; refund payment recorded | I | FR-PUR, FR-PAY |
| TC-PUR-18 | New purchase by scanner: 20 codes typed at scanner speed, each ending in Enter, open 20 phone boxes each holding its IMEI; the form is never submitted by a scan; focus returns to the scan field each time | E | FR-PUR, NFR-USE |
| TC-PUR-19 | A scanned IMEI that is malformed, already in a box, or already recorded opens no box and shows the reason; the same purchase still saves the valid boxes | E, I | FR-PUR |
| TC-PUR-20 | "Same as phone above" copies the seven values and nothing else; a scan into a box's own IMEI field fills it and opens no box | E | FR-PUR |
| TC-PUR-21 | The IMEI-check endpoint returns only valid and available, is refused without purchase permission, and is rate limited | I | FR-PUR, NFR-SEC |
| TC-PUR-22 | Staff with purchase entry list and open only purchases they entered; another user's purchase is 404; they have no purchase export | I | FR-PUR, NFR-SEC |
| TC-PUR-23 | Void of a three-phone purchase on the same day: phones Voided, IMEIs free, payment and reversal on the same date, purchase total and stock value as before the purchase; the same bill number and IMEIs are then entered again and saved | I, E | FR-PUR |
| TC-PUR-24 | Purchase void refused (`PURCHASE_NOT_VOIDABLE`): the next day (clock injected); after one phone was sold, quarantined or corrected; when already voided; by staff; without step-up | I | FR-PUR, FR-AUTH |
| TC-PUR-25 | Void of a supplier return below cost: phone back to its former status (In Stock and Quarantined both tested), refund reversed, stock loss withdrawn; the phone can be returned again | I | FR-PUR, FR-RPT |
| TC-PUR-26 | Void of a purchase and a sale of one of its phones at the same moment: exactly one succeeds; no deadlock | C | FR-PUR, FR-SAL |
| TC-PUR-27 | Reconciliation R-17 fails when a voided purchase has a phone that is not Voided, an IMEI that is not released, or a payment without its reversal | I | FR-PUR |
| TC-PUR-14 | A device Returned to Supplier accepts no further action | I | FR-PUR, FR-INV |
| TC-PUR-15 | A supplier refund below cost is reported as a stock loss (C-10) | I | FR-PUR, FR-RPT |
| TC-PUR-16 | Two parallel purchases containing the same IMEI: exactly one succeeds | C | FR-PUR |
| TC-PUR-17 | Purchase form has two boxes and fits at each approved width | E, V | FR-PUR, NFR-USE |

### INV: inventory, adjustments, verification

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-INV-01 | Allowed transitions only: Quarantine, Release, Write off, Recover; any other is rejected | U, I | FR-INV |
| TC-INV-02 | Adjustment needs Owner and a reason; it writes an adjustment, a device event and an audit row | I | FR-INV, FR-AUD |
| TC-INV-03 | An adjustment cannot be dated before the device's latest event or in the future | I | FR-INV |
| TC-INV-04 | A write-off is reported as a stock loss; Recover reverses it (C-10) | I | FR-INV, FR-RPT |
| TC-INV-05 | Device page shows the full timeline in order with source documents | I, E | FR-INV |
| TC-INV-06 | Inventory filters (status, supplier, brand, region, ROM, colour, received dates) and search return the right devices; paging is stable | I | FR-INV |
| TC-INV-12 | On 100,000 devices: 3-digit, 8-digit and 15-digit searches, for IMEIs in slot 1 and slot 2, each complete within the search target. The test asserts the time, not which index the planner chose | I | FR-INV, NFR-PERF |
| TC-INV-13 | Scanning a full IMEI in the top-bar search opens that phone; staff scanning a phone in a hidden status get "not found" | E | FR-INV |
| TC-INV-14 | Correction of IMEI, IMEI 2 and variant on an unsold phone: the old IMEI no longer finds the phone and can be recorded on another; the timeline and audit show old and new values; a purchase's report totals are unchanged | I, E | FR-INV |
| TC-INV-15 | Correction refused (`DEVICE_NOT_CORRECTABLE`) for a phone that is Sold, or was sold and returned, or is Written Off; a corrected IMEI that already exists is `IMEI_EXISTS`; staff are refused | I | FR-INV, FR-AUTH |
| TC-INV-16 | Target price of one phone and of a whole variant: only In Stock and Quarantined phones change; a phone sold earlier keeps its sale's target price and below-target flag; the staff price limit uses the new price | I | FR-INV, FR-SAL |
| TC-INV-17 | Variant-wide price change and a sale of one of those phones at the same moment: both complete, the sale is consistent with the price it read, no deadlock | C | FR-INV, FR-SAL |
| TC-INV-18 | Stock count during trading: a phone scanned and then sold, and a phone bought after the count started, are both "Changed during the count", not missing or unexpected; 20,001 scans are refused | I | FR-INV |
| TC-INV-19 | A Voided phone is absent from every stock list, count, report and search for every role except the Owner's purchase history; a variant edit that renames phones needs step-up and reports the count | I | FR-INV, FR-CAT |
| TC-INV-07 | Global IMEI search matches three or more digits in either slot, any status, at most seven results | I, E | FR-INV |
| TC-INV-08 | Stock verification reports matched, missing and unexpected IMEIs and never changes stock; the session is saved | I, E | FR-INV |
| TC-INV-09 | Low-stock list uses the threshold and omits inactive models (C-13); aging uses the configured boundaries | I | FR-INV, FR-DSH |
| TC-INV-10 | Staff inventory responses and CSV contain no cost or supplier; staff cannot filter by Returned to Supplier or Written Off | I | FR-INV, FR-AUTH |
| TC-INV-11 | Two parallel adjustments on one device: one succeeds, the other is rejected as stale | C | FR-INV |

### SAL: sales, invoice, cancellation

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-SAL-01 | Confirming a sale marks devices Sold, records the receipt for the full total, takes the next invoice number, stores snapshots and writes events and audit, in one transaction | I | FR-SAL, FR-PAY |
| TC-SAL-23 | `parseMoney`: `0.01`, `0.10`, `1.05`, `1.99`, `100000.50` convert exactly; `1.005`, `1,000`, `-5`, `1e3` and empty input are rejected; no intermediate value is a floating-point number | U | FR-GEN |
| TC-SAL-24 | Outage sale: Owner only; a paper date within 7 days and not before the device's latest event is used as the sale date; paper number unique; sale and payment carry the paper date while the invoice number follows entry order; marked in history, report and audit | I | FR-SAL |
| TC-SAL-25 | New sale by scanner: scanning an In Stock phone (IMEI 1 or IMEI 2) adds its row with details filled; scanning a sold, unknown or already-added phone adds nothing and says why | E, I | FR-SAL |
| TC-SAL-26 | Staff price limit: a staff sale with any line below target × (1 − limit) is refused naming the lines; the same sale by an Owner succeeds; the discount share is included in the comparison | I | FR-SAL |
| TC-SAL-27 | Approval: works once, only for the identical sale, only for 5 minutes, only from an Owner with password and code; a failed approval counts as a failed sign-in for that Owner and creates no session | I, E | FR-SAL, FR-AUTH |
| TC-SAL-28 | The invoice preview shows the watermark and offers no print or PDF; the Owner review list contains below-target sales, discounts, approvals, staff purchases, outage sales, retained fees, restocked returns and write-offs | E, I | FR-SAL, FR-DSH |
| TC-SAL-02 | Discount split is exact: 101 poisha over two equal lines gives 51 and 50; line discounts sum to the invoice discount; device costs are unchanged | U, I | FR-SAL |
| TC-SAL-03 | Discount must be a whole amount, zero or more and less than the subtotal (20001 on 20000, −1 and 0.1 rejected) | U, I | FR-SAL |
| TC-SAL-04 | Sale needs an active customer with name, mobile and address; a new customer is created with the sale | I, E | FR-SAL, FR-CUS |
| TC-SAL-05 | A failed sale leaves no customer, no invoice number used, no stock change and no payment | I | FR-SAL |
| TC-SAL-06 | A device that is not In Stock, or listed twice, is rejected | I | FR-SAL |
| TC-SAL-07 | Payment must equal the total; a credit sale or due date is refused (deferred feature) | I | FR-SAL |
| TC-SAL-08 | Preview returns the invoice and writes nothing; it does not use an invoice number | I, E | FR-SAL |
| TC-SAL-09 | Confirm after another user sold the device is refused and the draft is kept | I, E | FR-SAL |
| TC-SAL-10 | N parallel confirms of the same IMEI give exactly one success; the rest get 409 | C | FR-SAL, NFR-PERF |
| TC-SAL-11 | N parallel sales of different devices get unique, gapless, consecutive invoice numbers | C | FR-SAL |
| TC-SAL-12 | A replayed idempotency key returns the first response and creates one sale; the same key with a different body is rejected | C | FR-SAL |
| TC-SAL-13 | Double click on Confirm creates one sale | E | FR-SAL |
| TC-SAL-14 | Sale date is always today in Asia/Dhaka, including just before and after midnight | U, I | FR-SAL |
| TC-SAL-15 | The stock picker offers only In Stock devices; changing a parent field clears the ones below; price starts blank | E | FR-SAL |
| TC-SAL-16 | Invoice document shows business and customer snapshots, lines, totals and payment; never cost, supplier, profit or notes | U, I | FR-SAL |
| TC-SAL-17 | Invoice PDF has selectable text, A4 layout and matches the on-screen invoice; one download per click; the logo keeps its proportions | E | FR-SAL |
| TC-SAL-18 | Cancellation: Owner only, reason required, only a Completed non-exchange sale with all devices Sold; devices return to In Stock; the full receipt is refunded | I, E | FR-SAL, FR-PAY |
| TC-SAL-19 | Cancelling an exchange sale or a sale with a return is refused with the right message (C-09) | I | FR-SAL |
| TC-SAL-20 | The cancelled invoice stays viewable and is marked Cancelled | I, E | FR-SAL |
| TC-SAL-21 | Sale form has three boxes and fits at each approved width; the summary stays usable on short screens | E, V | FR-SAL, NFR-USE |
| TC-SAL-22 | A sale below target price is allowed and flagged in the Sales report for the Owner | I | FR-SAL, FR-RPT |

### RET: customer returns and exchanges

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-RET-01 | Return: Owner only; the typed IMEI must match; reason required; device becomes Quarantined; sale becomes Partially Returned or Returned | I, E | FR-RET |
| TC-RET-02 | Refund limits: amount not above the line's net amount; not above what was collected; above zero unless the line's net is zero | U, I | FR-RET, FR-PAY |
| TC-RET-03 | A zero-net line is returned with no refund payment | I | FR-RET |
| TC-RET-04 | The same line cannot be returned twice; a cancelled sale cannot be returned | I | FR-RET |
| TC-RET-05 | The return date cannot precede the sale or the device's latest event; the refund is reported on the return date, not the sale date | I | FR-RET, FR-RPT |
| TC-RET-11 | Worked example of SRS §13.3 (sold 100,000, cost 80,000, refunded 90,000): sale detail, customer net sales, Sales Report, Gross Profit report and Dashboard all show revenue 10,000, cost 0, profit 10,000 | I | FR-RET, FR-RPT, FR-DSH |
| TC-RET-12 | Write off, recover, write off again: stock loss equals cost once; recover again: stock loss is zero | I | FR-INV, FR-RPT |
| TC-RET-13 | A return is accepted when the device's IMEI 2 is entered, refused for any other IMEI, and records which slot was used | I | FR-RET |
| TC-RET-06 | A partial refund reverses the line's revenue and cost in full and reports the kept amount separately | I | FR-RET, FR-RPT |
| TC-RET-07 | A returned device can be released after inspection and sold again; both sales appear in its history | I | FR-RET, FR-INV |
| TC-RET-08 | Exchange, replacement dearer: one transaction; credit = return value; one Cash receipt for the difference; no refund payment; both invariants of R-11 hold | I, E | FR-RET |
| TC-RET-14 | Exchange, replacement cheaper: credit = replacement total; one Cash refund for the difference; no receipt. Equal price: no payment at all | I | FR-RET |
| TC-RET-15 | Exchange is atomic: a replacement phone sold by someone else in the meantime fails the whole exchange; the original sale, its line and the returned phone are unchanged | C | FR-RET |
| TC-RET-16 | After an exchange the Daily Payment Summary shows only the difference; the Sales Report shows the return and the replacement sale; the replacement invoice shows exchange credit and Cash paid separately | I | FR-RET, FR-RPT |
| TC-RET-17 | Return destination: a Good phone may go back to In Stock and can be sold at once; Faulty or Damaged with "back to stock" is refused; the default holds the phone for inspection | I | FR-RET, FR-INV |
| TC-RET-18 | A device bought in an exchange can be returned for Cash up to the amount collected on the replacement sale, counting the exchange credit | I | FR-RET |
| TC-RET-09 | Two parallel returns of the same line: one succeeds | C | FR-RET |
| TC-RET-10 | Staff cannot return, exchange or cancel | I, E | FR-RET, FR-AUTH |
| TC-RET-19 | Void of a refund return on the same day: the phone is Sold again, the line is open, the sale status is recomputed, the refund and its reversal are both listed and marked voided, revenue and Cash for the day equal what they were before the return; the line can then be returned again with another value | I, E | FR-RET |
| TC-RET-20 | Void of an exchange, for each of the three cases of SRS §11.2: the replacement sale is cancelled and its phones are In Stock, every Cash entry is matched by its opposite, `due` is zero on both sales, and reconciliation R-04, R-11 and R-16 pass | I | FR-RET, FR-RPT |
| TC-RET-21 | Void refused (`RETURN_NOT_VOIDABLE`): on the next day (clock injected); after the phone was released, sold or written off; after a replacement phone was returned; when already voided. Staff are refused; step-up is required | I | FR-RET, FR-AUTH |
| TC-RET-22 | Void of an exchange and a return of its replacement phone at the same moment: exactly one succeeds; no deadlock | C | FR-RET |
| TC-RET-23 | Discount split with prices 0.01 and 10,000: the small line's amount may be zero; its return value is zero and no payment is recorded | U, I | FR-SAL, FR-RET |
| TC-RET-24 | A redacted or inactive customer is refunded normally and is refused an exchange with `CUSTOMER_INACTIVE` | I | FR-RET |
| TC-SAL-29 | Invoice numbers 99999 and 100000 are both issued, stored and printed in full (`BT-99999`, `BT-100000`) | I | FR-SAL |
| TC-SAL-30 | Outage sale whose paper date cannot be used (older than 7 days; before the phone's latest event): accepted, dated with the earliest allowed date, paper date stored and shown on the invoice and report | I | FR-SAL |
| TC-SAL-31 | Two sales creating a new customer with the same mobile at the same moment: one succeeds, the other gets `CUSTOMER_MOBILE_EXISTS`; no sale is attached to the other request's customer | C | FR-SAL |
| TC-SAL-32 | The same Owner approves two sales within 30 seconds: the second attempt with the same code gets `CODE_ALREADY_USED`, no failure is counted, and five such attempts do not throttle the Owner; a wrong code still counts | I | FR-SAL, FR-AUTH |
| TC-RPT-11 | The Daily Payment Summary marks a backdated return and an outage sale as entered later, and a voided refund with its reversal as voided | I | FR-RPT |
| TC-RPT-12 | A day with one sale, one voided purchase and one voided refund: Received and Paid equal the Cash that moved; the "Voided" block lists the two payments and their two reversals; the Dashboard and the supplier's totals agree | I | FR-RPT, FR-DSH |
| TC-RPT-13 | An export of 100,001 rows is refused with `EXPORT_TOO_LARGE` and sends no file; 100,000 rows export in full. The supplier filter's "Unknown supplier" selects exactly the opening-stock phones loaded without one | I | FR-RPT |
| TC-SAL-34 | Invoice document for an outage sale, a replacement sale, the original sale of an exchange and a replacement sale whose exchange was voided: each carries the fields of document 07 §3.3 and prints what FR-SAL-020 requires | I, E | FR-SAL |
| TC-X-29 | Module ownership: for every command, each table written belongs to the command's module or is written through the owning module's service; the lint dependency rule passes with the commands of documents 08 §2.3, §2.4, §3.7, §4.4, §4.5, §8.2 and §8.3 placed as documented. A staff device timeline omits events into or out of hidden statuses | I | NFR-MNT, NFR-SEC |
| TC-DB-11 | A statement, idle-transaction or transaction timeout is not retried by the server, including when it closes the connection | I | NFR-AVL |
| TC-DB-12 | A dump of a database large enough to take longer than 60 seconds completes when run as the application role with the documented options, and is ended by the transaction limit without them | I | NFR-OPS |
| TC-DB-13 | Session settings read back through the API's pool and the worker's pool equal document 06 §7.1; a first deployment following document 11 §3.1 needs no right the acting role lacks | I | NFR-MNT |
| TC-DB-14 | A cost correction of an opening-stock phone and the undo of its batch at the same moment: one waits for the other, no deadlock, and the result is consistent either way | C | FR-INV, FR-MIG |
| TC-DB-15 | Five exports started together and a sale confirmed in the middle: the sale completes within its normal time; the fourth and fifth exports wait or answer `503` | I | NFR-PERF, NFR-AVL |
| TC-DB-16 | With the worker stopped past twice a job's interval, `/api/health/jobs` answers `unavailable` while `/api/health/ready` stays `ok` | I | NFR-OPS |
| TC-DB-17 | A keyed save is repeated automatically by the web app through a two-minute interruption and is applied once; a master-data edit is not repeated automatically | E | NFR-AVL |
| TC-DB-18 | Undoing a 5,000-phone import completes within the import time limit using set-based statements; a verification scan that references a phone is not blocked while that phone is locked by a sale | I | FR-MIG, NFR-PERF |

### PAY: payments and refunds

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-PAY-06 | The database rejects: a second allocation for a payment; an allocation whose amount or kind differs from its payment; a customer payment allocated to a purchase; a payment allocated to another customer's sale; a payment committed with no allocation | I | FR-PAY |
| TC-PAY-01 | Each sale, purchase, refund and supplier refund creates one payment of the right kind and direction, allocated in full to its document | I | FR-PAY |
| TC-PAY-02 | Sale, return, cancellation and supplier-return requests that carry a payment method, reference or account details are rejected; every stored payment has method `cash`; the invoice shows "Cash" (C-23) | I | FR-PAY |
| TC-PAY-03 | No endpoint exists for a standalone supplier payment, customer collection or purchase amendment | I | FR-PAY |
| TC-PAY-04 | The sale and purchase settlement views equal the sum of documents and payments for every sale and purchase in the large seed, and `due` is zero for all of them | I | FR-PAY |
| TC-PAY-05 | No deferred-payment control appears on any screen; removed report URLs redirect | E | FR-PAY |

### RPT and DSH: reports, exports, dashboard

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-RPT-01 | Stock Summary and Stock Aging totals equal the sum of device costs for the filtered set; age bands follow settings | I | FR-RPT |
| TC-RPT-02 | Sales and Gross Profit: sale, return and cancellation rows appear on their own dates; totals equal revenue minus cost | I | FR-RPT |
| TC-RPT-03 | Reports reconcile: sales total equals receipts minus customer refunds; purchase total equals supplier payments minus supplier refunds; total held inventory value equals purchases plus opening stock minus the cost of devices that are Sold, Returned to Supplier or Written Off; available and quarantined value add up to it | I | FR-RPT |
| TC-RPT-04 | Payment summary shows per-day totals (C-15) | I | FR-RPT |
| TC-RPT-05 | Every filter (dates, product, supplier, status) and search narrows rows and totals together | I | FR-RPT |
| TC-RPT-06 | CSV and Excel contain every filtered row, exact amounts, and escape formula characters; CSV opens correctly in Excel | I | FR-RPT |
| TC-RPT-07 | Reports and report exports are Owner only; staff exports contain no restricted columns | I | FR-RPT, FR-AUTH |
| TC-RPT-08 | Report totals are computed from integer poisha (no rounding drift on the large seed) | I | FR-RPT |
| TC-RPT-09 | Each report meets the response-time target on the large seed | I | NFR-PERF |
| TC-RPT-10 | Report print layout prints every row | E | FR-RPT |
| TC-DSH-01 | Period cards (sales, units, gross profit) match the Sales and Gross Profit reports for the same period | I | FR-DSH |
| TC-DSH-02 | Stock cards match the Stock Summary report | I | FR-DSH |
| TC-DSH-03 | Activity chart, recent lists, low-stock and aging panels show the right records; empty state on a fresh install | I, E | FR-DSH |
| TC-DSH-04 | Dashboard is Owner only; five cards share one row at 1366 × 768 | E, V | FR-DSH, NFR-USE |

### AUD: audit history

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-AUD-01 | Every mutating endpoint writes one audit row with actor, time, action, reference, reason and before/after values (generated from the OpenAPI file) | I | FR-AUD |
| TC-AUD-02 | A failed request writes no audit row | I | FR-AUD |
| TC-AUD-03 | Audit rows cannot be updated or deleted, by the application or its database role (C-07) | I | FR-AUD, NFR-SEC |
| TC-AUD-04 | Audit history is searchable, exportable and Owner only | I, E | FR-AUD |
| TC-AUD-05 | Login, sign-out and password reset are audited; a failed login writes a security event and no audit row | I | FR-AUD, FR-AUTH |
| TC-AUD-06 | Connected as `bt_app`: every table, view and sequence found in the catalog has exactly the grants of document 06 §8.1 (`has_table_privilege`, `has_column_privilege`, `has_sequence_privilege`), so an object added without a grant decision fails; `UPDATE` and `DELETE` on posted documents fail; the API refuses to start as a superuser or table owner | I | FR-AUD, NFR-SEC |
| TC-AUD-07 | The daily audit digest is written to the backup bucket and is identical when recomputed under a different session time zone and date style; altering one audit row as the schema owner makes the off-server comparison (document 11 §5.4) fail | I | FR-AUD |
| TC-AUD-08 | A failed sign-in with an unknown login stores no login text anywhere; `security_events` older than 90 days are purged; nothing an unauthenticated caller does adds a row to `audit_log` | I | FR-AUD, NFR-SEC |

### DB: schema and database behaviour

Added by the database review of 2026-11-30 ([reviews/2026-11-30-database-review.md](reviews/2026-11-30-database-review.md)). All run against real PostgreSQL with the migrations applied.

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-DB-01 | The migrated database matches a checked-in list taken from document 06: every table, column and type, every constraint and index by name, every trigger, generated column and sequence. The role settings of 06 §7.1 are in force for `bt_app` | I | NFR-MNT |
| TC-DB-02 | A purchase saves in the order purchase, devices, lines. Rows that disagree with their source are refused by the database: a purchase line pointing at another purchase's device; a device whose supplier differs from its purchase's; a return whose sale, device or amount differs from its sale line | I | FR-PUR, FR-RET |
| TC-DB-03 | The three exchange examples of SRS §11.2: after each, `due` is zero on the original sale and on the replacement sale, and reconciliation R-04 and R-11 pass | I | FR-RET, FR-RPT |
| TC-DB-04 | Two purchases creating the same new brand, model and variant at the same moment both succeed and one catalog row of each exists | C | FR-PUR |
| TC-DB-05 | Used once under concurrency: two sales with one approval, two verifications of one authenticator code, two uses of one backup code, two uses of one sign-in challenge: exactly one of each pair succeeds | C | FR-SAL, FR-AUTH |
| TC-DB-06 | Timeouts: a command waiting on a locked device fails with `BUSY` after 5 seconds; a transaction left idle is ended and its locks released; the invoice counter is free again | I | NFR-AVL |
| TC-DB-07 | An outage sale dates its device event and `last_event_on` with the sale date. Device events carry consecutive `device_version` numbers, and R-07 passes after two actions on one device that start in one order and lock in the other | I, C | FR-SAL, FR-INV |
| TC-DB-08 | The database refuses a device event for a move the life cycle forbids, an adjustment whose action and statuses disagree, and a closed sale line without a reason, even when written directly as `bt_app` | I | FR-INV |
| TC-DB-09 | Connection cut after commit: a keyed command retried by the server returns the stored response; an edit without a key returns `503`, and the browser's repeat returns `412` | I | NFR-AVL |
| TC-DB-10 | Stock age at 02:00 Asia/Dhaka (20:00 UTC the day before) is computed from the business date, with an injected clock | I | FR-RPT |

### Lock order and idempotency

Each concurrency case runs the two operations at the same moment, 50 times, against real PostgreSQL. A case fails on any deadlock, any wrong end state, or any response other than the ones listed.

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-X-13 | Return of a line and cancellation of the same sale: exactly one succeeds; no deadlock | C | FR-RET, NFR-AVL |
| TC-X-14 | Customer return and stock adjustment on the same device: both complete in some order or the second is refused for status; no deadlock | C | FR-RET, FR-INV |
| TC-X-15 | Sale and quarantine of the same device: exactly one succeeds | C | FR-SAL, FR-INV |
| TC-X-16 | Two sales listing the same two devices in opposite order: exactly one succeeds; no deadlock | C | FR-SAL |
| TC-X-17 | Sale, purchase, return and supplier return running together: invoice numbers are gapless and unique, every other code is unique; no deadlock | C | FR-SAL, FR-PUR |
| TC-X-18 | Same idempotency key and body, sent again after success: the original response, one record | I | NFR-AVL |
| TC-X-19 | Same idempotency key and body, sent twice at the same moment: one record, and **both** callers receive the successful response | C | NFR-AVL |
| TC-X-20 | Same key, different body: `IDEMPOTENCY_CONFLICT`, nothing changed | I | NFR-AVL |
| TC-X-21 | First attempt fails a business rule: no record and no key are stored; a corrected request with the same key succeeds | I | NFR-AVL |
| TC-X-22 | Response lost after commit (connection cut): the retry returns the original response | I | NFR-AVL |
| TC-X-23 | The same key value sent by two different users creates two independent records; neither sees the other's response | I | NFR-SEC |
| TC-X-24 | Database switch-over drill on staging: the primary is failed while sales are being confirmed; service resumes within 2 minutes; no sale is lost or duplicated; invoice numbers stay gapless; reconciliation passes | M | NFR-AVL |
| TC-X-25 | Search and filter inputs: SQL metacharacters, `%`, `_`, very long text and unknown sort keys are handled as data or rejected; no query is built from request text | I | NFR-SEC |
| TC-X-26 | Script and markup payloads in every free-text field render as text on screens, invoices and PDFs; the policy-violation endpoint receives nothing | E | NFR-SEC |
| TC-X-27 | Supply chain: the lockfile is frozen in CI, every action is pinned by hash, no workflow exposes a secret to a pull request, and the deploy job holds no credential that can sign in to the server | M | NFR-SEC |
| TC-X-28 | External security test before go-live, by someone other than the developer, against staging: authentication, authorization matrix, session handling, input handling, file handling. Findings are fixed or accepted in writing | M | NFR-SEC |

### MIG: data import and opening stock

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-MIG-01 | Dry run reports every row error with its row number and saves nothing except the batch record | I | FR-MIG |
| TC-MIG-02 | Opening-stock import creates devices In Stock with cost, target price and each row's own acquisition date; no purchase and no payment exists afterwards | I | FR-MIG |
| TC-MIG-03 | A row without a cost is rejected; a row without a supplier is accepted with a warning and that device cannot be returned to a supplier | I | FR-MIG, FR-PUR |
| TC-MIG-04 | Importing the same file again is refused as a duplicate and creates nothing | I | FR-MIG |
| TC-MIG-05 | Two simultaneous imports of the same file give one success | C | FR-MIG |
| TC-MIG-06 | A file of 5,000 rows imports in one transaction within the time limit; 5,001 rows or more than 5 MB is refused | I | FR-MIG, NFR-CAP |
| TC-MIG-07 | A failure on the last row leaves no device, IMEI or event behind and records the batch as failed | I | FR-MIG |
| TC-MIG-08 | Malformed, oversized or compressed-bomb spreadsheets are refused without exhausting memory | I | FR-MIG, NFR-SEC |
| TC-MIG-09 | Import files and error reports: staff get 404, an Owner needs step-up, the download is an attachment with a generated name, and the stored object is removed after 30 days while the batch record stays | I | FR-MIG, NFR-SEC |
| TC-MIG-10 | An opening-stock batch is undone and the corrected file imported: phones of the first batch are Voided, the same IMEIs are accepted again, stock value equals the new file, reconciliation R-01 and R-17 pass | I, E | FR-MIG |
| TC-MIG-11 | Undo refused (`IMPORT_NOT_VOIDABLE`) after one phone of the batch was sold, quarantined, corrected or returned to a supplier; refused for a supplier, catalog or customer import; refused for staff | I | FR-MIG, FR-AUTH |
| TC-MIG-12 | Supplier, catalog and customer files: an identical file is `IMPORT_DUPLICATE`; in a new file an identical row is skipped and counted, a conflicting row is an error, and no existing record is changed | I | FR-MIG |
| TC-MIG-13 | A CSV saved in a Windows code page is refused with `IMPORT_ENCODING`; a UTF-8 file with Bangla names, with and without a byte-order mark, loads unchanged; a 14-digit IMEI gets the leading-zero message | I | FR-MIG |
| TC-MIG-14 | Sixty dry runs in an hour are accepted and the sixty-first is refused; the eleventh real import is refused | I | FR-MIG, NFR-SEC |
| TC-INV-20 | Cost and supplier are corrected on a never-sold opening-stock phone and the batch total follows; the same request is refused for a purchased phone and for an opening-stock phone that was once sold | I | FR-INV |
| TC-SAL-33 | A sale entered again after a restore, with the printed number as its paper invoice number, is found by that printed number in sales search and when starting a return | I, E | FR-SAL, FR-RET |

### Cross-cutting

| ID | Objective | Level | Verifies |
|---|---|---|---|
| TC-X-01 | Differential run: demo and API end states match except for the allow-list | D | all FR groups |
| TC-X-02 | Every mutating POST without an idempotency key is rejected | I | NFR-SEC |
| TC-X-03 | Every master-data update with a stale version is rejected with 412 and changes nothing | C | FR-SUP, FR-CUS, FR-CAT, FR-SET |
| TC-X-04 | Nightly reconciliation queries pass on the large seed and fail when a row is corrupted on purpose | I | NFR-OPS |
| TC-X-05 | All modules and detail views fit the approved widths (320 to 1440) without page overflow | E, V | NFR-USE |
| TC-X-06 | Screenshot baselines of the eight modules match at the reference widths | V | NFR-USE |
| TC-X-07 | Keyboard use and focus containment in drawer, dialogs, menus and selects; automated accessibility scan has no serious issues | E | NFR-USE |
| TC-X-08 | Connection lost during save shows a clear state; retry does not duplicate the record | E | NFR-AVL |
| TC-X-09 | Load: the agreed number of concurrent users meets the response-time targets | k6 | NFR-PERF, NFR-CAP |
| TC-X-10 | Backup restore drill: restore to a new database, reconciliation passes, within the recovery-time target | M | NFR-AVL, NFR-OPS |
| TC-X-11 | Migrations apply to an empty database and to a copy of the previous release without data loss | I | NFR-MNT |
| TC-X-12 | Client-facing wording check passes on all pages | E | NFR-USE |

## 6. UAT scenarios

Run by the client on staging with generated data; U-18 uses their own stock file in the temporary rehearsal instance. Each scenario passes when the stated result is seen on screen and in the named report.

| # | Scenario | Steps | Expected result |
|---|---|---|---|
| U-01 | Buy phones | Enter a purchase of three phones from a new supplier, two of the same model with different target prices | Three phones appear in Inventory as In Stock with their own target prices. The purchase shows as paid in Cash. The supplier now exists |
| U-02 | Duplicate IMEI | Try to enter a purchase containing an IMEI already in the system | The purchase is refused with a clear message and nothing is saved |
| U-03 | Sell with a discount | Sell two phones to a new customer with a discount; preview, go back, change the price, confirm | The preview shows the invoice before saving. After confirming, the invoice number follows the previous one, the total is price minus discount, both phones show Sold, and the customer is saved |
| U-04 | Two sellers, one phone | Two people open the same phone in New sale and both confirm | One sale succeeds. The other person is told the phone is no longer available and keeps the rest of their entry |
| U-05 | Print and PDF | Open the invoice, download the PDF and print on A4 | The PDF and the print match the screen and show the shop logo, customer details, IMEIs and warranty text. No cost or supplier appears |
| U-06 | Customer return | Return one phone from a two-phone invoice with a full refund | The phone shows Quarantined, the invoice shows Partially Returned, and the refund appears in the Payment Summary on the return date |
| U-07 | Release and resell | Release the returned phone after inspection and sell it again | The phone's history shows both sales and the return |
| U-08 | Exchange | A customer returns a phone bought for 10,000; the Owner agrees a return value of 9,000 and the customer takes a phone priced 12,000 | One confirmation saves both. The screen says the customer pays 3,000. The Payment Summary shows 3,000 received, not 9,000 out and 12,000 in. The old phone is back in stock or held for inspection, as chosen |
| U-09 | Cancel a sale | Cancel a sale made by mistake, giving a reason | The phones are back In Stock, the payment is refunded, and the invoice remains visible marked Cancelled |
| U-10 | Return to supplier | Return a faulty phone to its supplier with a refund | The phone shows Returned to Supplier and can no longer be sold or changed. The refund appears in the Payment Summary |
| U-11 | Write-off | Write off a damaged phone, giving a reason | The phone leaves sellable stock and its cost appears as a stock loss in the Gross Profit report |
| U-12 | Staff restrictions | Sign in as staff | Staff can sell and manage customers, see only their own invoices, and cannot see cost, supplier, profit, Dashboard, Reports or Settings. Returns and cancellations are not offered |
| U-13 | Staff with purchase permission | Sign in as staff allowed to enter purchases | They can enter a purchase using existing suppliers and products but cannot create new ones |
| U-14 | Reports reconcile | After the scenarios above, open each report for today | Sales total equals money received minus refunds. Gross profit equals sales minus cost. Available stock value equals the cost of In Stock phones; the returned phone shows under quarantined stock value until released. The Dashboard shows the same figures |
| U-15 | Stock check | Scan the IMEIs of the phones on the shelf into Stock verification | Missing and unexpected phones are listed. Stock is unchanged |
| U-16 | Audit | Open Audit history | Every action above is listed with who did it, when, and the reason given |
| U-17 | Backup restore | The developer restores last night's backup to a separate copy | The copy opens with the same stock, invoices and totals |
| U-18 | Opening stock | Load the client's opening stock file | Phone count and stock value match the client's own figures. Stock ages reflect the real purchase dates. The Payment Summary and Purchase Report show nothing for the import |

## 7. Environments

| Environment | Purpose | Data | Database |
|---|---|---|---|
| Local | Development, unit and integration tests | Seed builders | Docker PostgreSQL |
| CI | All automated levels on every pull request | Seed builders, fresh per run | Testcontainers / Compose |
| Staging | E2E smoke after deploy, load test, restore drill, UAT | Large seed. Never the client's real files | Managed PostgreSQL, same version and settings as production |
| Production | Smoke check after each release (login, read-only pages), nightly reconciliation | Live | Managed PostgreSQL |

No test writes business records to production.

## 8. Entry and exit criteria

Milestones are defined in [13-delivery-plan.md](13-delivery-plan.md). Each module milestone uses the same criteria.

| Stage | Entry | Exit |
|---|---|---|
| Module complete | Requirements for the module reviewed; endpoints in the OpenAPI file | `tools/test-floor.json` raised to the new number of test files in the same pull request; all TC for the module automated and passing; no open Critical or High defect; module rows in the traceability matrix have a passing TC |
| Integration complete | All modules complete | Concurrency suite passes 20 consecutive runs; differential run has no unexplained difference; reconciliation passes on the large seed |
| Release candidate | Integration complete; deployed to staging | Full e2e and visual suites pass; load and restore drill meet [04-nfr.md](04-nfr.md); security checks in [09-security.md](09-security.md) pass; no open Critical or High; Medium defects agreed with the client |
| UAT | Release candidate accepted; the rehearsal import of the client's files has passed in the temporary rehearsal instance | Every scenario in section 6 passed and signed by the client; open questions in document 14 answered or default accepted |
| Go-live | UAT signed | Cutover checklist in [12-data-migration-cutover.md](12-data-migration-cutover.md) complete; production smoke check passes; first nightly reconciliation passes |

**No level passes empty.** `pnpm test:floor` fails when the number of unit, integration or end-to-end test files is below the floor in `tools/test-floor.json`. The floor starts at 0 for the empty skeleton, rises with every module, and is never lowered. The end-to-end job in CI is skipped only while its floor is 0; Playwright itself fails when it finds no tests.

Coverage targets: 100% of statements in `packages/domain`; every endpoint in the OpenAPI file has at least one success, one validation, one permission and one audit test; every `FR-` has at least one `TC-`.

## 9. Defect severity

| Severity | Definition | Examples | Handling |
|---|---|---|---|
| Critical | Wrong money or stock, data loss, or restricted data exposed | A phone sold twice; wrong invoice total; staff can read cost; audit row missing | Blocks release. Fixed before any other work |
| High | A confirmed workflow cannot be completed and there is no workaround | Cannot confirm a sale; PDF does not download; report total disagrees with its rows | Blocks release |
| Medium | A workflow works with a workaround, or a secondary feature fails | A filter returns wrong rows; export misses a column; layout breaks at one approved width | Fixed before go-live unless the client accepts it |
| Low | Cosmetic or wording | Misaligned label; typo | Scheduled |

Every Critical or High defect gets an automated test that fails before the fix and passes after it.
