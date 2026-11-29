> **SUPERSEDED.** This document describes an earlier, larger scope (credit sales, customer collections, supplier dues). It is kept for reference only. The current baseline is [01-business-analysis-and-brd.md](../01-business-analysis-and-brd.md); open decisions are tracked in [14-decisions-and-open-questions.md](../14-decisions-and-open-questions.md).

# Demo requirements and acceptance map

Source: `Brother_Telecom_Functional_Specification.md`. Status describes frontend demo capability, not production backend completion.

| Specification | Demo implementation | Acceptance evidence |
|---|---|---|
| §1, §8.4 Eight modules and four daily actions | Owner sidebar; dashboard shortcuts | Browser navigation and mobile test |
| §2.1 Dashboard | Eight derived metrics; activity chart; recent transactions; dues; low stock and aging | Same repository data as reports; activity/current-position labels |
| §2.2 Suppliers | Create/edit/deactivate; duplicate warnings; owner opening balances; five profile tabs | Linked purchases, payments, ledger and device views |
| §2.3 Individual ledger | Purchase/payment/credit/correction events and running payable | Domain reconciliation tests; printable filtered ledger and CSV |
| §2.4 Payments | Oldest-unpaid allocation; explicit purchase allocation; receipts; advances option | BDT 200,000 / 120,000 / 30,000 scenario; overpayment test |
| §3.1–3.5 Catalog | Brands, models, actual variants, configurable attributes, status and suggested prices | Product screens and duplicate-variant validation |
| §3.6 IMEI identity | String identifiers; checksum; cross-slot and historical uniqueness; paste/scanner input | Domain checksum/duplicate/quantity tests |
| §3.7 Device lifecycle | In Stock, Sold, Quarantined, Returned to Supplier, Written Off | Guarded lifecycle commands and device timeline |
| §4.1–4.3 Purchase entry | Multiple variants; exact devices; quick creation; discounts/cost allocation; paid/due | Connected browser purchase flow and cost-allocation tests |
| §4.4–4.5 Purchase history | Search/date/supplier/status filters, device detail, print, payment allocation | Browser payment workflow; linked detail screens |
| §4.6 Purchase corrections | Logged total/cost amendments with preserved reference | Blocks changes after sale; domain amendment test |
| §4.7 Supplier returns | Exact device; owner reason; credit or refund; preserved events | Seed supplier refund; guarded credit/settlement rules |
| §5.1–5.3 Inventory drill-down | Model → supplier + variant → exact device | Ten phones / five suppliers scenario and browser drill-down |
| §5.4 Global search | Either IMEI, all lifecycle statuses; sensitive fields gated | Browser IMEI search and staff permission checks |
| §5.5 Stock verification | Expected/matched/missing/unexpected; no automatic mutation | Dedicated stock verification screen |
| §5.6 Adjustments | Quarantine, inspection/release, write-off and recovery | Owner/reason/transition tests and adjustment audit |
| §6.1–6.3 Checkout | IMEI or variant/device selection; multi-phone invoices; full payment or Owner-authorized credit | Browser sale flow; stale availability, duplicate submit and underpayment tests |
| §6.4 Invoices | Immutable customer snapshot; A4 print; direct PDF; reprint | Browser PDF download and absence of costs/supplier/profit |
| §6.5 History | Invoice/model/IMEI/customer search; date/method/status filters; role-specific history | Owner and staff browser flows |
| §6.6 Returns | Original invoice and IMEI; refund limit; quarantine and inspection | Domain refund/cost reversal and repeat-refund checks |
| §6.7 Exchange | Linked return + replacement sale; net settlement display | Exchange checkout links both records |
| §6.8 Cancellation | Reasoned reversal; payment reversal; exact stock restoration | Domain cancellation and event-date reporting tests |
| §7.1–7.7 Reports | All eight reports; relevant filters; drill-down; CSV, Excel and print | Browser rendering of every report; shared financial events |
| §7.8 Business settings | Shop/logo; invoice sequence; terms; methods; thresholds; aging bands | Persisted settings; historical invoice snapshot preserved |
| §7.9 Roles | Owner/Staff; user status; optional purchase access; guarded routes/actions/exports | Staff route and cost-free export browser checks |
| §7.10 Security and backup | Explicit backend-phase boundary | No production security or restore claim |
| §8.1–8.3 Integrity | Typed entities; staged transactions; IMEI/cost/ledger/audit rules | Focused domain acceptance suite |
| §9.2 Simultaneous sale | Stale-state rejection and duplicate request keys locally | Domain tests; true concurrency requires backend locking |
| §9.2 Backup recovery | Deferred to production backend | Browser reset is a presentation convenience, not encrypted backup |
| Initial data | Empty business workspace; records entered through normal actions | Clean-start and persistence tests; previous storage key untouched |
| §7.11, §9.4–9.5 Optional/excluded work | Agreed optional modules and integrations deferred | README boundaries |

## Manual presentation checks

- Use a real barcode scanner configured as a keyboard wedge; confirm Enter does not accidentally post a purchase.
- Review A4 output and a downloaded PDF with the client's eventual logo and shop address.
- Test one cash sale with change, one bank payment and one mobile-wallet transaction.
- Review the exact warranty, return, exchange and tax policies with the client before production development.
- Start each presentation by using **Settings → Workspace data → Reset workspace**; verify all business lists are empty before adding purchases.

## Client presentation data update

- Client screens use neutral account, workspace and transaction wording; technical simulation boundaries remain documented in README.
- Populated test fixtures include 12 suppliers, 18 models, 40 variants, 250 devices, 60 purchases and 100 sales for regression checks. Application startup never loads them.
- Runtime starts empty under brother-telecom-workspace-v1; the previous browser workspace remains untouched. Schema upgrades validate and retain saved snapshots on storage failure without enriching activity.


## Customers and customer credit revision

| Requirement | Implementation / acceptance |
|---|---|
| Eighth Customers module | Directory, active status, contact editing and linked profiles; dynamic breadcrumbs |
| Select-or-type checkout | Name/mobile lookup, inline draft, explicit dialogs, atomic customer-and-sale command |
| Identity and snapshots | Bangladesh mobile normalization and duplicate prevention; original invoice contact/business text retained |
| Owner credit sales | Registered customer and mobile, due date, full/partial/zero initial collection; no zero payments |
| Collections | Owner-only oldest/specific allocations, immutable receipts, before/after positions and stale/date/overpayment guards |
| Due-first returns | Return value, due reduction and cash refund recorded separately; no cross-invoice offset |
| Cancellation/exchange | Explicit reversal date, actual net collection refund and due clearance; linked replacement terms independent |
| Receivables reporting | Current dashboard outstanding/overdue cards; as-of Customer Dues / Aging, drill-down, CSV/Excel/print |
| Financial reconciliation | 110,000 / 60,000 / 30,000 example, unchanged 10,000 profit; 220,000 invoice / 110,000 return split |
| Historical migration | Separate customer revision, no new historical debt, unchanged snapshots, storage recheck and failure retention |
| Staff permissions | Contacts and own sales only; no aggregate balances, financial exports, ledger, collection or credit commands |
| Responsive / documents | Existing contained tables and s1 styles; all eight modules, customer dialogs and populated credit checkout |

## Credit collection access and purchase wording

- Owner-only Collect payment actions are available directly in Customers and Sales history, as well as profiles and invoices.
- Customer rows default to oldest-unpaid allocation; sales rows preselect the chosen invoice. Inactive customers may settle existing dues.
- Paid/cancelled invoices and zero-balance customers show no collection action; Staff have no collection controls.
- New Purchase uses Purchase rate for the price per phone before discounts and additional costs. Financial calculations and storage remain unchanged.

## Clean presentation workspace revision

- New browsers start with no business records; branding, configuration, attribute choices and generic Owner/Staff access remain available.
- Records persist in `brother-telecom-workspace-v1` until reset. The previous storage key is never read, imported or changed.
- Reset clears business records and linked histories, retaining settings, users, permissions and the next invoice number.
- Clean-start browser tests cover all nine widths and the first purchase, supplier payment, credit sale, collection, return and reset. Populated fixtures remain separate regression checks.
- Production validation is independent of sample generation. Storage errors and cross-tab changes preserve saved records.

## Simplified checkout revision

- Four ordered sections organize customer details, phone selection/invoice, payment details, and checkout. Preview invoice validates without saving; Confirm sale posts atomically.
- One stock search covers brand/model/variant and both IMEIs; five visible rows per page, exact-device Add actions, and exact-IMEI Enter support replace multiple selectors.
- Existing customer fields remain visible and read-only with explicit Edit customer. New contacts can be typed directly and save atomically.
- Payment terms/methods use radio choices; inactive repayment/cash controls remain visible and disabled. Existing financial rules, permissions, invoice snapshots and storage are preserved.
- Coverage includes zero/partial credit, cash change, duplicates, storage failures, read-only contacts, scanner entry and all nine responsive widths.


## Reorganized purchase entry

- Three visible sections: Supplier & purchase, Phones being received, and Payment details; compact calculated summary.
- Supplier contact fields, product attributes, condition, serial and warranty require no expansion. Existing supplier/product selections are read-only.
- Per-item product search retains select-or-type entry and stable cached drafts. Bulk IMEIs require Apply IMEIs; method and condition use radio choices.
- PurchaseEntryInput, atomic saves, permissions, acquisition-cost allocation, and persisted records remain compatible.


## Presentation consistency revision

- Products uses a full-width shared empty-state card with first-record actions and separate no-results/filter recovery.
- Manage tabs sits beside section navigation across all six groups, outside the scrolling tabs and their ARIA tablists.
- Inventory opens on All devices only, applied once per account through UI preferences; later choices, direct links, permissions and resets remain compatible.
- Invoice preview/print and vector PDF use a shared customer-safe document model, A4 layout tokens, embedded Outfit typography, complete tables, current settlement metadata and pagination.
- PDF extraction/rendering checks cover paid, credit, returned, cancelled and multi-page invoices without exposing acquisition details or changing business records.


## Shared controls and transaction review revision

- Shared date picker replaces native calendars in transaction forms, filters and dialogs; values remain ISO date-only strings.
- Accessible tooltips, labels, radio choices, form spacing and dialog actions follow the reference design.
- New Sale previews the shared customer invoice before guarded atomic confirmation; no stock, numbering, customer or balance writes occur while reviewing.
- Structured bank/MFS tracking is validated for new positive payments and refunds; historical metadata remains optional. Account details are masked in customer documents and retained in authorized financial reports.
- Purchase labels omit visual stars while required validation, inline entry, IMEI checks and all financial rules remain unchanged.
