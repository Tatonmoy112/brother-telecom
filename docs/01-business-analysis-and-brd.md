# 01. Business analysis and business requirements (BRD)

## 1. Purpose

This document states what the business needs from the system and why. It is the scope agreement between Brother Telecom and the delivery team. Screen behaviour is in [02-prd.md](02-prd.md); precise rules are in [03-srs.md](03-srs.md).

## 2. Business context

Brother Telecom is a single mobile-phone retail shop in Dhaka, Bangladesh. It buys new handsets directly from suppliers and sells them to retail customers over the counter.

Every handset is an individual, valuable item identified by its IMEI. Two phones of the same model can come from different suppliers at different costs, so the shop needs to know, for each physical phone: who supplied it, what it cost, where it is now, who it was sold to, for how much, and what profit it made.

The system is a shop management tool, not an accounting package or an ERP.

```mermaid
flowchart LR
    Supplier([Supplier]) -- "phones + bill" --> Shop
    Shop -- "cash payment" --> Supplier
    Shop -- "phone + invoice" --> Customer([Customer])
    Customer -- "cash payment" --> Shop
    subgraph Shop["Brother Telecom shop"]
        Owner([Owner])
        Staff([Sales Staff])
        System[[Shop management system]]
        Owner --- System
        Staff --- System
    end
```

## 3. Stakeholders

| Stakeholder | Interest | Involvement |
|---|---|---|
| Shop Owner | Accurate stock, profit per phone, control over refunds and stock changes, protection of cost and supplier information | Sponsor; approves scope and UAT; daily user |
| Sales Staff | Fast, error-free selling and invoicing | Daily users |
| Customers | Correct invoice with IMEI and warranty terms; fair handling of returns | Receive invoices; do not use the system |
| Suppliers | Correct record of what was supplied and returned | Do not use the system |
| Delivery team | Clear, stable requirements | Builds and operates the system |

## 4. Current situation and problems

The workflow was agreed with the client using a browser-only demo. The demo proves the workflow but cannot run a business:

| Problem with the demo | Business consequence |
|---|---|
| All data lives in one browser's local storage | No shared data between counter computers; clearing the browser loses the business records |
| No login; users pick an account card | Anyone can act as the Owner |
| Access rules run only in the browser | Staff can read cost, supplier and profit data by inspecting the browser |
| No server-side protection against two people selling the same phone | Risk of double-selling a device from two computers |
| No backups | No recovery from device failure |
| Audit history has no time of day and can be erased | Weak accountability |

## 5. Business goals

| ID | Goal | Measure of success |
|---|---|---|
| BG-01 | Know the exact status, cost and history of every phone | Any IMEI can be found in under 5 seconds with its full history; physical stock count matches the system |
| BG-02 | Sell quickly and correctly | A one-phone sale from opening the form to printed invoice takes under 1 minute; no phone can be sold twice |
| BG-03 | Know true gross profit | Profit per sale and per period is available to the Owner, net of returns and cancellations |
| BG-04 | Keep sensitive figures private | Staff can never obtain cost, supplier or profit information |
| BG-05 | Make every change accountable | Every transaction and change records who did it and when, permanently |
| BG-06 | Protect the business data | Data survives hardware failure; at most 15 minutes of work is lost |
| BG-07 | Run on the shop's existing computers | Works in a current browser on laptops from 1024 px wide, and remains usable on a phone |

## 6. Scope

### 6.1 In scope for version 1

| Area | Capability |
|---|---|
| Access | Named user accounts with passwords; two roles (Owner, Sales Staff); optional purchase-entry permission for staff |
| Suppliers | Supplier directory and profile with purchases, payments and supplied devices |
| Products | Catalog of brands, models and variants |
| Purchases | Record a supplier purchase phone by phone with IMEI, purchase rate and target price; paid in full in Cash |
| Inventory | Device-level stock with status, age and full history; global IMEI search; stock verification by scanning; Owner stock actions (quarantine, release, write off, recover) |
| Supplier returns | Return a device to its supplier for an immediate refund |
| Customers | Customer directory and profile with sales history |
| Sales | Multi-phone sale to a registered customer, one invoice discount, full payment in Cash; invoice preview before saving; A4 print and PDF |
| Returns and exchange | Customer return with a Cash refund; exchange for another phone in one step, paying only the difference; cancellation of a whole sale |
| Reports | Stock Summary, Stock Aging, Purchase, Sales, Gross Profit, Daily Payment Summary; print, Excel and CSV |
| Dashboard | Owner overview of sales, units, gross profit, stock and items needing attention |
| Settings | Business details and logo, invoice numbering, warranty and terms text, stock thresholds, attribute lists, users |
| Audit | Permanent, searchable history of every change |
| Operations | Backups, restore, monitoring |
| Go-live | Loading of existing stock and master data |

### 6.2 Deferred (designed for, not built in version 1)

| Capability | Note |
|---|---|
| Credit sales and later customer collections | Removed by the client on 2026-11-28 |
| Supplier dues, part payment and later supplier payments | Removed by the client |
| Purchase discount and extra (incidental) costs | Removed by the client |
| Supplier advances and opening balances | Removed by the client |
| Supplier return settled as credit | Removed by the client |
| Customer Dues and Supplier Dues reports | Removed with the features above |
| Payment by bank transfer or mobile wallet | Shown in the demo on the sale form. Removed on 2026-11-30: the shop takes and pays Cash only (decision D-15). The payment record keeps a method field fixed to Cash so another method can be allowed later |

The database and payment design keep these possible without restructuring (see [06-database-design.md](06-database-design.md)).

### 6.3 Out of scope

Full accounting and general ledger; expense register; tax and VAT; payroll and HR; multiple branches or warehouses; purchase orders; approval workflows; instalment plans; accessories or any stock not tracked by IMEI; used phones and trade-ins; repairs and service jobs; mobile recharge, MFS agent or banking services; e-commerce; loyalty programmes; SMS or email notifications; online payment gateways; offline operation; thermal receipt printing; Bangla interface.

## 7. Business processes

### 7.1 Purchase and receive stock

```mermaid
flowchart TD
    A[Supplier delivers phones with a bill] --> B[Enter supplier, date and bill number]
    B --> C[Add one row per phone:<br/>brand, model, ROM, RAM, colour,<br/>IMEI, purchase rate, target price]
    C --> D{All IMEIs valid<br/>and never seen before?}
    D -- No --> C
    D -- Yes --> E[Save purchase]
    E --> F[Each phone becomes In Stock<br/>with its own cost and target price]
    E --> G[Full Cash payment to supplier recorded]
```

### 7.2 Sale

```mermaid
flowchart TD
    A[Customer chooses phone] --> B[Select or add customer:<br/>name, mobile, address]
    B --> C[Pick each phone from stock down to its IMEI<br/>and type the selling price]
    C --> D[Enter optional invoice discount<br/>payment is Cash]
    D --> E[Preview invoice]
    E -- Back to edit --> C
    E -- Confirm --> F{Phones still In Stock?}
    F -- No --> C
    F -- Yes --> G[Sale saved with next invoice number]
    G --> H[Phones become Sold]
    G --> I[Full payment recorded]
    G --> J[Print or download invoice]
```

### 7.3 Customer return and exchange

```mermaid
flowchart TD
    A[Customer brings back a phone] --> B[Owner checks the phone]
    B --> C{Owner accepts it?}
    C -- No --> X[Nothing is recorded]
    C -- Yes --> D[Owner opens the sale, chooses the phone<br/>and scans or enters its IMEI]
    D --> E[Owner agrees the return value<br/>and records the condition and reason]
    E --> F{Refund or exchange?}
    F -- Refund --> G[Return saved<br/>Cash refund of the return value]
    F -- Exchange --> H[Owner picks the replacement phone and price]
    H --> I[Return and replacement sale saved together<br/>only the difference is paid in Cash]
    G --> J{Where does the phone go?}
    I --> J
    J -- Good condition --> K[Back to stock]
    J -- Needs checking --> L[Held for inspection]
    L --> M[Later: release to stock, write off,<br/>or return to supplier]
```

### 7.4 Sale cancellation

```mermaid
flowchart TD
    A[Sale was made in error] --> B{Completed, no returns,<br/>not a replacement sale?}
    B -- No --> C[Use the return process instead]
    B -- Yes --> D[Owner enters the reason<br/>refund is Cash]
    D --> E[Sale marked Cancelled]
    E --> F[All phones return to In Stock]
    E --> G[Full refund recorded]
```

### 7.5 Device life cycle

A phone is always in exactly one status. The transitions are specified in [03-srs.md](03-srs.md) §4.

| Status | Meaning | How it is reached |
|---|---|---|
| In Stock | Available to sell | Purchase; sale cancellation; release after inspection |
| Sold | On a completed sale | Sale |
| Quarantined | Held for inspection | Customer return; Owner quarantine; recovery of a written-off phone |
| Written Off | Recorded as a loss | Owner write-off |
| Returned to Supplier | Gone back to the supplier; final | Supplier return |

## 8. Business rules

These are the rules the business has confirmed. Each is detailed in the SRS under the matching module.

### Money and identity

| ID | Rule |
|---|---|
| BR-GEN-01 | All amounts are Bangladeshi taka, exact to the poisha. No rounding differences are allowed anywhere |
| BR-GEN-02 | All business dates are in Bangladesh time. No transaction may be dated in the future |
| BR-GEN-03 | Nothing is ever deleted. Suppliers, customers, catalog items and users are deactivated instead |
| BR-GEN-04 | A posted purchase or sale cannot be edited. It is corrected by return, cancellation or stock action |
| BR-GEN-05 | Every change is recorded with the user, time and reason where a reason applies |
| BR-GEN-06 | A mobile number must be a valid Bangladesh mobile (`01` followed by 3–9 and eight more digits; `+880` forms are accepted and normalised) |

### Products and stock

| ID | Rule |
|---|---|
| BR-CAT-01 | Products are organised as Brand → Model → Variant. A variant is a unique combination of ROM, RAM, colour and optional region within a model |
| BR-INV-01 | Stock is tracked per physical phone by IMEI, never by quantity |
| BR-INV-02 | An IMEI must be 15 digits with a valid check digit and must never have been recorded before, on any phone, in either IMEI slot |
| BR-INV-03 | A phone has one status at a time and follows the life cycle in §7.5 |
| BR-INV-04 | Only the Owner may quarantine, release, write off or recover a phone, and must give a reason |
| BR-INV-05 | A stock verification compares scanned IMEIs with expected stock and never changes stock by itself |
| BR-INV-06 | A model is "low stock" when its In Stock count is at or below the configured threshold |

### Purchasing

| ID | Rule |
|---|---|
| BR-PUR-01 | A purchase belongs to one active supplier with a name, valid mobile and address, and has a date and the supplier's bill number |
| BR-PUR-02 | A purchase lists each phone separately with its purchase rate (greater than zero) and target price (greater than zero) |
| BR-PUR-03 | A purchase is paid in full in Cash when entered. The purchase total is the sum of the purchase rates |
| BR-PUR-04 | The cost of a phone is its purchase rate |
| BR-PUR-05 | The Owner may add a new supplier, brand, model or variant while entering a purchase. Staff with purchase permission may only use existing ones |
| BR-PUR-06 | A phone that is In Stock or Quarantined may be returned to its supplier for an immediate refund of up to its cost. The phone then leaves stock permanently |
| BR-PUR-07 | A supplier's bill number may be used only once for that supplier |

### Selling

| ID | Rule |
|---|---|
| BR-SAL-01 | A sale is made to one registered, active customer with a name, valid mobile and address |
| BR-SAL-02 | Only In Stock phones can be sold, and a phone appears at most once on an invoice |
| BR-SAL-03 | The selling price of each phone is typed by the seller. It is not limited by cost or target price |
| BR-SAL-04 | A sale may have one discount amount for the whole invoice. It must be less than the subtotal and is shared across the phones in proportion to price |
| BR-SAL-05 | A sale is paid in full, in Cash, at confirmation. No other payment method is offered or recorded |
| BR-SAL-06 | A sale is always dated today. One exception: after an outage the Owner may enter the sales that were written on paper, with the date they happened, up to 7 days back |
| BR-SAL-07 | Each sale receives the next invoice number: the configured prefix and a five-digit running number. Numbers are never reused |
| BR-SAL-08 | The invoice is previewed before saving. Previewing does not use up an invoice number |
| BR-SAL-09 | An invoice keeps the customer, shop, warranty and terms details as they were at the time of sale |
| BR-SAL-10 | The customer invoice never shows cost, supplier, profit or internal notes |

### Returns, exchanges and cancellation

| ID | Rule |
|---|---|
| BR-RET-01 | Only the Owner may process a customer return, an exchange or a cancellation. The Owner checks the phone first and takes it back only if satisfied; the system enforces no time limit |
| BR-RET-02 | A return is for one specific phone on a sale; the phone's IMEI must be re-entered to confirm it is physically present |
| BR-RET-03 | The Owner decides the return value, up to what the customer paid for that phone (for example 10,000 or 9,000 on a 10,000 sale). What the shop keeps is recorded as a return fee. The value may not exceed what was collected on the invoice |
| BR-RET-04 | The Owner records the phone's condition (good, faulty, damaged). A phone in good condition may go straight back to stock; otherwise it is held for inspection |
| BR-RET-05 | A sale becomes Partially Returned or Returned according to how many of its phones have come back |
| BR-RET-06 | In an exchange, the return and the replacement sale are recorded together. The return value is taken off the price of the replacement. The customer pays the difference in Cash; if the replacement costs less, the shop pays the customer the difference; if equal, no money moves |
| BR-RET-07 | A sale can be cancelled only if it is Completed, has no returns and is not a replacement sale. Cancellation refunds everything collected and returns the phones to In Stock |
| BR-RET-08 | Refunds are paid in Cash, with the reason recorded |

### Access

| ID | Rule |
|---|---|
| BR-AUTH-01 | Every user has their own account. There must always be at least one active Owner |
| BR-AUTH-02 | The Owner can do and see everything |
| BR-AUTH-03 | Sales Staff can sell, maintain customers and view stock, and can see only the invoices they created |
| BR-AUTH-04 | Sales Staff never see what stock cost in the past, the supplier directory, stock value, supplier payments or profit, on screen or in exports. **One stated exception:** a staff member whom the Owner has allowed to enter purchases sees what that task needs: the list of active suppliers with name, mobile and address, and the rates and totals of the purchases they enter themselves |
| BR-AUTH-05 | The Owner may grant a staff member permission to enter purchases, accepting the exception in BR-AUTH-04 for that person |

### Reporting

| ID | Rule |
|---|---|
| BR-RPT-01 | Sales, units and gross profit are reported net of returns and cancellations, on the date each event happened |
| BR-RPT-02 | Gross profit is selling value minus the cost of the phones sold, before any expenses |
| BR-RPT-03 | Stock is valued at cost in three named figures: **available stock value** (In Stock phones, which can be sold), **quarantined stock value** (phones held for inspection, which cannot be sold yet) and **total held inventory value** (the two together). A figure is never labelled just "stock value" |
| BR-RPT-04 | Written-off phones and supplier refunds below cost are reported as stock losses |
| BR-RPT-05 | Every report can be filtered by date and printed or exported |

## 9. Assumptions

1. One shop, one stock location, one currency.
2. All phones bought are new.
3. Counter computers have a reliable internet connection.
4. Up to about 10 users, a few hundred transactions a day, tens of thousands of phones over the system's life.
5. A4 printers are available for invoices.
6. IMEI scanners behave as keyboards (they type the IMEI into the focused field).

## 10. Constraints

| Constraint | Detail |
|---|---|
| Confirmed workflow | Screens and steps follow the demo; changes need client agreement |
| Technology | Next.js, NestJS, PostgreSQL |
| Locale | BDT and Asia/Dhaka are fixed |
| Hosting budget | To be confirmed `[ASSUMED Q-21]` |

## 11. Business risks

| Risk | Impact | Response |
|---|---|---|
| Open policy questions (tax, return window, loss reporting) are answered late | Rework of invoice and reports | Defaults recorded in document 14; reserved fields in the database |
| Existing stock data is incomplete (missing IMEI or cost) | Wrong opening stock value | Import with validation and a dry-run error report; client corrects before cutover |
| Client asks for credit features again after go-live | Schedule pressure | Payment design already supports part payment; estimated separately as a post-v1 item |
| Internet outage at the shop | Cannot sell through the system | A second connection (mobile hotspot); a written paper procedure with a pre-numbered outage book; the Owner enters the paper sales afterwards with their real dates (document 11 §11) |
| The single application server fails | No sales through the system until it is rebuilt, up to 4 hours | Same paper procedure; data is safe in the managed database; the client accepts this risk in writing or pays for a second server |
| Staff share one login | Audit trail loses meaning | Individual accounts, session timeout, Owner training |

## 12. Acceptance

The business accepts the system when the UAT scenarios in [10-test-strategy.md](10-test-strategy.md) pass on the staging environment with the client's own data, and the cutover checklist in [12-data-migration-cutover.md](12-data-migration-cutover.md) is complete.
