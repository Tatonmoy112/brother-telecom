# Edge-case and worst-case review, 2026-11-30

**What this is.** The earlier reviews read the documents for contradictions. This one walks concrete "what if" scenarios through the design, one area at a time: two things at once, a mistake that has to be undone, a date at the edge, a number at its limit, a failure half-way. It is done in seven stages; each stage is reviewed, reported to the owner, and applied before the next one starts. This file gains one section per stage.

**Limit.** Nothing has run against a database. A scenario walked on paper finds faults in the design, not in an implementation. Every finding has a named test so the build proves it.

Types: **DEFECT** cannot work as written; **CONTRA** documents disagreed; **GAP** not specified.

| Stage | Area | Status |
|---|---|---|
| 1 | Sales, returns, exchange, cancellation, payments | Applied |
| 2 | Purchases, stock actions, stock verification, catalog and party records | Not started |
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
