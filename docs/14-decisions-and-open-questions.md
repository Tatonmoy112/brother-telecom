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

Current count: 30 questions, 30 Open (9 Critical, 15 High, 6 Normal).

## Part A. Open questions for the client

### Policy and money

| Q | Priority | Question | Why it matters | Default in use | Affects | Status | Decision | Decided on | Approved by | Cost or time impact |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-01 | Critical | Should invoices show VAT or any tax? Is a BIN or Mushak invoice format required? | The demo computes no tax. Adding it later changes invoice totals, reports and the invoice layout | No tax in v1. Invoice layout as the demo | 01, 03, 06 | Open | | | | |
| Q-02 | Critical | Is there a time limit for customer returns? May staff process returns, or only the Owner? | The demo enforces no window and allows only the Owner | No enforced window; Owner only | 01, 03, 09 | Open | | | | |
| Q-03 | Critical | In an exchange, how is a price difference settled? Can a replacement sale be cancelled? | The demo refunds the return and takes full payment for the replacement as two separate movements. A replacement sale cannot be cancelled | Same as the demo. A replacement sale is reversed only by returning its device | 03, 08 | Open | | | | |
| Q-04 | Critical | Should written-off phones and supplier refunds below cost appear as losses in profit reporting? | In the demo they have no effect on any report, so profit is overstated | Yes: a separate "Stock losses" figure in the Gross Profit report. Gross profit on sales is unchanged | 03, 06 | Open | | | | |
| Q-05 | Critical | When a returned phone is refunded for less than the customer paid, how is the kept amount reported? | The demo leaves it as profit with zero cost | The return reverses the line's revenue and cost in full; the kept amount is reported as "Return fees retained" | 03 | Open | | | | |
| Q-06 | High | What is the target price: a minimum the staff may not go below, or guidance? | The demo does not compare selling price with target price or cost | Guidance only. Staff see it. The Sales report flags sales below target for the Owner | 02, 03 | Open | | | | |
| Q-07 | High | For Bank transfer and Mobile wallet, should the provider and transaction ID be recorded? | The demo captures nothing on a sale but marks these fields required on refunds | Optional on sales and on refunds; never required | 03, 07 | Open | | | | |
| Q-24 | Normal | May the Owner edit or void a purchase entered by mistake? | The demo allows no edit; mistakes are corrected by supplier return or write-off | No edit. Same as the demo | 03, 08 | Open | | | | |

### Data captured

| Q | Priority | Question | Why it matters | Default in use | Affects | Status | Decision | Decided on | Approved by | Cost or time impact |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-08 | High | Which fields are required for a customer, a supplier and a variant? | Demo forms and demo rules disagree: contact forms make mobile and address optional but a sale or purchase requires them; the variant form requires region but purchase entry requires RAM instead | Customer and supplier: name, mobile, address always required. Variant: ROM, RAM, colour required; region optional | 03, 06 | Open | | | | |
| Q-09 | High | Should the purchase form capture IMEI 2, serial number, condition and warranty? | The demo's purchase form captures none of them | IMEI 2 optional on the form. Condition fixed to "New". Serial not captured | 02, 03, 06 | Open | | | | |
| Q-10 | High | Is warranty a period per phone, or only the text printed on the invoice? | The demo prints shop-wide warranty text only | Shop-wide warranty text from settings, copied onto each sale | 03, 06 | Open | | | | |
| Q-11 | High | Must a supplier's bill number be unique? | The demo allows the same bill to be entered twice | Unique per supplier | 03, 06 | Open | | | | |
| Q-12 | Normal | Are attribute lists needed beyond ROM, RAM, colour and region? | The demo lets the Owner add custom attribute names but nothing uses them | No. The custom-attribute setting is dropped | 02, 06 | Open | | | | |
| Q-17 | Normal | Should stock-verification results be saved with a discrepancy report? Does the shop buy used phones or accept trade-ins? | The demo's verification saves nothing, and every phone is "New" | Verification sessions are saved. No used phones or trade-ins in v1 | 02, 03, 06 | Open | | | | |
| Q-23 | Normal | May staff see target price, and all customers or only their own? | The demo shows staff the target price and every customer, but only their own invoices | Same as the demo | 09 | Open | | | | |

### Go-live

| Q | Priority | Question | Why it matters | Default in use | Affects | Status | Decision | Decided on | Approved by | Cost or time impact |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-13 | Critical | Is existing stock loaded at go-live, and what data exists for it (IMEI, supplier, cost)? | Determines the import tool and the first-day stock value | Yes, by Excel template, recorded as one "opening stock" purchase per supplier | 12 | Open | | | | |
| Q-14 | Critical | Are past sales or the existing customer list imported? | Past sales would need invoice history rules | No past sales. Customer list optional, by CSV | 12 | Open | | | | |
| Q-15 | Critical | What invoice prefix and starting number apply at go-live? | Invoice numbers must not clash with paper or earlier invoices | Client supplies; otherwise `BT-01001` as the demo | 12 | Open | | | | |

### Operation

| Q | Priority | Question | Why it matters | Default in use | Affects | Status | Decision | Decided on | Approved by | Cost or time impact |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-16 | High | How many people use the system, and do they share a computer? | Sets account limits and session timeout | Up to 10 named accounts, no shared logins, 12-hour idle timeout | 04, 09 | Open | | | | |
| Q-18 | High | Which printers are used: A4 only, or thermal receipt printers too? | A thermal layout is extra work | A4 and PDF only, as the demo | 02, 04 | Open | | | | |
| Q-19 | High | Must the system work without internet? | Offline operation changes the whole architecture | No. Online only, with a clear "connection lost" state and safe retry | 04, 05 | Open | | | | |
| Q-20 | High | How much data loss and downtime is acceptable, how long are backups kept, and who is alerted? | Sets backup frequency and hosting cost | Lose at most 15 minutes of data; restore within 4 hours; 30-day backups; alerts to Owner and developer | 04, 11 | Open | | | | |
| Q-21 | High | Who owns the hosting account and domain, and what is the monthly budget? | Determines hosting choices | Client-owned accounts; one small server plus managed database | 11 | Open | | | | |
| Q-22 | Normal | Is the interface English only? | Bangla would need translation of every screen and invoice | English only, as the demo | 02, 04 | Open | | | | |

### Raised by the design review of 2026-11-30

| Q | Priority | Question | Why it matters | Default in use | Affects | Status | Decision | Decided on | Approved by | Cost or time impact |
|---|---|---|---|---|---|---|---|---|---|---|
| Q-25 | Critical | For phones already in stock at go-live, what if the original supplier or the cost is not known? | Opening stock is loaded with each phone's real cost and supplier. A made-up cost would make profit figures wrong for as long as the phone is in stock | Cost is required for every phone (the Owner's best documented figure). Supplier may be left empty; such a phone cannot be returned to a supplier through the system | 03, 06, 12 | Open | | | | |
| Q-26 | High | When a customer asks for their personal details to be removed, what must happen, and how long must invoices be kept? | Invoices must stay reprintable, so the invoice copy of the customer's details cannot be removed without changing the invoice | The customer record is redacted (address, email and notes cleared, record made inactive). Issued invoices, audit history and existing backups keep their copies | 03, 06, 09 | Open | | | | |
| Q-27 | Normal | When a phone is returned, may either of its IMEIs be used to confirm it is the right phone? | Staff may read IMEI 2 from a dual-SIM phone | Yes, either recorded IMEI is accepted, and the system records which one was used | 03, 06, 08 | Open | | | | |
| Q-28 | High | Can two customers share one mobile number (for example family members)? | The system identifies a customer by mobile number. Allowing sharing changes how a customer is found at the counter | No. One customer per mobile number | 03, 06 | Open | | | | |
| Q-29 | High | After an internet or system outage, may the Owner enter the sales that were written on paper, with the date they really happened? | Sales are otherwise always dated today, so paper sales from yesterday could not be recorded correctly | Yes. Owner only, up to 7 days back, with the paper invoice number and a reason, recorded in the audit history | 03, 07, 08, 11 | Open | | | | |
| Q-30 | High | After go-live, who owns the hosting and domain accounts, who receives alerts, who checks backups, who handles incidents, and what are the warranty and support terms? | Without named owners, a failure at night has nobody responsible | Client owns the accounts and pays hosting; the developer receives alerts and handles incidents during an agreed warranty period; terms are written into the contract | 11, 13 | Open | | | | |

## Part B. Confirmed decisions

| # | Decision | Source | Date |
|---|---|---|---|
| D-01 | The workflow in the demo at commit `15b56a7` is the confirmed baseline | Client confirmation of demo | 2026-11-29 |
| D-02 | Every purchase is paid in full, in Cash, at entry. No purchase discount or extra costs | Client requirements update (commit `b3c3323`) | 2026-11-28 |
| D-03 | Every sale is paid in full at confirmation by Cash, Bank transfer or Mobile wallet. No credit sales, no later collections | Commit `b3c3323` | 2026-11-28 |
| D-04 | Every sale needs a registered customer with name, mobile and address. No walk-in sales | Commit `b3c3323` | 2026-11-28 |
| D-05 | Purchase entry is one row per phone: Brand, Model, ROM, RAM, Colour, IMEI, Purchase rate, Target price | Commit `b3c3323` | 2026-11-28 |
| D-06 | Target price belongs to the individual phone, not the variant | Commit `b3c3323` | 2026-11-28 |
| D-07 | A sale has one discount amount for the whole invoice, split across lines in proportion to price | Commit `b3c3323` | 2026-11-28 |
| D-08 | Customer Dues and Supplier Dues reports, supplier payments, advances and opening balances are removed | Commit `b3c3323` | 2026-11-28 |
| D-09 | Production stack: Next.js + NestJS + PostgreSQL | Project owner | 2026-11-29 |
| D-10 | V1 covers the confirmed scope only; the design stays ready for the deferred features | Project owner | 2026-11-29 |
| D-11 | Single shop only | Project owner | 2026-11-29 |
| D-12 | Documents are Markdown under `docs/` in this repository | Project owner | 2026-11-29 |

## Part C. Demo contradictions and how production resolves them

These are places where the demo behaves inconsistently. Production follows the "Resolution" column. Each is specified in detail in [03-srs.md](03-srs.md).

| # | Demo behaviour | Resolution | Question |
|---|---|---|---|
| C-01 | Customer and supplier forms allow a missing mobile or address, but sale and purchase reject such contacts | Name, mobile and address are required everywhere | Q-08 |
| C-02 | Variant form requires region and not RAM; purchase entry requires RAM and never asks region | ROM, RAM and colour required everywhere; region optional | Q-08 |
| C-03 | Non-cash sales record no payment details, but refunds mark provider and transaction ID as required | Optional in both places | Q-07 |
| C-04 | Cash can be disabled for sales, but purchases and refunds always allow it | Cash cannot be disabled. Bank transfer and Mobile wallet can be | — |
| C-05 | Supplier duplicate warning compares phone numbers without normalising them | Normalised mobile is unique per supplier and per customer, enforced by the database | — |
| C-06 | Device IDs and invoice numbers both start with `BT-` | Devices use `DEV-`, invoices use the configured prefix | — |
| C-07 | Audit entries are stamped with today's date, have no time, and are erased by "Reset workspace" | Audit entries carry a timestamp and before/after values and can never be changed or erased. No reset in production | — |
| C-08 | "Walk-in customer" text, the customer payment receipt page and Paid / Partially Paid / Unpaid badges remain from the removed credit features | Removed from v1 screens | — |
| C-09 | An exchange sale cannot be cancelled and no alternative is offered | It is reversed by returning its device; the screen says so | Q-03 |
| C-10 | Write-offs and below-cost supplier refunds have no effect on profit | Reported as stock losses | Q-04 |
| C-11 | The same supplier bill number can be entered twice | Unique per supplier | Q-11 |
| C-12 | Custom attributes can be added in settings but are used nowhere | Removed | Q-12 |
| C-13 | The Dashboard low-stock list includes inactive models | Only active models are listed | — |
| C-14 | Sales and cancellations are always dated today, while purchases, returns and adjustments can be backdated without a role limit | One rule: sales and cancellations are always today; only the Owner may backdate other transactions, and never before the device's latest event. Staff with purchase entry can therefore no longer backdate a purchase | — |
| C-15 | The "Daily Payment Summary" is a flat list with no per-day totals | The report adds per-day and per-method totals above the list | — |
| C-16 | A sale cancellation row in the Sales report shows the original payment method instead of the refund method | Shows the refund method | — |
| C-17 | Typed product matching in purchase entry ignores region, so two variants differing only by region are ambiguous | The purchase form shows a region field when more than one variant matches | — |
