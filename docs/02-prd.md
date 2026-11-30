# 02. Product requirements (PRD)

## 1. Purpose

This document describes the product from the user's side: who uses it, what they do, and which screens exist. The confirmed demo (`src/features/`, `src/components/`) is the visual and interaction reference. This document lists the screens and states where production differs from the demo. Field-level rules are in [03-srs.md](03-srs.md).

## 2. Users

| Persona | Description | Goals | Limits |
|---|---|---|---|
| **Owner** | Runs the shop. Buys stock, sets prices, handles refunds and stock problems, reviews profit | Full control and full visibility | None |
| **Sales Staff** | Sells at the counter | Find a phone, sell it, print the invoice | Sees only own invoices; never sees cost, supplier, purchase or profit; cannot refund, cancel or adjust stock |
| **Sales Staff with purchase entry** | A trusted staff member who also records deliveries | Enter purchases using existing suppliers and products | Cannot create suppliers or products. Sees supplier name, mobile and address when choosing a supplier, and the rates of purchases they enter. Does not see cost anywhere else, the supplier directory, stock value, payments or profit |

## 3. Product principles

1. **One phone, one record.** Everything is anchored to the IMEI.
2. **Preview before commit.** A sale is shown as its final invoice before it is saved.
3. **No silent edits.** Posted transactions are reversed, never changed.
4. **Hidden means absent.** Information a role may not see is never sent to that user's browser.
5. **Keep the confirmed layout.** Production keeps the demo's layout, wording, density rules and responsive behaviour.

## 4. Navigation

```mermaid
flowchart LR
    Login --> Dash[Dashboard]
    Login --> Inv
    subgraph Workspace
        Dash
        Sup[Suppliers]
        Prod[Products]
        Inv[Inventory]
        Cus[Customers]
        Sal[Sales]
        Rep[Reports]
        Set[Settings]
    end
    Inv --> Pur[Purchases]
    Inv --> Dev[Device details]
    Sal --> New[New sale]
    New --> Prev[Invoice preview]
    Prev --> Invc[Invoice]
    Sal --> Det[Sale detail]
    Det --> Ret[Return / exchange]
    Det --> Can[Cancel sale]
```

| Sidebar item | Owner | Sales Staff | Staff + purchase entry |
|---|---|---|---|
| Dashboard | Yes | No | No |
| Suppliers | Yes | No | No |
| Products | Yes | No | View only |
| Inventory | Yes | Yes (restricted) | Yes (restricted) + purchases |
| Customers | Yes | Yes | Yes |
| Sales | Yes | Yes (own invoices) | Yes (own invoices) |
| Reports | Yes | No | No |
| Settings | Yes | No | No |

After login the Owner lands on the Dashboard and staff land on Inventory. The top bar carries the navigation toggle, today's date, the global IMEI search and the account menu.

## 5. Epics and user stories

Acceptance criteria are written so they can be checked on screen. Detailed rules are referenced by SRS requirement group.

### E1. Access (`AUTH`)

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-01 | As a user, I sign in with my own login and password | Wrong credentials are refused with a generic message; an inactive account cannot sign in; after sign-in I land on my home screen |
| UC-02 | As a user, I sign out | The session ends immediately; the back button does not show data |
| UC-03 | As the Owner, I create, edit and deactivate user accounts and set a password | A new user has a role and, for staff, an "Allow purchase entry" option; the last active Owner cannot be deactivated or demoted |
| UC-04 | As a user, I change my own password | The current password is required |

*Change from demo:* the "Continue as…" account cards and "Switch account" are replaced by a real sign-in. The account menu keeps the user's name, role and "Sign out".

### E2. Suppliers (`SUP`)

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-05 | As the Owner, I keep a supplier directory | I can search, filter by status, add and edit suppliers, and export the list to CSV; name, mobile and address are required; a duplicate mobile is refused |
| UC-06 | As the Owner, I review a supplier | The profile shows total purchases and tabs for Overview, Purchases, Payments and Devices |
| UC-07 | As the Owner, I see all payments to and refunds from suppliers | A payment history list with receipt, date, type and amount |

*Change from demo:* the supplier "Ledger" tab and the "Allow similar supplier" override are removed (no dues in v1; the mobile number decides uniqueness).

### E3. Products (`CAT`)

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-08 | As the Owner, I maintain brands, models and variants | Names are unique within their parent; items are deactivated, never deleted; a model can have an image |
| UC-09 | As the Owner, I see a model's stock position | Model detail shows available units, available stock value, units sold and its variants |
| UC-10 | As staff with purchase entry, I look up the catalog | Read-only; no cost or stock value |

*Change from demo:* the model image is uploaded instead of typed as a URL. The free-text "Additional attributes" field and custom attribute names are removed.

### E4. Purchases (`PUR`)

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-11 | As the Owner, I record a delivery from a supplier | I enter supplier details, date and bill number, then one box per phone: each scan of an IMEI opens a new "Phone N" box with that IMEI already in it, or I press "Add phone" and type it; "Same as phone above" copies the other details; I can type a new supplier, brand, model or variant and it is created with the purchase; saving posts the purchase as paid in Cash and opens its detail page |
| UC-12 | As staff with purchase entry, I record a delivery | Same form, but only existing suppliers and existing variants are accepted |
| UC-13 | As the Owner, I review past purchases | Searchable, filterable list with CSV export; detail page lists received devices and payments and can be printed |
| UC-14 | As the Owner, I return a phone to its supplier | From the device page; I enter refund amount (up to cost), date and reason; the refund is Cash; the phone leaves stock permanently |

### E5. Inventory (`INV`)

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-15 | As any user, I find a phone by IMEI from anywhere | Typing 3 or more digits in the top-bar search lists up to 7 matches from any status; selecting one opens the device; scanning a full IMEI opens that phone directly |
| UC-16 | As any user, I browse stock | "All devices" and "Stock overview" tabs with search and filters for status, brand, region, ROM, colour and received date; staff do not see supplier, cost or the statuses Written Off and Returned to Supplier |
| UC-17 | As any user, I view a device | Details, timeline of events and linked sales; "Sell this device" when In Stock |
| UC-18 | As the Owner, I take a stock action on a device | Quarantine, Release after inspection, Write off or Recover, with date and reason |
| UC-19 | As the Owner, I verify physical stock | I scan or paste IMEIs; the screen shows matched, missing and unexpected; I can save the session and print the discrepancy list; stock is not changed |
| UC-20 | As the Owner, I review adjustment history | List of all stock actions with reference, device, action, date, reason and status change |

### E6. Customers (`CUS`)

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-21 | As any user, I keep a customer directory | Search, status filter, add, edit, CSV export; name, mobile and address are required; a duplicate mobile is refused; only the Owner changes active status |
| UC-22 | As any user, I review a customer | Profile with net sales and a Sales tab (staff: own sales only); the Owner also sees Payments |

*Change from demo:* the customer "Ledger" tab and the customer payment receipt page are removed (no dues in v1).

### E7. Sales (`SAL`)

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-23 | As a seller, I sell one or more phones | Three boxes as in the demo: Customer details, Mobile details (Brand → Model → ROM → RAM → Colour → IMEI from stock, then price), Payment with subtotal, discount and total. Payment is always Cash and is shown as fixed text, not a choice. A "Scan IMEI" field adds a phone to the sale by scanning it; choosing it from the lists still works |
| UC-24 | As a seller, I start a sale from a device | "Sell" on a stock row opens the sale form with that phone filled in |
| UC-25 | As a seller, I check the invoice before saving | "Preview invoice" shows the exact invoice marked "not yet saved"; "Back to edit" keeps my entries; "Confirm sale" saves once even if I double-click or the connection retries |
| UC-26 | As a seller, I am told if a phone was sold meanwhile | Confirmation is refused with a clear message and I return to the form |
| UC-27 | As a seller, I print or download the invoice | A4 print and PDF with identical content |
| UC-28 | As a seller, I review past sales | Searchable, filterable history; staff see only their own; CSV export for the Owner |
| UC-29 | As the Owner, I see the profit of a sale | Sale detail shows adjusted gross profit; staff do not see it |

*Change from demo:* the payment-method choice is removed; every sale is Cash (C-23). "Walk-in customer" wording is removed. The Payment column and the payment-method filter are removed from sales history.

### E8. Returns, exchange, cancellation (`RET`)

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-30 | As the Owner, I take back a sold phone | From the sale: choose the phone, scan or enter its IMEI, enter the agreed return value, the condition (good, faulty, damaged), date and reason; choose "Hold for inspection" or, for a phone in good condition, "Back to stock now"; the refund is Cash; the sale status updates |
| UC-31 | As the Owner, I exchange a phone | In the same dialog I choose "Exchange" instead of "Refund", pick the replacement phone or phones and their prices, and see: return value, new total, and **the difference the customer pays (or receives)**. I preview the replacement invoice and confirm once; the return and the new sale are saved together |
| UC-32 | As the Owner, I cancel a mistaken sale | Only for a Completed sale with no returns that is not a replacement sale; I enter a reason (the refund is Cash); phones return to In Stock |

*Change from demo:* an exchange is one step that settles only the difference (C-24); the demo refunded the return in full and then took full payment for a separate sale. The return dialog records the phone's condition and where it goes (C-25); the demo always quarantined. On a replacement sale, the "Cancel sale" button is replaced by a note explaining that it is reversed by returning its device.

### E9. Reports (`RPT`)

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-33 | As the Owner, I run a report | Six reports as tabs: Stock Summary, Stock Aging, Purchase Report, Sales Report, Gross Profit, Daily Payment Summary; each has search, date range and its own filters, a headline figure and a record count |
| UC-34 | As the Owner, I take a report out | Print, Excel and CSV; the export contains all matching rows, not just the visible page |
| UC-35 | As the Owner, I drill into a row | Each row links to its purchase, sale or device |

*Change from demo:* Gross Profit shows a "Stock losses" figure; Daily Payment Summary shows totals per day above the list; the Sales report flags sales below target price.

### E10. Dashboard (`DSH`)

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-36 | As the Owner, I see today's position at a glance | Period selector (Today, Last 7 days, Last 30 days); cards for sales, units sold, gross profit, available inventory, available stock value and quarantined stock value; quick actions; 7-day sales vs purchases chart; recent suppliers, sales and purchases; low-stock models; aging stock |

*Change from demo:* the chart follows the selected period; low-stock lists only active models.

### E11. Settings and audit (`SET`, `AUD`)

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-37 | As the Owner, I maintain business details | Name, phone, address and logo; currency and timezone shown but fixed |
| UC-38 | As the Owner, I control invoicing | Invoice prefix, next number, warranty text and terms; changes affect new invoices only |
| UC-39 | As the Owner, I tune stock indicators | Low-stock threshold and three aging boundaries; suggestion lists for ROM, RAM, colour and region |
| UC-40 | As the Owner, I review the audit history | Searchable list with date and time, action, reference, user and reason; a row opens before and after values; CSV export |

*Change from demo:* "Workspace data → Reset workspace" does not exist in production. The "accepted payment methods" setting is removed (C-23).

### E12. Personal preferences

| ID | Story | Acceptance criteria |
|---|---|---|
| UC-41 | As a user, I choose which tabs I see | "Manage tabs" on Products, Inventory, supplier and customer profiles, Reports and Settings; the choice is remembered per account in the browser |

## 6. Screen inventory

Each production screen maps to a demo route and component. "Change" refers to the notes under each epic.

| ID | Screen | Route | Demo component | Access | Change |
|---|---|---|---|---|---|
| SCR-AUTH-01 | Sign in | `/` | `components/shell.tsx` (Entry) | Public | New form |
| SCR-AUTH-02 | Change password | `/account/password` | — | Any user | New |
| SCR-DSH-01 | Dashboard | `/dashboard` | `features/dashboard.tsx` | Owner | Minor |
| SCR-SUP-01 | Supplier list | `/suppliers` | `features/contact-directory.tsx` | Owner | None |
| SCR-SUP-02 | Supplier profile | `/suppliers/:id` | same | Owner | Ledger tab removed |
| SCR-SUP-03 | Supplier payment history | `/suppliers/payments` | same | Owner | None |
| SCR-SUP-04 | New / edit supplier (dialog) | — | `features/suppliers.tsx` | Owner | Required fields |
| SCR-CAT-01 | Products (models, brands, variants tabs) | `/products` | `features/products.tsx` | Owner; staff with purchase entry read-only | None |
| SCR-CAT-02 | Model detail | `/products/:modelId` | same | same | None |
| SCR-CAT-03 | Brand / model / variant dialogs | — | same | Owner | Image upload; fields |
| SCR-INV-01 | Inventory (stock overview, all devices) | `/inventory` | `features/inventory.tsx` | All | None |
| SCR-INV-02 | Stock verification | `/inventory/verification` | same | Owner | Save session |
| SCR-INV-03 | Adjustment history | `/inventory/adjustments` | same | Owner | None |
| SCR-INV-04 | Model stock | `/inventory/models/:modelId` | same | All | None |
| SCR-INV-05 | Device details | `/inventory/devices/:deviceId` | same (DeviceDetails) | All (restricted fields) | None |
| SCR-INV-06 | Stock action (dialog) | — | same (DeviceActions) | Owner | None |
| SCR-PUR-01 | Purchase history | `/inventory/purchases` | `features/purchases.tsx` | Owner; staff with purchase entry | Status column removed |
| SCR-PUR-02 | New purchase | `/inventory/purchases/new` | `features/new-purchase.tsx` | same | "Scan IMEI" field: each scan opens a phone box (C-27); "Same as phone above"; region shown when ambiguous |
| SCR-PUR-03 | Purchase detail | `/inventory/purchases/:id` | `features/purchases.tsx` | same | None |
| SCR-PUR-04 | Return device to supplier (dialog) | — | `features/inventory.tsx` | Owner | Refund method and payment details removed |
| SCR-CUS-01 | Customer list | `/customers` | `features/contact-directory.tsx` | All | None |
| SCR-CUS-02 | Customer profile | `/customers/:id` | same | All | Ledger tab removed |
| SCR-CUS-03 | New / edit customer (dialog) | — | `features/customers.tsx` | All | Required fields |
| SCR-SAL-01 | Sales history | `/sales` | `features/sales.tsx` | All (staff: own) | Minor |
| SCR-SAL-02 | New sale | `/sales/new`, `/sales/new/:deviceId` | `features/new-sale.tsx` | All | Payment-method choice removed; "Scan IMEI" field adds a phone (C-26) |
| SCR-SAL-03 | Invoice preview (dialog) | — | same | All | None |
| SCR-SAL-04 | Sale detail | `/sales/:id` | `features/sales.tsx` | All (staff: own) | None |
| SCR-SAL-05 | Customer invoice | `/sales/:id/invoice` | same, `components/invoice.tsx` | All (staff: own) | None |
| SCR-RET-01 | Return a sold device (dialog) | — | `features/sales.tsx` (CustomerReturn) | Owner | Refund method removed; condition and destination added (C-25) |
| SCR-RET-02 | Exchange (second step of the return dialog, with invoice preview) | — | `features/sales.tsx`, `features/new-sale.tsx` | Owner | One step; pays the difference (C-24). The separate route `/sales/new/exchange/:returnId` is removed |
| SCR-RET-03 | Cancel sale (dialog) | — | `features/sales.tsx` | Owner | Refund method and payment details removed |
| SCR-RPT-01 | Reports | `/reports/:reportId` | `features/reports.tsx` | Owner | See E9 |
| SCR-SET-01 | Settings: business details | `/settings` | `features/settings.tsx` | Owner | None |
| SCR-SET-02 | Settings: invoicing | same | same | Owner | Payment-methods option removed |
| SCR-SET-03 | Settings: inventory and attributes | same | same | Owner | Custom attributes removed |
| SCR-AUTH-03 | Settings: users and permissions | same | same | Owner | Login and password fields |
| SCR-AUD-01 | Settings: audit history | same | same | Owner | Time, before/after |
| SCR-GEN-01 | Global IMEI search | top bar | `components/shell-search.tsx` | All | None |
| SCR-GEN-02 | Access denied, not found, error, connection lost | — | `components/shell.tsx`, `app/error.tsx`, `app/not-found.tsx` | All | Connection-lost state is new |

Removed demo screens: customer payment receipt (`/customers/payments/:id`), Workspace data / Reset workspace.

## 7. Cross-cutting product requirements

| Topic | Requirement |
|---|---|
| Layout | Keep the demo's compact density (1024–1920 px wide), off-canvas sidebar below 1024 px, and the summary panel beside the purchase and sale forms when width allows |
| Tables | Paging, sorting, horizontal scroll hint; print shows every row |
| Money | On screen `৳` with Bangladesh digit grouping; on invoices and exports `BDT` |
| Dates | Shown as `29 Nov 2026`; typed as DD/MM/YYYY |
| Feedback | Success and error toasts; a failed save never loses what the user typed |
| Double submit | Every save button is safe to press twice |
| Stale data | If a record changed since it was opened, the save is refused with a message and the latest data is shown |
| Empty states | Each list explains what it is for and offers the next action, as in the demo |
| Exports | CSV everywhere the demo has it; Excel on reports |
| Language | English |
| Scanner | A barcode scanner in keyboard mode (USB or Bluetooth) works wherever an IMEI is entered: New purchase, New sale, top-bar search, return and exchange, stock verification. It needs no setup inside the system |
| Printer | Invoices and reports print on A4 through the browser's print dialog, on any printer the computer has installed, by cable or Bluetooth |

## 8. Roadmap after version 1

Not committed; listed so the design keeps room for them.

| Item | Depends on |
|---|---|
| Credit sales, customer collections, Customer Dues report | Client decision |
| Supplier dues, part payments, supplier ledger, Supplier Dues report | Client decision |
| Purchase discount and extra costs | Client decision |
| Tax / VAT on invoices | Q-01 |
| Thermal receipt layout | Q-18 |
| Expense register and net profit | Client decision |
| Used phones and trade-ins | Q-17 |
| SMS or WhatsApp invoice delivery | Client decision |
| Bangla interface | Q-22 |
