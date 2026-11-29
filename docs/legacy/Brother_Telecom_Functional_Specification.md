> **SUPERSEDED.** This document describes an earlier, larger scope (credit sales, customer collections, supplier dues). It is kept for reference only. The current baseline is [01-business-analysis-and-brd.md](../01-business-analysis-and-brd.md); open decisions are tracked in [14-decisions-and-open-questions.md](../14-decisions-and-open-questions.md).


# Brother Telecom – Mobile Shop Management System

**Document:** Functional Requirements & Feature Specification
**Version:** 1.0
**Status:** Proposed for Client Discussion

---

## Frontend presentation workspace

The frontend starts with empty business records. Branding, configuration, attribute choices and generic Owner/Staff access remain available. User-entered purchases, suppliers, products, customers, sales and payments persist across browser refreshes and restarts in localStorage under `brother-telecom-workspace-v1` (state version 1). No sample activity is generated automatically. The previous `brother-telecom-demo-v1` workspace is left untouched and is not imported.

Reset workspace clears business records and linked histories after confirmation, retaining business settings, accounts, permissions and the next invoice number. Numerical scenarios below are acceptance examples entered during verification; they are not preloaded records. Populated verification fixtures are separate from runtime initialization. These presentation defaults supersede earlier seeded-start assumptions.

## 1. System Overview

### 1.1 Purpose

A simple, centralized application for Brother Telecom to purchase mobile phones, track each device by IMEI, manage supplier credit, sell to end customers against full payment or Owner-authorized customer credit, and generate invoices and useful business reports.

The objective is to develop a lightweight, reliable, and user-friendly business management system rather than a complex ERP solution.

### 1.2 Core Business Flow

Supplier
→ Purchase / Stock In
→ IMEI-based Inventory
→ Sale
→ Invoice & Profit

Supplier payments may be made at purchase or later. The supplier ledger updates automatically.

### 1.3 Design Principles

- Single entry: recording a purchase creates stock and supplier ledger entries together.
- Recording a sale deducts the exact devices and generates an invoice.
- Keep frequently used actions one or two clicks away.
- Show optional details only when needed.
- Track every handset separately, even when model and specifications are identical.
- No purchase approval workflow.
- Customer credit is Owner-only, with registered mobile and repayment date.
- No full accounting ERP.
- Avoid unnecessary operational modules.

### 1.4 Scope at a Glance

| Module | Purpose |
|---|---|
| Dashboard | Business overview and quick actions |
| Suppliers | Profiles, purchase history, individual ledger and payments |
| Products | Brands, models and reusable variant combinations |
| Inventory | Purchase entry, stock views, IMEI records and corrections |
| Customers | Contacts, purchase history, receivables, ledger and collections |
| Sales | Full-payment or credit sales, invoices, history and returns |
| Reports | Stock, purchases, sales, supplier balances and gross profit |
| Settings | Shop information, user access, invoice and payment options |

### 1.5 Working Assumptions

- Single shop.
- Single inventory location.
- BDT currency.
- Direct supplier purchases.
- Retail sales to end customers.
- Browser-based application.

These are proposed defaults and must be confirmed with the client.

---

## 2. Dashboard & Supplier Management

Make the owner's daily work visible without introducing a separate accounting system.

### 2.1 Dashboard

#### Summary Cards

- Today's sales value.
- Today's total units sold.
- Today's gross profit (owner only).
- Total available inventory units.
- Total stock cost value.
- Total outstanding supplier balance.
- Current customer outstanding and overdue balances (Owner only).

#### Quick Actions

- New Purchase.
- New Sale.
- Supplier Payment.
- Search IMEI.

#### Additional Dashboard Information

- Recent purchases.
- Recent sales.
- Outstanding supplier list.
- Low-stock products.
- Aging-stock indicators.
- Configurable low-stock and aging thresholds.
- Date filters for sales and purchases.

Current stock and supplier outstanding cards should reflect the current position unless explicitly labeled otherwise.

### 2.2 Supplier Directory & Profile

#### Supplier List

Display the following information:

- Supplier name.
- Mobile number.
- Contact person.
- Current outstanding balance.
- Last purchase date.
- Supplier status.
- Available actions.

Support searching and filtering suppliers.

#### Create Supplier

Fields:

- Supplier / business name (required).
- Contact person.
- Mobile number.
- Address.
- Opening balance.
- Opening balance date.
- Notes.
- Status: Active / Inactive.

Opening balances require owner authorization.

Select an existing supplier or create a quick supplier record directly from the purchase form.

Check likely duplicates by supplier name and phone number, while allowing distinct suppliers.

#### Supplier Details Page

Recommended tabs:

1. Overview.
2. Purchases.
3. Ledger.
4. Payments.
5. Devices.

The Purchases tab displays:

- Purchase date.
- Purchase reference.
- Purchased models.
- Quantity.
- Purchase cost.
- Paid amount.
- Due amount.

The Devices tab displays:

- Product model.
- Product variant.
- IMEI.
- Purchase date.
- Device status.
- Stock / Sold / Returned status.

Inactive suppliers remain visible in historical records but are hidden from default new purchase selection.

### 2.3 Individual Supplier Ledger

Every supplier must have an individual transaction ledger.

Example:

| Date / Event | Debit | Credit | Payable |
|---|---:|---:|---:|
| 01 Nov - Purchase | 0 | 200,000 | 200,000 |
| 01 Nov - Paid | 120,000 | 0 | 80,000 |
| 05 Nov - Payment | 30,000 | 0 | 50,000 |
| 10 Nov - Purchase | 0 | 100,000 | 150,000 |

From the shop's supplier payable perspective:

- Purchase increases payable (credit).
- Payment decreases payable (debit).
- Supplier return may decrease payable.
- Opening balance establishes the initial payable.

Display clearer labels such as Purchase, Payment, and Outstanding Balance by default.

### 2.4 Supplier Payments

Payment entry fields:

- Select supplier.
- Payment date.
- Payment amount.
- Payment method.
- Transaction reference.
- Notes.

Payment methods:

- Cash.
- Bank transfer.
- Mobile wallet.

Display the supplier outstanding balance before and after payment.

Allocate payments to the oldest unpaid purchase by default. Allow the owner to select specific purchase invoices when necessary.

Additional features:

- Payment receipt.
- Payment history.
- Ledger printing.
- Ledger export.
- Partial payments.
- Full payments.

Reject overpayment unless the owner enables supplier advances. Do not silently create negative supplier dues.

---

## 3. Products & Device Identity

Separate the product catalog from physical inventory so models do not need to be recreated for each purchase.

### 3.1 Product Structure

The system should maintain four levels of product information.

| Level | Fields / Example |
|---|---|
| Brand | Apple, Samsung, Xiaomi |
| Model | iPhone 17 Pro |
| Variant | Storage, color, region, optional RAM and model code |
| Physical Device | Unique device ID, IMEI, serial number, supplier, cost and status |

Example hierarchy:

Apple
  - iPhone 17 Pro
    - 256 GB / Silver / Global
      - Physical Device 001
      - Physical Device 002
    - 512 GB / Silver / Indian
      - Physical Device 003

Each physical device has its own IMEI and transaction history.

### 3.2 Brand Management

Features:

- Add brand.
- Edit brand.
- Search brand.
- Activate or deactivate brand.
- View associated products.

Example brands:

- Apple.
- Samsung.
- Xiaomi.
- Google.
- OnePlus.
- Oppo.
- Vivo.
- Realme.
- Other brands.

Brand values must be configurable.

### 3.3 Product Model Management

Product fields:

- Brand.
- Model name.
- Product image (optional).
- Notes / description.
- Active / Inactive status.

Create a product model once and reuse it for all future purchases.

### 3.4 Product Variant Management

A product can have multiple variants.

Variant attributes:

- Storage capacity.
- Color.
- Market / Region.
- RAM (where applicable).
- Model code (optional).
- Other configurable attributes.

Example storage capacities:

- 64 GB.
- 128 GB.
- 256 GB.
- 512 GB.
- 1 TB.

Example regions:

- Global.
- Indian.
- Chinese.
- Japanese.
- USA.
- Other.

Create only actual variant combinations as purchased. No need to generate every possible color and storage combination.

Additional rules:

- Attribute values must be configurable.
- Color and region must not be hardcoded to a particular model.
- Each variant combination must be unique within a product model.
- Optional suggested selling price at variant level.
- Actual selling price is entered during checkout.
- Allow quick product and variant creation during purchase.
- Referenced products and variants cannot be permanently deleted.
- Deactivate unused products instead.

### 3.5 Product Details Page

Display:

- Product information.
- Variant list.
- Available stock quantity.
- Total stock value (authorized users only).
- Total sales count.
- Quick link to inventory details.

### 3.6 Physical Device Rules

Every phone must have an individual device record.

Device information:

- Unique internal device ID.
- IMEI 1 (mandatory).
- IMEI 2 (optional).
- Serial number (optional).
- Product model.
- Product variant.
- Supplier.
- Purchase reference.
- Acquisition cost.
- Purchase date.
- Current status.
- Notes.

Optional per-device attributes:

- Condition: New / Open Box / Used.
- Warranty type.
- Warranty duration.

Keep advanced fields collapsed unless required.

IMEI validation:

- Validate 15-digit IMEI and checksum.
- Store IMEI as text to preserve leading zeros.
- Reject duplicates across both IMEI fields.
- Check existing and historical devices.
- Support manual entry, pasted entry, and barcode scanners.
- Do not allow two devices to share an IMEI.

A device retains its identity across returns and re-entry. New lifecycle events must not create duplicate IMEI records.

### 3.7 Device Statuses

| Status | Description |
|---|---|
| In Stock | Available for sale |
| Sold | Sold to an end customer |
| Quarantined | Returned, damaged or awaiting inspection |
| Returned to Supplier | Returned to the original supplier |
| Written Off | Permanently removed from saleable stock |

Only In Stock devices may be sold.

---

## 4. Inventory: Purchase / Stock In

A single purchase form handles receiving, supplier credit, and item-level tracking.

### 4.1 New Purchase Form

#### Purchase Header

- Auto-generated purchase ID.
- Purchase date.
- Supplier selection.
- Quick supplier creation.
- Supplier invoice / bill number (optional).
- Supporting document attachment (optional).
- Notes.

#### Purchase Item Rows

- Brand.
- Product model.
- Product variant.
- Quantity.
- Unit purchase rate.
- IMEI entry for each individual device.
- IMEI 2 (optional).
- Serial number (optional).
- Condition (optional).
- Warranty information (optional).

#### Purchase Summary

- Total quantity.
- Subtotal.
- Discount (optional).
- Allocated incidental costs (optional).
- Net supplier invoice total.
- Paid amount.
- Due amount.
- Payment method.
- Payment reference.

Calculation rules:

Line Total = Quantity × Unit Purchase Rate

Supplier Due = Net Supplier Invoice Total - Paid Amount

Allocate applicable purchase discounts and incidental costs consistently to individual devices for accurate acquisition costing.

#### Final Action

Save Purchase.

The system validates quantities and IMEIs, then creates stock, purchase history, supplier ledger and payment entries in one database transaction.

### 4.2 Purchase Example

| Field | Value |
|---|---:|
| Quantity | 2 |
| Unit Purchase Price | BDT 100,000 |
| Total Purchase Amount | BDT 200,000 |
| Paid Amount | BDT 120,000 |
| Outstanding Amount | BDT 80,000 |

Both phones become available for sale immediately after stock-in, regardless of unpaid supplier credit.

### 4.3 Flexible Supplier Selection

The owner should be able to:

- Select an existing registered supplier.
- Create a new supplier during purchase.
- Add a named one-time supplier with minimum information.
- Complete purchases without leaving the purchase form.

The system must save the supplier as a proper supplier record to preserve transaction history.

Business rules:

- One supplier per purchase.
- Purchases from five suppliers create five separate purchase records.
- Anonymous supplier credit is not permitted.
- A purchase can contain multiple products and variants.
- The purchased quantity must equal the number of registered physical devices.

### 4.4 Purchase History

Display:

- Purchase reference.
- Purchase date.
- Supplier name.
- Purchased products.
- Total quantity.
- Total purchase amount.
- Paid amount.
- Due amount.
- Payment status.

Filters:

- Date range.
- Supplier.
- Product model.
- IMEI.
- Purchase reference.
- Payment status.

Available actions:

- View purchase details.
- Print purchase summary.
- View associated payments.
- Authorized correction.
- Supplier return.

### 4.5 Purchase Payment Status

| Status | Condition |
|---|---|
| Unpaid | No payment received against purchase |
| Partially Paid | Some amount has been paid |
| Paid | Full payable amount has been settled |

Payment status must be calculated automatically.

### 4.6 Purchase Corrections

The owner may correct posted purchases through logged amendments or reversal and replacement.

Rules:

- Do not silently delete posted purchases.
- Maintain amendment history.
- Preserve original transaction references.
- If a device has already been sold, prohibit destructive purchase edits.
- Authorized corrections must preserve the sale and cost audit trail.
- Supplier balances must be reconciled after corrections.

### 4.7 Supplier Returns

The owner selects the exact device to return using its IMEI.

Return information:

- Original purchase reference.
- Supplier.
- Product.
- IMEI.
- Return date.
- Return reason.
- Refund or supplier credit amount.
- Notes.

Rules:

- Only eligible available or quarantined devices may be returned.
- Remove the device from saleable stock.
- Record the supplier credit or refund.
- Update supplier outstanding balance when applicable.
- Prevent negative quantities.
- Preserve complete device history.

---

## 5. Inventory: Stock & IMEI Tracking

The key user experience is:

Product Model
→ Supplier Breakdown
→ Individual Physical Devices
→ Complete IMEI History

### 5.1 Stock Overview

Display product cards or a compact table containing:

- Product image.
- Brand.
- Product model.
- Total available quantity.
- Number of suppliers.
- Number of variants.
- Total stock cost value.
- Optional low-stock indicator.

Search options:

- Product model.
- Brand.
- IMEI.
- Supplier.
- Product variant.

Filters:

- Region.
- Storage.
- Color.
- Device status.
- Purchase date.

Default view should display available stock.

### 5.2 Model-Level Stock Details

Example:

Product: iPhone 17 Pro
Total Available Stock: 10 Units
Total Suppliers: 5

| Supplier | Available Units | Example Internal Device IDs |
|---|---:|---|
| Supplier A | 2 | BT-001, BT-002 |
| Supplier B | 2 | BT-003, BT-004 |
| Supplier C | 2 | BT-005, BT-006 |
| Supplier D | 2 | BT-007, BT-008 |
| Supplier E | 2 | BT-009, BT-010 |
| Total | 10 | 10 individual physical devices |

Each device has its own actual IMEI.

When the owner clicks Supplier A, the system displays only the two available devices purchased from Supplier A.

After selling BT-001:

- Supplier A available stock becomes 1.
- Total model stock becomes 9.
- BT-001 status becomes Sold.
- Its supplier and purchase history remain available.

The model details page must also contain variant-based stock breakdowns.

Supplier and variant filters can be combined.

### 5.3 Individual Device Details

Display:

- Internal device ID.
- IMEI 1.
- IMEI 2.
- Serial number.
- Product model.
- Brand.
- Color.
- Storage.
- Region.
- Other specifications.
- Supplier information.
- Purchase reference.
- Purchase date.
- Acquisition cost.
- Condition.
- Current status.
- Sales information, if sold.

### 5.4 Universal IMEI Search

A global IMEI search should be available throughout the system.

Searching by either IMEI should locate the exact device regardless of its current status.

Display the complete device timeline:

- Purchased / Received.
- Available in stock.
- Sold.
- Returned.
- Inspected.
- Returned to supplier.
- Written off.

Where applicable, display:

- Linked purchase reference.
- Linked sale invoice.
- Selling date.
- Selling price.
- Actual acquisition cost.
- Gross profit.

Cost and profit information must be visible only to authorized users.

Historical devices must never be removed from search.

### 5.5 Stock Verification

Provide a simple physical stock-check feature.

The owner can:

- Scan available device IMEIs.
- Compare expected stock against physically available stock.
- Identify missing devices.
- Identify unexpected devices.
- Review discrepancies.

Stock verification must not automatically delete devices or change inventory.

### 5.6 Stock Adjustment

Stock adjustments may be required for:

- Lost devices.
- Damaged devices.
- Missing devices.
- Recovered devices.
- Incorrect stock records.

Requirements:

- Select exact IMEI.
- Select adjustment type.
- Enter reason.
- Record adjustment date.
- Require owner authorization.
- Maintain audit history.

Non-saleable devices should be quarantined and released only after inspection.

---

## 6. Sales & Customer Invoices

A fast checkout flow that prevents accidental double sales and supports full payment and Owner-authorized customer credit.

### 6.1 New Sale

The user can select a product and variant, then select an available device by IMEI.

Alternatively, the user can scan or enter the IMEI directly.

The system automatically retrieves the device specifications.

Support multiple phones in a single sales invoice.

#### Sale Information

- Auto-generated invoice number.
- Sale date.
- Product model.
- Product specifications.
- IMEI.
- Selling price per device.
- Discount (optional).
- Customer name (optional for walk-in).
- Customer mobile number (optional for walk-in).
- Payment method.
- Payment reference.

#### Sale Summary

- Total quantity.
- Subtotal.
- Total discount.
- Final payable amount.
- Received amount.
- Change amount, where applicable.

### 6.2 Customer Payment Rules

Supported payment methods:

- Cash.
- Bank transfer.
- Mobile wallet.
- Split payment (optional).

Business rules:

- Full payment is the default. Only the Owner can select Credit sale.
- Customer credit is Owner-only, with registered mobile and repayment date.
- Credit balances require a registered customer with a valid Bangladesh mobile and repayment date on or after the sale date.
- No customer installments.
- Full-payment sales require total received to equal payable. Credit sales may receive part or none; reject overpayment and omit zero-value payment records.
- Cash tendered and change are calculated against the amount actually collected.

### 6.3 Complete Sale

Primary action: Preview invoice, followed by Confirm sale in the preview dialog. Preview validates without changing stock, balances, customer records or invoice numbering. Confirmation revalidates the workspace, posts atomically and opens the saved invoice with explicit Print and Download PDF actions.

Positive bank transfers require a bank name and transaction ID; positive mobile-wallet payments require an MFS/provider name and transaction ID. Receiving account numbers, account holders and bank branches are optional strings. These tracking fields apply to purchases, sales, supplier payments, customer collections and monetary refunds. Customer documents mask account numbers. Historical records without tracking fields remain valid.

Before completing the sale, the system must:

1. Validate all selected IMEIs.
2. Verify that all selected devices are still available.
3. Validate full payment or Owner credit terms and customer identity.
4. Create the sale record.
5. Create a nonzero payment record when money is collected.
6. Record the individual device cost snapshots.
7. Mark the exact devices as Sold.
8. Deduct them from available inventory.
9. Generate the invoice.
10. Calculate gross profit.

All related operations must complete atomically within a database transaction.

### 6.4 Invoice Generation

Invoice information:

- Brother Telecom name.
- Shop logo.
- Shop address.
- Contact number.
- Unique invoice number.
- Invoice date.
- Customer details, if provided.
- Product model.
- Product specifications.
- IMEI.
- Quantity.
- Unit selling price.
- Discount.
- Grand total.
- Paid amount.
- Payment method.
- Warranty information (optional).
- Return terms (optional).

Invoice features:

- A4 printable invoice.
- PDF download.
- Reprint existing invoice.
- Optional thermal invoice layout in a later release.

Customer invoices must never display:

- Supplier information.
- Purchase cost.
- Gross profit.
- Internal business notes.

Reprinting an invoice must not create a new sale or affect stock.

### 6.5 Sales History

Display:

- Invoice number.
- Sale date.
- Customer.
- Product.
- IMEI.
- Sale amount.
- Payment method.
- Sale status.

Filters:

- Date range.
- Invoice number.
- Product model.
- IMEI.
- Customer mobile number.
- Payment method.
- Sale status.

Actions:

- View sale details.
- Print invoice.
- Download invoice.
- Process return.
- Authorized cancellation.

Customer purchase history is linked to the Customers module. Profiles contain Overview, Sales, Ledger and Payments. Owners see complete balances and collection history; Staff see basic contacts and their own sales only.

### 6.6 Sales Returns

Return procedure:

1. Find the original sales invoice.
2. Select the exact sold device.
3. Verify the physical IMEI.
4. Enter return reason.
5. Enter return value.
6. Obtain owner authorization.
7. Process the return.
8. Update device status.
9. Credit the same invoice due first, then refund eligible net collections; record value, due reduction and cash refund separately.

Rules:

- Return value cannot exceed the device net sale amount. Cash refund cannot exceed the invoice remaining net collections; never offset another invoice.
- Prevent duplicate refunds.
- Returned devices enter Quarantined status until inspected.
- The owner can release inspected devices into In Stock status.
- Damaged devices remain non-saleable.
- Refunds reverse the associated sales revenue and cost for gross profit calculation.
- Damaged stock write-offs are tracked separately.

### 6.7 Product Exchange

An exchange consists of:

- A return against the original sale.
- A linked new sale using full payment or Owner-authorized credit terms.
- Display actual refund, new collection and new due separately.

Preserve both transactions and link them together.

### 6.8 Sales Cancellation

- Draft sales may be deleted.
- Posted sales cannot be permanently deleted.
- Posted sales may only be cancelled through authorized reversal.
- Restore eligible stock, clear remaining invoice due and refund actual net collections including later payments. Store the cancellation date and settlement metadata explicitly.
- Record the cancellation reason and responsible user.
- Preserve the original invoice and transaction history.

---

## 7. Reports, Settings & Access

Focus on daily management reporting rather than full financial accounting.

### 7.1 Essential Reports

| Report | Information |
|---|---|
| Stock Summary | Available units by model, variant and supplier; actual acquisition cost value |
| Stock Aging | Days since acquisition for available devices |
| Purchase Report | Purchases, paid amounts and outstanding amounts |
| Customer Dues / Aging | As-of invoice balances, repayment dates, overdue days and customer drill-downs |
| Supplier Ledger / Dues | Opening balance, purchases, payments, credits and current payable |
| Sales Report | Date, model, IMEI, invoice, payment method, revenue and refunds |
| Gross Profit | Net sales less actual cost of sold devices, adjusted for returns |
| Daily Payment Summary | Sales collections, refunds and supplier payments by method |

### 7.2 Stock Report

Display:

- Product model.
- Variant.
- Supplier.
- Available quantity.
- Unit acquisition cost.
- Total stock value.
- Purchase date.
- Stock age.

Quarantined inventory must be identified separately.

### 7.3 Stock Aging Report

Track how long each available device has remained unsold.

Age bands should be configurable.

Example:

- 0–30 days.
- 31–60 days.
- 61–90 days.
- More than 90 days.

### 7.4 Supplier Due Report

Display:

- Supplier name.
- Opening balance.
- Total purchases.
- Total payments.
- Supplier credits.
- Current outstanding balance.

Allow opening an individual supplier ledger directly from this report.

### 7.5 Gross Profit Report

Gross Profit = Net Sales Revenue - Cost of Sold Devices

Use the actual acquisition cost of each sold device.

Example:

| Information | Amount |
|---|---:|
| Device Acquisition Cost | BDT 100,000 |
| Selling Price | BDT 110,000 |
| Gross Profit | BDT 10,000 |

Gross profit must be adjusted for returns.

Gross profit is not net profit because operating expenses are not included.

Only authorized users may access this report.

### 7.6 Daily Payment Summary

Display:

- Sales collections.
- Customer refunds.
- Supplier payments.
- Payment method breakdown.

This is a transaction summary, not a complete cash balance or accounting ledger.

### 7.7 Report Features

- Relevant date filters.
- Product filters.
- Supplier filters.
- Drill-down to transactions.
- CSV / Excel export.
- Printable supplier statements.
- Printable invoices.

### 7.8 Business Settings

Fields:

- Business name.
- Business logo.
- Address.
- Contact number.
- Currency.
- Timezone.
- Invoice prefix.
- Invoice sequence.
- Payment methods.
- Optional warranty text.
- Optional invoice terms.

Proposed defaults:

- Currency: BDT.
- Timezone: Asia/Dhaka.

### 7.9 User Roles & Permissions

#### Owner / Admin

Full access to:

- Dashboard.
- Suppliers.
- Products.
- Inventory.
- Purchases.
- Supplier payments.
- Sales.
- Reports.
- Purchase costs.
- Gross profit.
- Stock adjustments.
- Returns.
- Settings.
- User management.

#### Sales Staff

Allowed access:

- View saleable stock.
- Create new sales.
- Search IMEI within permitted data.
- View permitted sales history.
- Print their own sales invoices.
- Maintain basic customer contacts and view their own customer sales.

Restricted access:

- Purchase costs.
- Gross profit.
- Supplier dues.
- Customer aggregate balances, other users sales, ledgers, collections and financial exports.
- Credit sales and customer deactivation.
- Destructive corrections.
- System settings.
- User management.

The owner may assign additional purchase and stock permissions if necessary.

### 7.10 Security & Backup

- Unique user accounts.
- Secure authentication.
- Server-side authorization.
- Secure password storage.
- Audit history for sensitive actions.
- Daily encrypted database backups.
- Tested backup recovery.

### 7.11 Optional Expense Management

Subject to client approval, a small expense register may be included.

Fields:

- Expense date.
- Expense category.
- Amount.
- Payment method.
- Notes.

Keep this outside the core release unless required.

---

## 8. Application Architecture

Recommended implementation: a modular monolith with a relational database and straightforward responsive user interface.

### 8.1 Core Entities & Relationships

| Entity | Relationship / Responsibility |
|---|---|
| Supplier | One supplier has many purchases and ledger entries |
| Brand | One brand has many product models |
| Product Model | One model has many unique variants |
| Product Variant | One variant has many physical devices |
| Purchase | Belongs to one supplier and contains multiple purchase lines |
| Purchase Line | Contains product variant, quantity and purchase rate |
| Device | Individual physical device with unique IMEI |
| Device Event | Tracks device lifecycle and repeat acquisitions |
| Sale | Contains one or more exact device references |
| Sale Line | Stores selling price and acquisition cost snapshots |
| Payment | Records supplier and customer payments |
| Payment Allocation | Allocates supplier payments against purchases |
| Supplier Ledger | Records supplier payable transactions |
| Return | References original device and transaction |
| Stock Adjustment | Records authorized stock corrections |
| User | Stores user account and permissions |
| Audit Log | Records actor, reason, event and timestamp |

A device may have repeat sales only after a valid return and release to available stock.

### 8.2 Technical Recommendations

- Responsive browser-based application.
- Modular monolithic architecture.
- PostgreSQL relational database.
- Laravel or Next.js with server-side API.
- No microservices required.
- Use relational foreign keys.
- Use decimal money fields.
- Unique purchase references.
- Unique invoice references.
- Unique IMEI registry across both IMEI slots.
- Database transactions for purchase, sale and payment operations.
- Row locking or equivalent concurrency controls.
- Idempotent submission keys to prevent duplicate transactions.
- Search indexes for IMEI, model, supplier, date and invoice reference.
- HTTPS.
- Least-privilege access.
- Secure passwords.
- Backup retention and restore testing.

### 8.3 Data Integrity Rules

- Never sell the same available device twice.
- Never register duplicate IMEIs.
- Prevent negative stock.
- Preserve historical purchase prices.
- Preserve historical selling prices.
- Store individual device acquisition costs.
- Maintain supplier ledger consistency.
- Do not permanently delete posted transactions.
- Use compensating transactions for authorized reversals.
- Enforce authorization on the server and in reports.

### 8.4 UI/UX Conventions

- Sidebar with eight primary modules.
- Global IMEI search.
- Clear primary action on each page.
- Compact and simple forms.
- Instant amount calculations.
- Searchable dropdowns.
- Responsive layouts.
- Mobile-friendly operation.
- Confirmation only for high-impact actions.
- No complex approvals.
- No multi-step purchase requisitions.
- No separate manual inventory posting.

---

## 9. Delivery Scope & Acceptance Criteria

Prioritize the functionality necessary for the shop to operate daily.

### 9.1 Implementation Order

#### Stage 1: Foundation

- Authentication.
- Business settings.
- User roles.
- Supplier profiles.
- Brand management.
- Product models.
- Product variants.
- Database relationships and constraints.

#### Stage 2: Purchase & Inventory

- Purchase entry.
- Quick supplier creation.
- IMEI-based stock creation.
- Supplier ledger.
- Supplier payments.
- Inventory overview.
- Product-level stock details.
- Supplier-level stock breakdown.
- Individual device details.
- Universal IMEI search.

#### Stage 3: Sales

- IMEI-based checkout.
- Full payment validation.
- Invoice generation.
- Sales history.
- Sales returns.
- Stock corrections.

#### Stage 4: Reporting & Launch

- Dashboard.
- Essential reports.
- User access testing.
- Backup and restore testing.
- Initial data setup.
- Final acceptance testing.

### 9.2 Acceptance Scenarios

#### Scenario 1: Multi-Supplier Inventory

Receive 10 devices from five suppliers.

Expected results:

- Total stock equals 10.
- Each supplier shows two correct devices.
- Every device has its own IMEI.
- Sell one device from Supplier A.
- Total available stock becomes nine.
- Supplier A available stock becomes one.

#### Scenario 2: Supplier Partial Payment

Create a purchase worth BDT 200,000.

Pay BDT 120,000 during purchase.

Expected outstanding balance: BDT 80,000.

Later pay BDT 30,000.

Expected outstanding balance: BDT 50,000.

Payment allocation and transaction history must agree.

#### Scenario 3: Duplicate IMEI

Attempt to register an existing IMEI in either IMEI slot.

Expected result: The system rejects the duplicate.

#### Scenario 4: Simultaneous Sale

Two staff members attempt to sell the same device.

Expected result: Only one sale succeeds.

#### Scenario 5: Gross Profit

Purchase one phone for BDT 100,000.

Sell the same phone for BDT 110,000.

Expected gross profit: BDT 10,000 before expenses.

The customer invoice must exclude purchase cost.

Reprinting the invoice must not affect inventory.

#### Scenario 6: Customer Credit

Attempt to complete a partially paid customer sale.

Expected result: Full-payment mode blocks underpayment. Owner credit mode requires a registered customer/mobile and repayment date, then records the outstanding balance without delaying stock/revenue recognition.

#### Scenario 7: Customer Return

Return a previously sold device.

Expected results:

- Linked refund transaction.
- Device enters Quarantined status.
- Complete transaction history is preserved.
- Gross profit is updated.
- After inspection, the owner may return the device to available stock.

#### Scenario 8: Stock Adjustment

Attempt to adjust stock.

Expected results:

- Owner authorization required.
- Reason mandatory.
- Adjustment history preserved.

#### Scenario 9: User Permissions

A sales staff member attempts to access purchase costs or profit reports.

Expected result: Access denied.

#### Scenario 10: Backup Recovery

Restore a database backup.

Expected results:

- Stock records reconcile.
- Sales invoices reconcile.
- Supplier balances reconcile.
- Device and transaction histories remain intact.

### 9.3 Existing Data Migration

Before launch, the system should support initial data setup.

Required information:

- Existing suppliers.
- Existing product models.
- Existing product variants.
- Existing physical stock.
- Existing device IMEIs.
- Existing acquisition costs.
- Existing supplier outstanding balances.

Load opening stock with exact IMEI, cost and supplier information where known.

Load supplier opening balances separately without double-counting historical purchases.

### 9.4 Client Decisions Before Development

Confirm the following:

- Number of shops.
- Number of system users.
- Whether used phones are purchased.
- Whether trade-ins are supported.
- Warranty policies.
- Return and exchange policies.
- Invoice format.
- Applicable tax requirements.
- Accepted payment methods.
- Existing inventory.
- Existing supplier outstanding balances.
- Whether expense management is required.
- Whether offline operation is required.

### 9.5 Out of Scope

Exclude the following unless approved later:

- Full accounting and general ledger.
- HR and payroll.
- Multi-branch inventory transfers.
- Complex purchase orders.
- Purchase approval workflows.
- Customer prepaid balances, credit limits and interest.
- Customer installments.
- Advanced CRM.
- E-commerce integration.
- Customer loyalty programs.
- Mobile repair management.
- Automated third-party integrations.

---

## Final Development Principle

Simple on the frontend, reliable on the backend.

The owner should primarily need four daily actions:

1. Purchase Phones.
2. Sell Phones.
3. Pay Suppliers.
4. Check Stock.

All related stock movements, supplier balances, sales records,
invoices, and gross profit calculations should update automatically.

The system must remain easy to learn, fast to operate, secure,
and suitable for the daily business activities of Brother Telecom.

---

END OF DOCUMENT


## Customer collections and migration revision

- Customers is the eighth primary module. Staff may maintain basic contact details and view their own customer sales. Only Owners deactivate customers or access aggregate balances, ledgers, collections and financial exports. Inactive customers can settle existing invoices.
- New sale supports searchable existing customers and automatically expanded inline contact drafts for unmatched name/mobile typing. Name-only contacts never merge automatically. Normalize Bangladesh mobiles and reject duplicate registrations. Invalid/abandoned checkout and storage failures create no partial contact records. Explicit contact dialogs remain standalone saves.
- Freeze customer details on posted invoices. Profile edits affect future sales only.
- Owner collections allocate oldest unpaid invoices by sale date or a selected invoice. Reject overpayment, cancellation, stale balances, future dates and dates before an affected invoice's latest settlement event. Persist immutable allocations and printable receipt snapshots; never create zero-value payment records.
- Payment status (Paid, Partially Paid, Unpaid, Overdue) is separate from sale lifecycle. Later collections affect cash/payment reports and receivables, never sales revenue or gross profit. Sale/return events recognize revenue and acquisition cost on their event date.
- Documents display original payment, later collections, returns, due reductions, cash refunds, repayment date and current payment status/due with a calculation date. Preserve original invoice prices and business/customer snapshots. Exclude suppliers, costs, profit and internal notes.
- Owner dashboard includes current customer outstanding and overdue balances. Customer Dues / Aging supports as-of date, customer/invoice links, filtered CSV/Excel and printing.
- Customer schema compatibility is independently versioned while keeping state version 1. The clean frontend workspace uses brother-telecom-workspace-v1 without importing the previous storage key. Backfill by identifiable normalized mobile, keep ambiguous name-only contacts separate and leave walk-ins unlinked. Preserve historical payments, invoice text, references, settings and zero paid balances. Validate, recheck storage, retain original records on failure and do not repeat migration on refresh.
- No customer prepaid balances, opening balances, credit limits, interest, installment schedules, automated reminders or collection editing/deletion in this phase.
