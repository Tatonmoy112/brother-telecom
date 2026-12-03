# 14. Decisions and open questions

This log has three parts: questions the client still needs to answer, decisions already confirmed, and the places where production deliberately differs from the demo.

**A default is not a decision.** Every question has a default so that writing and design can proceed, and text that relies on one carries `[ASSUMED Q-nn]`. A default becomes a business rule only when the client approves it in writing. Until then it can change, and the cost of changing it grows as more is built on it.

## How a question is closed

1. The client answers on the sign-off sheet ([14a-client-sign-off-sheet.md](14a-client-sign-off-sheet.md)) or in writing.
2. In the question's row, fill **Decision** (what was decided, in the client's terms), **Decided on** (date), **Approved by** (name and role of the person at the client) and **Cost or time impact** ("none", or the estimate agreed).
3. Set **Status**.
4. Update every document listed under **Affects** and remove the `[ASSUMED Q-nn]` markers for that question, in the same pull request.

| Status | Meaning |
|---|---|
| Open | No answer yet. The default is in use and may change |
| Default accepted | The client approved the default as written |
| Answered | The client chose something else; the documents have been changed to match |
| Deferred | The client decided this is not needed for version 1; the default stays and the question moves to the post-v1 roadmap |

| Priority | Meaning | Needed by |
|---|---|---|
| Critical | Changes the database, invoice, financial reports or go-live data | Before the schema is frozen (end of milestone M0) |
| High | Changes a screen, a rule or operations | Before the milestone that builds it |
| Normal | Small or easily changed later | Before UAT |

Current count: 31 questions. 1 Open (Q-21: hosting, domain and budget). 30 closed on 2026-11-30: 7 Answered and 23 Default accepted, all by the project owner on the client's behalf. **None is yet confirmed by the client in writing**; the sign-off sheet asks for that confirmation.

## Part A. Open questions for the client

### Policy and money

| Q | Priority | Question | Why it matters | Default in use | Affects | Status | Decision | Decided on | Approved by | Cost or time impact |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-01 | Critical | Should invoices show VAT or any tax? Is a BIN or Mushak invoice format required? | The demo computes no tax. Adding it later changes invoice totals, reports and the invoice layout | No tax in v1. Invoice layout as the demo | 01, 03, 06 | Answered | No tax or VAT on invoices | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-02 | Critical | Is there a time limit for customer returns? May staff process returns, or only the Owner? | The demo enforces no window and allows only the Owner | No enforced window; Owner only | 01, 03, 09 | Answered | Owner only. The Owner checks the phone first and takes it back only if satisfied. No time limit is enforced. The Owner records the condition, and a phone in good condition may go straight back to stock (C-25) | 2026-11-30 | Project owner, on the client's behalf | Small: condition and destination fields |
| Q-03 | Critical | In an exchange, how is a price difference settled? Can a replacement sale be cancelled? | The demo refunds the return and takes full payment for the replacement as two separate movements. A replacement sale cannot be cancelled | Same as the demo. A replacement sale is reversed only by returning its device | 03, 08 | Answered | One step. The return value is taken off the replacement's price; the customer pays the difference in Cash, or receives it if the replacement costs less (C-24). A replacement sale still cannot be cancelled | 2026-11-30 | Project owner, on the client's behalf | Adds the exchange command in M5; replaces the two-step flow |
| Q-04 | Critical | Should written-off phones and supplier refunds below cost appear as losses in profit reporting? | In the demo they have no effect on any report, so profit is overstated | Yes: a separate "Stock losses" figure in the Gross Profit report. Gross profit on sales is unchanged | 03, 06 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-05 | Critical | When a returned phone is refunded for less than the customer paid, how is the kept amount reported? | The demo leaves it as profit with zero cost | The return reverses the line's revenue and cost in full; the kept amount is reported as "Return fees retained" | 03 | Answered | The Owner decides the refund amount, up to what was paid for the phone. The amount the shop keeps is shown as "Return fees retained" | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-06 | High | What is the target price: a minimum the staff may not go below, or guidance? | The demo does not compare selling price with target price or cost | Guidance only. Staff see it. The Sales report flags sales below target for the Owner | 02, 03 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-07 | Normal | For Bank transfer and Mobile wallet, should the provider and transaction ID be recorded? | The demo captures nothing on a sale but marks these fields required on refunds | (none: the methods are removed) | 03, 07 | Answered | Not needed. Every sale, purchase and refund is Cash (D-15, C-23) | 2026-11-30 | Project owner, on the client's behalf; the client confirms on the sign-off sheet | Reduces scope |
| Q-24 | Normal | May the Owner edit or void a purchase entered by mistake? | The demo allows no edit; mistakes are corrected by supplier return or write-off | No edit. Same as the demo | 03, 08 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |

### Data captured

| Q | Priority | Question | Why it matters | Default in use | Affects | Status | Decision | Decided on | Approved by | Cost or time impact |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-08 | High | Which fields are required for a customer, a supplier and a variant? | Demo forms and demo rules disagree: contact forms make mobile and address optional but a sale or purchase requires them; the variant form requires region but purchase entry requires RAM instead | Customer and supplier: name, mobile, address always required. Variant: ROM, RAM, colour required; region optional | 03, 06 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-09 | High | Should the purchase form capture IMEI 2, serial number, condition and warranty? | The demo's purchase form captures none of them | IMEI 2 optional on the form. Condition fixed to "New". Serial not captured | 02, 03, 06 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-10 | High | Is warranty a period per phone, or only the text printed on the invoice? | The demo prints shop-wide warranty text only | Shop-wide warranty text from settings, copied onto each sale | 03, 06 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-11 | High | Must a supplier's bill number be unique? | The demo allows the same bill to be entered twice | Unique per supplier | 03, 06 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-12 | Normal | Are attribute lists needed beyond ROM, RAM, colour and region? | The demo lets the Owner add custom attribute names but nothing uses them | No. The custom-attribute setting is dropped | 02, 06 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-17 | Normal | Should stock-verification results be saved with a discrepancy report? Does the shop buy used phones or accept trade-ins? | The demo's verification saves nothing, and every phone is "New" | Verification sessions are saved. No used phones or trade-ins in v1 | 02, 03, 06 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-23 | Normal | May staff see target price, and all customers or only their own? | The demo shows staff the target price and every customer, but only their own invoices | Same as the demo | 09 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |

### Go-live

| Q | Priority | Question | Why it matters | Default in use | Affects | Status | Decision | Decided on | Approved by | Cost or time impact |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-13 | Critical | Is existing stock loaded at go-live, and what data exists for it (IMEI, supplier, cost)? | Determines the import tool and the first-day stock value | Yes, by Excel template, recorded as one "opening stock" purchase per supplier | 12 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-14 | Critical | Are past sales or the existing customer list imported? | Past sales would need invoice history rules | No past sales. Customer list optional, by CSV | 12 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-15 | Critical | What invoice prefix and starting number apply at go-live? | Invoice numbers must not clash with paper or earlier invoices | Client supplies; otherwise `BT-01001` as the demo | 12 | Default accepted | Prefix BT, starting at 01001, unless the client supplies another before cutover | 2026-11-30 | Project owner, on the client's behalf | None |

### Operation

| Q | Priority | Question | Why it matters | Default in use | Affects | Status | Decision | Decided on | Approved by | Cost or time impact |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-16 | High | How many people use the system, and do they share a computer? | Sets account limits and session timeout | Up to 10 named accounts, no shared logins. Sign-out after 30 idle minutes for the Owner and 2 hours for staff (changed by the security review, D-24) | 04, 09 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-18 | High | Which printers are used: A4 only, or thermal receipt printers too? | A thermal layout is extra work | A4 and PDF only, as the demo | 02, 04 | Answered | A4 invoice and PDF only, through the browser's print dialog to any printer installed on the computer, by cable or Bluetooth. No thermal receipt layout | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-19 | High | Must the system work without internet? | Offline operation changes the whole architecture | No. Online only, with a clear "connection lost" state and safe retry | 04, 05 | Default accepted | Online only, with the paper outage procedure. A barcode scanner in keyboard mode is supported wherever an IMEI is entered; on New purchase each scan opens a phone box (C-27), on New sale each scan adds the phone (C-26) | 2026-11-30 | Project owner, on the client's behalf | Small: scan fields in M3 and M4 |
| Q-20 | High | How much data loss and downtime is acceptable, how long are backups kept, and who is alerted? | Sets backup frequency and hosting cost | Lose at most 15 minutes of data; restore within 4 hours; 30-day backups; alerts to Owner and developer | 04, 11 | Answered | Database: one primary and two synchronised standbys with automatic switch-over. Backups unchanged: at most 15 minutes of data lost, restore within 4 hours, 30 days kept, alerts to Owner and developer. One application server | 2026-11-30 | Project owner, on the client's behalf | About three times the database running cost |
| Q-21 | High | Who owns the hosting account and domain, and what is the monthly budget? | Determines hosting choices | Client-owned accounts; one application server plus a managed database cluster of three (D-20) | 11 | Open | | | | |
| Q-22 | Normal | Is the interface English only? | Bangla would need translation of every screen and invoice | English only, as the demo | 02, 04 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |

### Raised by the design review of 2026-11-30

| Q | Priority | Question | Why it matters | Default in use | Affects | Status | Decision | Decided on | Approved by | Cost or time impact |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-25 | Critical | For phones already in stock at go-live, what if the original supplier or the cost is not known? | Opening stock is loaded with each phone's real cost and supplier. A made-up cost would make profit figures wrong for as long as the phone is in stock | Cost is required for every phone (the Owner's best documented figure). Supplier may be left empty; such a phone cannot be returned to a supplier through the system | 03, 06, 12 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-26 | High | When a customer asks for their personal details to be removed, what must happen, and how long must invoices be kept? | Invoices must stay reprintable, so the invoice copy of the customer's details cannot be removed without changing the invoice | The customer record is redacted (address, email and notes cleared, record made inactive). Issued invoices, audit history and existing backups keep their copies | 03, 06, 09 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-27 | Normal | When a phone is returned, may either of its IMEIs be used to confirm it is the right phone? | Staff may read IMEI 2 from a dual-SIM phone | Yes, either recorded IMEI is accepted, and the system records which one was used | 03, 06, 08 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-28 | High | Can two customers share one mobile number (for example family members)? | The system identifies a customer by mobile number. Allowing sharing changes how a customer is found at the counter | No. One customer per mobile number | 03, 06 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-29 | High | After an internet or system outage, may the Owner enter the sales that were written on paper, with the date they really happened? | Sales are otherwise always dated today, so paper sales from yesterday could not be recorded correctly | Yes. Owner only, up to 7 days back, with the paper invoice number and a reason, recorded in the audit history | 03, 07, 08, 11 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |
| Q-30 | High | After go-live, who owns the hosting and domain accounts, who receives alerts, who checks backups, who handles incidents, and what are the warranty and support terms? | Without named owners, a failure at night has nobody responsible | Client owns the accounts and pays hosting; the developer receives alerts and handles incidents during an agreed warranty period; terms are written into the contract | 11, 13 | Default accepted | Default accepted in principle. The warranty length, fees and named contacts are still to be written into the contract (Part D, O-06) | 2026-11-30 | Project owner, on the client's behalf | None |

### Raised by the project owner's review of 2026-11-30

| Q | Priority | Question | Why it matters | Default in use | Affects | Status | Decision | Decided on | Approved by | Cost or time impact |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-31 | Normal | Are these limits acceptable: at most 200 phones on one purchase and 50 on one sale; at most 5,000 phones in one opening-stock file; passwords of at least 10 characters; sign-in from one place refused for 15 minutes after 5 wrong passwords; automatic sign-out after 30 minutes without use for the Owner and 2 hours for staff? | They were chosen by the developer, not by the client. A limit that is too low stops real work; one that is too high weakens protection | As listed | 03, 07, 09 | Default accepted | Default accepted as written | 2026-11-30 | Project owner, on the client's behalf | None |

## Part B. Confirmed decisions

| # | Decision | Source | Date |
|---|---|---|---|
| D-01 | The workflow in the demo at commit `15b56a7` is the confirmed baseline | Client confirmation of demo | 2026-11-29 |
| D-02 | Every purchase is paid in full, in Cash, at entry. No purchase discount or extra costs | Client requirements update (commit `b3c3323`) | 2026-11-28 |
| D-03 | Every sale is paid in full at confirmation. No credit sales, no later collections. (The demo offered Cash, Bank transfer or Mobile wallet; D-15 narrows this to Cash) | Commit `b3c3323` | 2026-11-28 |
| D-04 | Every sale needs a registered customer with name, mobile and address. No walk-in sales | Commit `b3c3323` | 2026-11-28 |
| D-05 | Purchase entry is one row per phone: Brand, Model, ROM, RAM, Colour, IMEI, Purchase rate, Target price | Commit `b3c3323` | 2026-11-28 |
| D-06 | Target price belongs to the individual phone, not the variant | Commit `b3c3323` | 2026-11-28 |
| D-07 | A sale has one discount amount for the whole invoice, split across lines in proportion to price | Commit `b3c3323` | 2026-11-28 |
| D-08 | Customer Dues and Supplier Dues reports, supplier payments, advances and opening balances are removed | Commit `b3c3323` | 2026-11-28 |
| D-09 | Production stack: Next.js + NestJS + PostgreSQL | Project owner | 2026-11-29 |
| D-10 | V1 covers the confirmed scope only; the design stays ready for the deferred features | Project owner | 2026-11-29 |
| D-11 | Single shop only | Project owner | 2026-11-29 |
| D-12 | Documents are Markdown under `docs/` in this repository | Project owner | 2026-11-29 |
| D-13 | The system is built by one developer working with AI assistance | Project owner | 2026-11-30 |
| D-14 | Milestone M0 (foundation) starts now, in parallel with client sign-off. The database schema is not frozen until the Critical questions are answered | Project owner | 2026-11-30 |
| D-15 | Every sale, purchase and refund is Cash. Bank transfer and Mobile wallet are removed from version 1 | Project owner, reporting the client's wish; client to confirm on the sign-off sheet | 2026-11-30 |
| D-16 | Phones only, and one shop only: no second branch, no accessories or other stock without an IMEI, and nothing beyond tracking each phone and its cost | Project owner, reporting the client's wish; client to confirm on the sign-off sheet | 2026-11-30 |
| D-17 | The client sign-off sheet also covers the confirmed rules, the scope lists and the differences from the demo | Project owner | 2026-11-30 |
| D-18 | Printing is A4 and PDF only, through the browser's print dialog to any printer installed on the computer, by cable or Bluetooth. No thermal receipt layout and no direct printer control | Project owner | 2026-11-30 |
| D-19 | An exchange is one step: the return value is taken off the replacement's price and only the difference is paid in Cash | Project owner | 2026-11-30 |
| D-20 | The database runs as one primary with two synchronised standbys and automatic switch-over. Backups stay. The application server stays single | Project owner | 2026-11-30 |
| D-21 | Every client question except Q-21 is closed with the documented default or the owner's answer, on the client's behalf, pending the client's written confirmation | Project owner | 2026-11-30 |
| D-22 | On New purchase, each scan of an IMEI with an external barcode scanner opens a new phone box with that IMEI stored in it | Project owner | 2026-11-30 |
| D-23 | The repository stays public. Accepted risk: the design, the security review and later the source code are readable by anyone. Nothing real (client data, hostnames, account names, secrets, incident details) is ever committed | Project owner | 2026-11-30 |
| D-24 | Owner accounts sign in with a password and an authenticator-app code, are signed out after 30 idle minutes, and re-enter the password for sensitive actions | Project owner | 2026-11-30 |
| D-25 | Staff have no exports. Staff allowed to enter purchases see only the purchases they entered | Project owner | 2026-11-30 |
| D-26 | The Owner sets how far below target price staff may sell; a lower price needs an Owner's approval on that sale | Project owner | 2026-11-30 |
| D-27 | The security review of 2026-11-30 is fixed in the documents before development; its backlog items wait for their stated triggers | Project owner | 2026-11-30 |
| D-28 | The database and architecture review of 2026-11-30 is fixed in the documents before development ([reviews/2026-11-30-database-review.md](reviews/2026-11-30-database-review.md)). Its design choices: only invoice numbers are gapless, every other code comes from a database sequence; general request rate limits are counted in the API process; the supplier and customer ledger views are not built in version 1; supplier names are unique | Project owner | 2026-11-30 |
| D-29 | The Owner can void a customer return on the day it was entered, with a reason; an exchange is voided as a whole. Found by the edge-case review, stage 1 ([reviews/2026-11-30-edge-case-review.md](reviews/2026-11-30-edge-case-review.md)) | Project owner | 2026-11-30 |
| D-30 | The Owner can void a purchase or a supplier return on the day it was entered, and can correct the IMEI, IMEI 2 or variant of a phone that has never been sold. Cost and supplier are corrected only by the same-day void. Edge-case review, stage 2 | Project owner | 2026-11-30 |
| D-31 | The Owner can change the target price of one unsold phone or of every unsold phone of a variant; sold phones keep the price in force at their sale. Edge-case review, stage 2 | Project owner | 2026-11-30 |
| D-32 | The Owner can undo an imported opening-stock batch while none of its phones has been touched, and can correct the cost or supplier of an opening-stock phone that has never been sold. A return of a phone sold before go-live is handled on paper, and the phone re-enters stock through a one-row opening-stock file. Loss of the whole provider account is an accepted risk (RISK-21). Edge-case review, stage 4 | Project owner | 2026-11-30 |
| D-33 | Every command added by the edge-case review stays in version 1. The planning range becomes 35 to 46 weeks plus 6 weeks of contingency, re-baselined after M1 as before. The whole database schema is built in M0 | Project owner | 2026-11-30 |

D-15 and D-16 are the owner's account of what the client wants. They are treated as decided for planning, and they appear on the sign-off sheet so the client confirms them in writing.

## Part C. Demo contradictions and how production resolves them

These are places where the demo behaves inconsistently, or where production deliberately behaves differently. Production follows the "Resolution" column. Each is specified in [03-srs.md](03-srs.md), marked **Δ C-nn**.

The client approved the demo, not these changes. The last two columns are what the client is shown on the sign-off sheet: the group it is listed under, and the wording used. Rows marked "No longer applies" are not shown.

| # | Demo behaviour | Resolution | Question | Shown to the client as | Wording for the client |
|---|---|---|---|---|---|
| C-01 | Customer and supplier forms allow a missing mobile or address, but sale and purchase reject such contacts | Name, mobile and address are required everywhere | Q-08 | Stricter rule | Every customer and supplier must have a name, mobile number and address. In the demo the contact form let these be left empty |
| C-02 | Variant form requires region and not RAM; purchase entry requires RAM and never asks region | ROM, RAM and colour required everywhere; region optional | Q-08 | Stricter rule | Every product variant needs ROM, RAM and colour. Region is optional |
| C-03 | Non-cash sales record no payment details, but refunds mark provider and transaction ID as required | No longer applies: every payment is Cash (C-23) | — | No longer applies |  |
| C-04 | Cash can be disabled for sales, but purchases and refunds always allow it | No longer applies: every payment is Cash (C-23) | — | No longer applies |  |
| C-05 | Supplier duplicate warning compares phone numbers without normalising them | Normalised mobile is unique per supplier and per customer, enforced by the database | Q-28 | Stricter rule | Two suppliers cannot share one mobile number, and two customers cannot share one. The "allow similar supplier" tick-box is removed |
| C-06 | Device IDs and invoice numbers both start with `BT-` | Devices use `DEV-`, invoices use the configured prefix | — | Safer behaviour | Phone codes start with DEV- so they can never be confused with invoice numbers |
| C-07 | Audit entries are stamped with today's date, have no time, and are erased by "Reset workspace" | Audit entries carry a timestamp and before/after values and can never be changed or erased. No reset in production | — | Safer behaviour | The history of who did what shows the time and the old and new values, and can never be erased. There is no "reset all data" button |
| C-08 | "Walk-in customer" text, the customer payment receipt page, Ledger tabs and Paid / Partially Paid / Unpaid badges remain from the removed credit features | Removed from v1 screens | — | Removed leftover | Leftovers of the old credit feature are removed: the "Walk-in customer" text, the customer payment receipt page, the Ledger tabs and the Paid / Unpaid badges |
| C-09 | An exchange sale cannot be cancelled and no alternative is offered | It is reversed by returning its device, for Cash up to what was collected on it including exchange credit; the screen says so | Q-03 | Safer behaviour | A replacement sale made in an exchange cannot be cancelled. To undo it, return its phone. The screen now explains this |
| C-10 | Write-offs and below-cost supplier refunds have no effect on profit | Reported as stock losses | Q-04 | New in reports | Written-off phones, and supplier refunds below cost, are shown as "Stock losses" in the Gross Profit report |
| C-11 | The same supplier bill number can be entered twice | Unique per supplier | Q-11 | Stricter rule | The same bill number cannot be entered twice for one supplier |
| C-12 | Custom attributes can be added in settings but are used nowhere | Removed | Q-12 | Removed leftover | The option to add your own attribute names in Settings is removed. It did nothing |
| C-13 | The Dashboard low-stock list includes inactive models | Only active models are listed | — | New in reports | The low-stock list shows only active models |
| C-14 | Sales and cancellations are always dated today, while purchases, returns and adjustments can be backdated without a role limit | One rule: sales and cancellations are always today; only the Owner may backdate other transactions, and never before the device's latest event. Staff with purchase entry can therefore no longer backdate a purchase | — | Stricter rule | Only the Owner can enter a past date on a purchase, return or stock action. Staff always use today's date |
| C-15 | The "Daily Payment Summary" is a flat list with no per-day totals | The report adds per-day totals above the list | — | New in reports | The Daily Payment Summary shows a total for each day above the list |
| C-16 | A sale cancellation row in the Sales report shows the original payment method instead of the refund method | No longer applies: reports have no payment-method column (C-23) | — | No longer applies |  |
| C-17 | Typed product matching in purchase entry ignores region, so two variants differing only by region are ambiguous | The purchase form shows a region field when more than one variant matches | — | Safer behaviour | If two products differ only by region, the purchase form asks which region |
| C-18 | "Units sold" on a model counts devices whose status is currently Sold | Counts sale lines that are not returned or cancelled | — | New in reports | "Units sold" on a model counts the sales made, not the phones currently marked Sold |
| C-19 | The Dashboard chart always shows the last 7 days, whatever period is selected | The chart follows the selected period | — | New in reports | The dashboard chart follows the period you select. The demo always showed 7 days |
| C-20 | Report totals are re-added from rounded display values | Totals are summed exactly in poisha | — | New in reports | Report totals are added up exactly, to the poisha |
| C-21 | Setting the next invoice number to one already used is accepted, and the next sale then fails | The settings change is refused immediately | — | Safer behaviour | If the next invoice number is set to one already used, Settings refuses it at once. In the demo the next sale failed instead |
| C-22 | Stock verification results are shown but never saved | A verification session can be saved, reopened and printed | Q-17 | New in reports | A stock check can be saved and printed. The demo did not keep it |
| C-23 | A sale can be paid by Cash, Bank transfer or Mobile wallet, and refunds ask for a method | Every sale, purchase and refund is Cash. No method choice, no bank or wallet details (D-15) | — | Stricter rule | The demo let a sale be paid by Cash, Bank transfer or Mobile wallet. The system will record Cash only, for sales, purchases and refunds |
| C-24 | An exchange is a full refund of the returned phone followed by a separate, fully paid sale | One exchange command. The return value is set against the replacement sale as exchange credit and only the difference is paid in Cash (D-19) | Q-03 | Safer behaviour | An exchange is done in one step and the customer pays only the difference. The demo refunded the old phone in full and then took full payment for the new one |
| C-25 | A returned phone always becomes Quarantined | The Owner records the phone's condition; a phone in good condition may go straight back to stock, otherwise it is held for inspection | Q-02 | Safer behaviour | When a phone comes back, the Owner records its condition. A phone in good condition can go straight back to stock; otherwise it is held for inspection. The demo always held it |
| C-26 | On New sale a phone is chosen only through the Brand, Model, ROM, RAM, Colour and IMEI lists | A "Scan IMEI" field also adds a phone to the sale by scanning it | Q-19 | Safer behaviour | On New sale you can scan a phone's IMEI to add it, as well as choosing it from the lists |
| C-27 | On New purchase each phone box is opened with "Add phone" and its IMEI is typed | A "Scan IMEI" field: each scan opens a new phone box with that IMEI stored in it. "Same as phone above" copies the other details. "Add phone" and typing remain (D-22) | Q-19 | Safer behaviour | On New purchase each scan of an IMEI opens a new phone box with the IMEI already in it. A "Same as phone above" button copies the other details |
| C-28 | Staff with purchase permission can open every purchase | They see only purchases they entered themselves | — | Stricter rule | Staff who enter purchases see only their own purchases, not those entered by others |
| C-29 | Staff can export the customer list, the device list and their purchases to a file | Only the Owner can export anything | Q-23 | Stricter rule | Only the Owner can save lists to a file (customers, phones, purchases, sales, reports). Staff still see and search them on screen |
| C-30 | Staff can sell at any price | The Owner sets how far below target price staff may sell; a lower price needs the Owner to approve that sale with their password and code | Q-06 | Stricter rule | The Owner sets a limit on how far below the target price staff may sell. To go lower, the Owner approves that sale on the spot |
| C-31 | Anyone picks an account to sign in; one session lasts as long as the browser | Owners sign in with a password and an authenticator code, are signed out after 30 idle minutes, and re-enter the password before refunds, stock actions, exports and settings | — | Safer behaviour | The Owner signs in with a password and a 6-digit code from a phone app, is signed out after 30 minutes without use, and is asked for the password again before refunds, stock changes, exports and settings |
| C-32 | The invoice preview can be printed like an invoice | The preview carries a "NOT SAVED · NOT A RECEIPT" watermark and cannot be printed or saved | — | Safer behaviour | The invoice preview is marked "not a receipt" and cannot be printed. Only a saved sale gives a printable invoice |
| C-33 | Two suppliers may have the same name if their mobiles differ | A supplier name is unique, ignoring case and spacing | — | Stricter rule | Two suppliers cannot have the same name. If two really share a name, add the area or owner's name to tell them apart |
| C-34 | A return, once saved, cannot be undone | The Owner can void a return on the day it was entered, before anything else happens to the phone, and enter it again | — | Safer behaviour | If a return was entered wrongly (for example the wrong amount), the Owner can undo it the same day and enter it again. After that day it cannot be undone |
| C-35 | A saved purchase or supplier return cannot be undone | The Owner can void either on the day it was entered and enter it again | — | Safer behaviour | If a purchase or a return to a supplier was entered wrongly (for example a wrong price), the Owner can undo it the same day and enter it again |
| C-36 | A phone's IMEI and model cannot be changed after the purchase is saved | The Owner can correct the IMEI or the model of a phone that has never been sold | — | Safer behaviour | If a phone's IMEI or model was typed wrongly, the Owner can correct it as long as the phone has not been sold |
| C-37 | A phone's target price is fixed when it is purchased | The Owner can change the target price of unsold phones, one phone or a whole model variant at once | — | Safer behaviour | The Owner can change the target price of phones in stock when prices change. Phones already sold are not affected |
| C-38 | (No demo equivalent: the demo started with empty stock) | An opening-stock import can be undone while untouched, and the cost or supplier of an opening-stock phone not yet sold can be corrected | Q-13 | Safer behaviour | If the opening stock file was loaded with mistakes, it can be undone and loaded again before those phones are sold, and the cost of a single phone can be corrected until it is sold |
| C-39 | The suggestion lists for ROM, RAM, colour and region add the values of every variant, also of one that is switched off | Only the values of active variants are added to the settings lists. A value used only on switched-off variants is not suggested; it can still be typed, and the Owner can put it in the settings list | — | Safer behaviour | The lists that suggest ROM, RAM, colour and region no longer show a value that is used only on switched-off products, for example one typed wrongly. Any value can still be typed |

## Part D. Project owner decisions still open

These are not questions for the client. They belong to the project owner and are needed by the milestone shown.

| # | Decision | Why it matters | Needed by | Status |
|---|---|---|---|---|
| O-01 | Hosting provider and region for the application server | Cost, latency from Dhaka, and where the client's data is kept | End of M0 (staging must exist) | Open |
| O-02 | Managed PostgreSQL provider that offers a cluster of one primary and two standbys (one synchronous) with automatic switch-over, and point-in-time recovery. Also to confirm with the provider: a commit waits for a standby; what happens to writes when no standby is reachable; the connection limit; whether a database can be created with the built-in `C.UTF-8` locale (document 11 §3.1) | Decision D-20 and the targets in document 04 depend on it. Not every provider or plan offers two standbys | End of M0 | Open |
| O-03 | Object storage provider for files, and a second account for backups | The backup design needs two separate accounts | End of M0 for files; M7 for backups | Open |
| O-04 | Error tracking and uptime monitoring services | Alerts in document 11 need them | M7 | Open |
| O-05 | Monthly running cost estimate, given O-01 to O-04. The three-node database is about three times the cost of a single one | The client must agree to pay it (Q-21) | Before the sign-off sheet is sent, if possible | Open |
| O-06 | Commercial terms with the client: price, payment schedule, warranty length, maintenance after warranty, ownership of the source code and accounts | None of this is in any document. Q-30 covers only the operational half | Before M1 | Open |
| O-07 | Who signs the documentation gates P0 to P6 (document 13 §2) when one person holds every role | A gate signed by its own author is weak. The client signs P1, P5 and P6; the owner signs P2 to P4 and records the date | Now | Open |
| O-08 | One end-to-end read of documents 04, 09, 10, 11, 12, 13 and ADR-0001 to 0017 by the owner | They were drafted in parallel and corrected where conflicts surfaced, but have not been read through by one person | Before M1 | Open |
| O-09 | Check with the client (and their accountant or adviser) whether keeping customer data on servers outside Bangladesh, and keeping invoices permanently, meets their legal obligations | Nobody has checked. This document does not assert what the law requires | Before the hosting region is chosen (O-01) | Open |
| O-10 | Name the holder and break-glass holder of every account in document 11 §13, switch on multi-factor sign-in for each, and record them in the private operations notebook. Also name a second person who holds written instructions for the Owner recovery tool: today only the developer can run it, so if no Owner can sign in and the developer cannot be reached, nobody can refund or return until one of them can | Whoever holds these accounts controls the system | Before staging is built | Open |
| O-11 | Switch on GitHub secret-scanning push protection and branch protection for `v2` and `main` | They cannot be set from a commit | Now | Open |
| O-12 | Arrange the external security test before go-live (who, when, cost) | The developer cannot test their own work adversarially | Before M7 | Open |
