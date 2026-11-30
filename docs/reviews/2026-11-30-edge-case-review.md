# Edge-case and worst-case review, 2026-11-30

**What this is.** The earlier reviews read the documents for contradictions. This one walks concrete "what if" scenarios through the design, one area at a time: two things at once, a mistake that has to be undone, a date at the edge, a number at its limit, a failure half-way. It is done in seven stages; each stage is reviewed, reported to the owner, and applied before the next one starts. This file gains one section per stage.

**Limit.** Nothing has run against a database. A scenario walked on paper finds faults in the design, not in an implementation. Every finding has a named test so the build proves it.

Types: **DEFECT** cannot work as written; **CONTRA** documents disagreed; **GAP** not specified.

| Stage | Area | Status |
|---|---|---|
| 1 | Sales, returns, exchange, cancellation, payments | Applied |
| 2 | Purchases, stock actions, stock verification, catalog and party records | Applied |
| 3 | Sign-in, second factor, step-up, approvals, permissions | Not started |
| 4 | Imports, opening stock, cutover day, outage trading, restore | Not started |
| 5 | Database behaviour under failure | Not started |
| 6 | API contract, screens and reports | Not started |
| 7 | Readiness to build | Not started |

## Stage 1: sales, returns, exchange, cancellation, payments

**Scenarios walked.** Single and multi-line sales with a discount; a staff sale with and without approval; an outage sale; a refund return; the three exchange cases, an exchange of an exchanged phone, and a return of a replacement phone; cancellation; each pair of these at the same moment; every date at its edge; the largest and smallest amounts.

**Result.** 3 High, 5 Medium, 3 Low. Three of them (E1-02, E1-03, E1-04) were introduced by the database review earlier the same day.

| ID | Severity | Type | Finding | Fix | Where |
|---|---|---|---|---|---|
| E1-01 | High | GAP | A return could not be undone. A mistyped return value stayed in the cash figures permanently; a wrong sale could be cancelled, a wrong return could not | The Owner can void a return on the day it was entered, before anything else happens to the phone; an exchange is voided as a whole (decision D-29, demo difference C-34) | 03 §4, §10.4, §11.4, §13; 06 §4.7, §4.8, §5, §7, §8.1, R-16; 07 API-RET-05; 08 §3.7; 09 §2.6, §3; TC-RET-19 to 22 |
| E1-02 | High | DEFECT | Invoice number 100000 would have failed: the check formatted the number with a fixed width of 5, which cuts a six-digit number | Five digits is a minimum width, in the check and in the formatter | 06 §4.2, §4.7; 08 §1.2; TC-SAL-29 |
| E1-03 | High | DEFECT | The per-line money ceiling in the database was 100 times the rule (FR-GEN-018) | 1,000,000,000 poisha | 06 §2 |
| E1-04 | Medium | CONTRA | "Insert, or use the row that is already there" was written for customers and suppliers as well. The SRS requires the opposite: a new customer or supplier whose mobile already exists is refused, never attached to another record | The rule covers brand, model and variant only | 06 §7; 08 §1.2; TC-SAL-31 |
| E1-05 | Medium | GAP | An outage sale could become impossible to enter: once anything was recorded on the phone after the paper sale, the paper date was refused for ever. Nothing said what to do after 7 days either | The Owner gives the paper date; the system uses it when it can and otherwise the earliest allowed date, keeping the paper date on the record | 03 FR-SAL-027, 028; 06 `sales.paper_date`; 07 §3; 08 §3.1; 11 §11.3, §11.4; TC-SAL-30 |
| E1-06 | Medium | GAP | An Owner approving two sales inside 30 seconds was counted as a failed sign-in, and five of those would have shut the Owner out of that computer for 15 minutes | A correct code that was already used answers `CODE_ALREADY_USED` and is not counted | 03 §15; 08 §6.1; TC-SAL-32 |
| E1-07 | Medium | GAP | After an exchange the original invoice still read "Paid 100, Refunded 0" | Its payment history shows "Exchange credit to invoice {number}" | 03 FR-SAL-020 |
| E1-08 | Medium | DEFECT | Two kinds of timeout close the connection, and the retry rule treated every closed connection as retryable, so a sale that had timed out would have been run again | Timeouts are never retried | 06 §7.1; 08 §1.2, §1.5; TC-DB-11 |
| E1-09 | Low | GAP | A redacted or inactive customer can be refunded but not exchanged, and nothing said so | Stated; the dialog offers Refund only | 03 FR-RET-006; TC-RET-24 |
| E1-10 | Low | GAP | A very small price beside a large one can make a line amount zero; handled but untested | Test added | TC-RET-23 |
| E1-11 | Low | GAP | A backdated return or an outage sale changes the cash total of a day already counted, and the Owner was not told | The Daily Payment Summary marks entries made later than their date, and voided pairs | 03 FR-RPT-011; TC-RPT-11 |

**Walked again after the fixes.**

| Scenario | Result |
|---|---|
| Sale 100 returned for a 90 refund, then voided | Return left out of revenue; refund 90 and reversal 90 on the same date; collected 100; net revenue 100; due 0; phone Sold; line open |
| Exchange, value 90, replacement 120 (customer pays 30), then voided | Original: credit out not counted, collected 100, due 0. Replacement: cancelled, receipt 30 and refund 30, credit in not counted, collected 0, net revenue 0, due 0. Replacement phones In Stock |
| Exchange, value 90, replacement 70 (shop pays 20), then voided | Original: refund 20 and reversal 20, collected 100, due 0. Replacement: cancelled, no Cash, due 0 |
| Exchange, value 90, replacement 90, then voided | No Cash either way; both due 0 |
| Void attempted after the returned phone was released and sold again | Refused: the phone's latest event is no longer the return's |
| Void of an exchange while the replacement phone is being returned | Both lock the replacement sale first; one succeeds, the other is refused |
| Invoice counter at 99999, two more sales | `BT-99999`, `BT-100000`; both satisfy the check |
| Two sales with a new customer on one mobile at once | The unique index refuses the second with `CUSTOMER_MOBILE_EXISTS` |
| Outage sale on paper 10 days ago | Accepted, dated 7 days ago, paper date kept |
| Outage sale on a phone written off and recovered since | Accepted, dated with the latest event, paper date kept |

**Checked and sound.** No pair of commands can sell a phone twice or return a line twice. Refund limits hold after any sequence of exchanges, including an exchange of an exchanged phone (nothing is due on any of the three sales). Cancellation and return of the same sale cannot both succeed. An approval cannot be reused or moved to another sale. Invoice numbers stay gapless through every failure path. The discount split never exceeds a line's price.

## Stage 2: purchases, stock actions, stock verification, catalog and party records

**Scenarios walked.** A mistyped IMEI, cost, supplier and model after a purchase is saved; a supplier return entered by mistake; a model whose price has fallen; a phone bought with one IMEI recorded; a stock count while the shop is open; editing and deactivating catalog and party records that are in use; a 200-phone purchase; two purchases at once.

**Result.** 3 High, 4 Medium, 2 Low. The three High findings share one cause: the design had no way to correct anything about a phone once its purchase was saved.

| ID | Severity | Type | Finding | Fix | Where |
|---|---|---|---|---|---|
| E2-01 | High | GAP | A saved purchase could never be corrected. A mistyped IMEI meant the phone could not be found by scanning and its customer return would be refused; the phone could not be entered again because the number was taken | The Owner can void a purchase on the day it was entered, and can correct the IMEI, IMEI 2 or variant of a phone that has never been sold (decision D-30, differences C-35, C-36) | 03 §4, §7.4, §8.3; 06 §4.5, §4.6, §4.8, §7, §8.1, R-17; 07 API-PUR-06, API-INV-17; 08 §2.3, §4.4; 09; TC-PUR-23, 24, 26, 27; TC-INV-14, 15 |
| E2-02 | High | GAP | A supplier return entered by mistake was permanent and recorded a Cash refund that never happened | Same-day void by the Owner (D-30, C-35) | 03 §7.4; 06 §4.6; 07 API-PUR-07; 08 §2.4; TC-PUR-25 |
| E2-03 | High | GAP | Target price was fixed at purchase. As prices fall, more and more ordinary staff sales would have needed the Owner's approval | The Owner can change the target price of one unsold phone or of all unsold phones of a variant (D-31, C-37) | 03 §8.4; 06 §4.5, §8.1; 07 API-INV-18, API-CAT-11; 08 §4.5; TC-INV-16, 17 |
| E2-04 | Medium | DEFECT | Because IMEI rows are never deleted, a voided purchase would have kept its IMEIs taken | IMEI rows carry `released_at`; uniqueness covers rows in force only | 06 §4.5 |
| E2-05 | Medium | GAP | A stock count while trading gave false alarms: a phone scanned and then sold showed as unexpected, a phone bought during the count as missing | Phones with any event after the count started are listed as "Changed during the count" | 03 FR-INV-020; 06 §4.5; 08 §4.2; TC-INV-18 |
| E2-06 | Medium | GAP | Editing a variant silently renamed every phone under it, sold or not | Step-up, and the dialog states how many phones are affected | 03 FR-CAT-008; 08 §5; TC-INV-19 |
| E2-07 | Medium | GAP | The scanned list of a verification had no size limit | 20,000 per session | 03 FR-INV-019; 06 §4.5; 08 §4.2 |
| E2-08 | Low | GAP | A second IMEI could not be added later, so a return verified by it would fail | Covered by the correction of E2-01 | 03 §8.3 |
| E2-09 | Low | GAP | Duplicate catalog entries cannot be merged | Not built. The variant correction moves phones to the right entry and the duplicate is deactivated | 03 §8.3 |

Also changed: `purchase_lines.variant_id` is removed (it was a copy that a correction would have made wrong), and the three reversal payment kinds are named alike (`customer_refund_reversal`, `purchase_payment_reversal`, `supplier_refund_reversal`).

**Walked again after the fixes.**

| Scenario | Result |
|---|---|
| Three-phone purchase of 300 voided the same day, then entered again | Purchase total counts as 0; payment 300 and reversal 300 on the purchase date; phones Voided; IMEIs released; second entry accepted with the same bill number and IMEIs; due 0 on both |
| Void attempted the next day, or after one phone was sold or quarantined | Refused: not entered today, or a phone's version is no longer 1 |
| Supplier return of a 100 phone for 80, voided | Refund 80 and reversal 80; loss of 20 withdrawn; phone back to its former status; purchase due 0 |
| IMEI corrected on an unsold phone | Old row released, new row in force; a scan of the old number finds nothing; the old number can be recorded on another phone |
| Correction attempted on a phone that was sold and returned | Refused: a sale line exists for it |
| Variant price changed while one of its phones is being sold | Both lock that phone. Sale first: it keeps the old target price and the phone, now Sold, is skipped by the change. Change first: the sale reads the new price |
| Stock count started at 10:00, phone scanned at 10:05 and sold at 10:30, count closed at 11:00 | Listed as changed during the count; missing and unexpected counts unaffected |

**Not changed, for the owner to raise with the client if wanted.** A phone whose IMEI fails the check digit cannot be recorded at all (the demo behaves the same). Two customers who share one mobile number cannot both exist. A supplier swapping a faulty phone for another is recorded as a return plus a new purchase.

**Checked and sound.** Two purchases with the same IMEI at once: exactly one succeeds. A purchase that fails on its last line saves nothing, including records created inline. Deactivating a supplier, brand, model or variant never blocks selling stock that already exists. Stock actions and supplier returns on the same phone at once cannot both succeed out of order.
