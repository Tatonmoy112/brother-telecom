# Edge-case and worst-case review, 2026-11-30

**What this is.** The earlier reviews read the documents for contradictions. This one walks concrete "what if" scenarios through the design, one area at a time: two things at once, a mistake that has to be undone, a date at the edge, a number at its limit, a failure half-way. It is done in seven stages; each stage is reviewed, reported to the owner, and applied before the next one starts. This file gains one section per stage.

**Limit.** Nothing has run against a database. A scenario walked on paper finds faults in the design, not in an implementation. Every finding has a named test so the build proves it.

Types: **DEFECT** cannot work as written; **CONTRA** documents disagreed; **GAP** not specified.

| Stage | Area | Status |
|---|---|---|
| 1 | Sales, returns, exchange, cancellation, payments | Applied |
| 2 | Purchases, stock actions, stock verification, catalog and party records | Applied |
| 3 | Sign-in, second factor, step-up, approvals, permissions | Applied |
| 4 | Imports, opening stock, cutover day, outage trading, restore | Applied |
| 5 | Database behaviour under failure | Applied |
| 6 | API contract, screens and reports | Applied |
| 7 | Readiness to build | Applied |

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
| E2-03 | High | GAP | Target price was fixed at purchase. As prices fall, more and more ordinary staff sales would have needed the Owner's approval | The Owner can change the target price of one unsold phone or of all unsold phones of a variant (D-31, C-37) | 03 §8.4; 06 §4.5, §8.1; 07 API-INV-18, API-INV-19 (moved from the catalog module to inventory in stage 6); 08 §4.5; TC-INV-16, 17 |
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

## Stage 3: sign-in, second factor, password re-entry, approvals, permissions

**Scenarios walked.** The whole shop signing in at opening time; a staff member abusing the approval dialog; an Owner mistyping at re-entry; an Owner who re-enters the password and walks away; a new phone; a lost phone; the yearly secret rotation; a server clock that drifts; a session that expires in the middle of a long form; an approver deactivated while an approval is waiting; two Owners changing each other at once.

**Result.** 4 High, 5 Medium, 2 Low. No owner decision was needed.

| ID | Severity | Type | Finding | Fix | Where |
|---|---|---|---|---|---|
| E3-01 | High | DEFECT | Staff could shut the Owner out: five wrong approvals naming the Owner counted as the Owner's failed sign-ins and refused the Owner on the shop's connection, repeatably | Failed approvals are counted against the seller; three block that seller for 15 minutes; the Owner is told | 03 FR-AUTH-022; 06 `login_attempts`; 08 §3.3a, §6.1; 09 §2.5, T-29; TC-AUTH-25 |
| E3-02 | High | DEFECT | The per-address limit counted successful sign-ins; a shop on one address would have been refused at opening time | Failed attempts only | 03 FR-AUTH-012; 08 §6.1; 09 §2.5; TC-AUTH-26 |
| E3-03 | High | DEFECT | Backup codes were hashed under the secret rotated every year and would have stopped working unnoticed | Hashed under a key derived from the authenticator key | 06 `user_backup_codes`; 08 §6.2b; 09 §2.3, §9; TC-AUTH-27 |
| E3-04 | High | GAP | A wrong server clock makes every authenticator code fail, and nothing required time sync or watched for drift | Time sync required; hourly clock check with alert and notice; go-live item | 06; 08 §9; 09 §2.3; 11 §9, §10; TC-AUTH-28 |
| E3-05 | Medium | GAP | Password re-entry covered user management for 10 minutes | User management asks for the password in every request | 03 FR-AUTH-023; 07; 08 §6.2a; 09 §2.6; TC-AUTH-29 |
| E3-06 | Medium | GAP | No stated way for an Owner to replace their own authenticator | Password plus a current code or a backup code | 03 FR-AUTH-024; 07 API-AUTH-14; 08 §6.2b; 09 §2.3; TC-AUTH-30 |
| E3-07 | Medium | GAP | Wrong passwords at re-entry counted as failed sign-ins, with no stated outcome | Counted per session; five end it | 03 FR-AUTH-025; 06 `sessions`; 08 §6.2a; 09 §2.5 |
| E3-08 | Medium | GAP | An approval stayed usable after its approver was deactivated | Re-checked when the sale is confirmed | 03 FR-SAL-035; 08 §3.3; 09 §3.6; TC-AUTH-31 |
| E3-09 | Medium | GAP | Nothing said a draft survives a session that expires | Sign-in over the form; same key on the repeat | 03 FR-AUTH-026; 05 B.7; 07; TC-AUTH-31 |
| E3-10 | Low | GAP | Whether a backup code can approve a sale | No | 03 FR-AUTH-015, FR-SAL-035; 08 §3.3a |
| E3-11 | Low | GAP | A new-address notice at every sign-in where addresses change daily | One line per day | 08 §6.2d; 09 §2.7 |

**Walked again after the fixes.**

| Scenario | Result |
|---|---|
| A seller sends four wrong approvals naming the Owner | Three rows with source approval; the fourth request is refused for that seller. The Owner's count of sign-in failures at that address is zero: sign-in, re-entry and an approval for another seller all work |
| Ten sign-ins in a minute from one address, six of them mistyped once | Six failed rows; limit is twenty failed; nobody refused |
| Session secret rotated; Owner signs in with password and an old backup code | Sessions and pending sign-ins gone; the backup code verifies, because its key did not change |
| Server clock two minutes fast | Codes rejected; backup code accepted; clock check raises the alert within the hour |
| Owner re-enters the password for a refund and leaves; someone tries to reset a staff password | The request has no password of its own and is refused |
| Owner replaces their authenticator with password only | Refused; with a backup code it is accepted and the old codes are replaced on confirmation |

**For the owner, not a design change.** If no Owner can sign in, only the developer can run the recovery tool. Owner item O-10 now asks for a second named person with written instructions.

**Checked and sound.** The last Owner cannot be removed, even by two simultaneous changes. Deactivating a user or changing a role takes effect on the next request. An approval cannot be moved to another sale or another seller. The session cookie's strict same-site rule does not break links into the application, because the page shell needs no cookie and every data request comes from the application's own page.

## Stage 4: imports, opening stock, cutover day, outage trading, restore

**Scenarios walked.** A stock file with a wrong cost found a week after go-live; a wrong file found an hour after import; twenty dry runs on cutover night; a supplier file saved by Excel with Bangla names; the same master file imported twice, and a corrected one; a customer returning a phone bought before go-live; phones delivered and sold during an outage; a restore to yesterday afternoon and the re-entry of what followed; a customer arriving with an invoice printed before that restore; loss of the whole provider account.

**Result.** 4 High, 5 Medium, 2 Low, and one risk accepted by the owner.

| ID | Severity | Type | Finding | Fix | Where |
|---|---|---|---|---|---|
| E4-01 | High | DEFECT | Opening stock could not be corrected after loading, and the migration document advised a write-off or a supplier return, which record a loss or a refund that never happened | The correction of a never-sold phone also covers cost and supplier when the phone is opening stock (decision D-32, difference C-38); the advice is replaced by a table of the right correction for each mistake | 03 FR-INV-025; 06 §4.5, §8.1; 07 API-MIG-05 and 08 §8.3 (moved to the imports module in stage 6); 12 §8; TC-INV-20 |
| E4-02 | High | GAP | Undoing a bad import needed a database restore of up to four hours, on cutover night | The Owner can undo an opening-stock batch while its phones are untouched (D-32, C-38) | 03 FR-MIG-013, 014; 06 §4.9, §7, R-17; 07 API-MIG-04; 08 §8.2; 12 §8; TC-MIG-10, 11 |
| E4-03 | High | DEFECT | The restore runbook took the list of lost entries "from the paper outage book", where system sales never were, and gave no order for re-entering them | The list is exported from the faulty instance; order: purchases, sales, returns, then stock actions and corrections | 11 §5.2 |
| E4-04 | High | GAP | After a restore, the number printed on a customer's invoice no longer found the sale entered again for it | Sales search and the start of a return match the paper invoice number too | 03 FR-SAL-024; 06 §4.7; TC-SAL-33 |
| E4-05 | Medium | GAP | Ten imports an hour would be reached on cutover night by repeated dry runs | Dry runs 60 an hour; real imports 10 | 09 §4; TC-MIG-14 |
| E4-06 | Medium | GAP | CSV encoding was unspecified; Excel's default corrupts Bangla names | UTF-8 required; anything else refused with instructions | 03 FR-MIG-016; 08 §8; 12 §2; TC-MIG-13 |
| E4-07 | Medium | CONTRA | A repeated master-data file was "reported as already present" in one document and refused in another; a row that differs from an existing record was undefined | Identical file refused; identical row skipped; conflicting row an error; never an overwrite | 03 FR-MIG-015; 08 §8; 12 §2; TC-MIG-12 |
| E4-08 | Medium | GAP | A return of a phone sold before go-live could not be recorded, and nothing said what to do | Paper refund; the phone re-enters through a one-row opening-stock file (D-32) | 12 §8.1 |
| E4-09 | Medium | GAP | Phones delivered during an outage and sold on paper cannot be entered as sales until their purchase exists | The after-outage steps start with the purchases | 11 §11.3 |
| E4-10 | Low | GAP | An IMEI that lost its leading zero in a spreadsheet got a generic error | The message says so | 08 §8; 12 §4.3 |
| E4-11 | Low | GAP | An outage sale records the Owner who typed it as the seller | Stated; the paper book keeps the real seller | 11 §11.4 |

**Accepted risk (RISK-21).** If the whole provider account is lost, recovery is from the nightly backup: up to one trading day of entries is gone with no list of them. The 15-minute recovery point covers every other failure. Accepted by the project owner; the mitigation on offer is a second dump at midday.

**Walked again after the fixes.**

| Scenario | Result |
|---|---|
| Three-phone opening batch undone, corrected file imported | First batch Voided, its phones Voided and IMEIs released; the second batch takes the same IMEIs; stock value equals the second file |
| Undo attempted after one phone of the batch was sold | Refused, naming one phone |
| Cost of an unsold opening-stock phone changed from 10,000 to 100,000 | Device cost and batch total both rise by 90,000; R-01 holds; a later sale snapshots the right cost |
| Same change attempted on a purchased phone | Refused: cost and supplier are accepted only for opening stock |
| Restore to 15:00, then re-entry | Purchases first, then sales as outage sales with their printed numbers, then returns; a customer's printed number finds the re-entered sale |
| Supplier file with one row identical to an existing supplier and one with the same mobile but another name | First skipped, second an error; nothing saved, nothing changed |
| Twelve dry runs of a stock file within an hour | All accepted |

**Checked and sound.** A real import that fails saves nothing, including suppliers and catalog items it would have created. Two imports cannot load the same IMEI. An opening-stock phone is never shown as a purchase or a payment. An outage sale can always be entered (Stage 1), including after a restore.

## Stage 5: database behaviour under failure

**Scenarios walked.** Every write added in stages 1 to 4 against the grants table; every new constraint against what PostgreSQL 17 can express; each pair of commands for lock order; the nightly dump on a grown database; a first deployment step by step with the rights each role really has; a switch-over in the middle of a sale; five exports at once; a worker that stops; a reconciliation failure that is real; a full disk; a restore and the internal number sequences.

**Result.** 3 High, 5 Medium, 2 Low. The three High findings were introduced by earlier passes of this same review and by the database review before it.

| ID | Severity | Type | Finding | Fix | Where |
|---|---|---|---|---|---|
| E5-01 | High | DEFECT | The nightly dump ran as the application role, whose 60-second transaction limit would have ended it once the database had grown | The dump and the digest query switch the limits off for their own session | 06 §7.1; 08 §9; 11 §5.1; ADR-0015; TC-DB-12 |
| E5-02 | High | DEFECT | The timeouts were to be set "by a migration", which the migration role has no right to do | The application sets them on its connections; the operator sets the role defaults | 06 §7.1, §8; 08 §1.2; 11 §3.1, §6.2; init SQL; TC-DB-13 |
| E5-03 | High | DEFECT | A cost correction (phone, then batch) and the undo of that batch (batch, then phones) could deadlock | The correction takes the batch row first | 06 §7; 08 §8.3; TC-DB-14 |
| E5-04 | Medium | GAP | Reports and exports could hold most of the API's ten connections and leave sales waiting | At most three snapshot reads at once | 06 §7.1; 08 §1.2; TC-DB-15 |
| E5-05 | Medium | GAP | A stopped worker raised no alert | `/api/health/jobs`, watched by the outside monitor | 07 §2; 11 §7; 04 NFR-OPS-03; TC-DB-16 |
| E5-06 | Medium | GAP | No way to repair data that reconciliation finds inconsistent | "Data repair" runbook: a reviewed migration with its own audit entry | 11 §9 |
| E5-07 | Medium | GAP | Bulk commands were specified one phone at a time | `transitionMany`, set-based | 08 §1.3, §8.2; TC-DB-18 |
| E5-08 | Medium | CONTRA | The outage runbook promised automatic retrying; the web design offered only a manual retry | Keyed saves are repeated automatically for two minutes | 05 B.7; TC-DB-17 |
| E5-09 | Low | GAP | `FOR UPDATE` on phones and documents also blocked unrelated foreign-key checks | `FOR NO KEY UPDATE` | 06 §7; 08 §1.3; TC-DB-18 |
| E5-10 | Low | GAP | Application-server logs and disk were unbounded and unwatched | Log caps and a disk alert | 11 §7; 04 NFR-OPS-03 |

**Walked again after the fixes.**

| Scenario | Result |
|---|---|
| Cost correction and undo of the same batch at once | Both ask for the batch row first; the second waits. If the undo wins, the correction finds the phone Voided and is refused; if the correction wins, the undo finds the phone's version changed and is refused |
| First deployment by document 11 §3.1 | Administrator creates database, roles, extensions and role defaults; the migration role creates tables and grants; no step asks a role for a right it lacks |
| Five-minute dump as the application role | Completes: its session carries no limits. The application's own connections still do |
| Five exports, then a sale | Three exports run, two wait; the sale takes one of the seven remaining connections at once |
| Worker stopped for a day | Jobs endpoint unavailable after the first missed interval; readiness unaffected |

**Checked and sound after four stages of changes.** Every new write (voids, corrections, price changes, sign-in counters, job runs) is covered by the grants table. Every new constraint is expressible: partial unique indexes, composite foreign keys onto a stored generated column, the device-move check including the "same status" correction, the paired void columns. A retried save after a switch-over cannot create a duplicate. A restore resets the internal number sequences to a point before the lost entries, so nothing collides. No remaining pair of commands takes its locks in opposite orders.

## Stage 6: API contract, screens and reports

**Scenarios walked.** Every report figure recomputed for a sale, a return, each exchange case and each of the new voids; the cash report for a day with voids in it; every error code used in documents 03, 07, 08 and 09 against the catalogue (all are defined); each new command against the module that owns the tables it writes; the invoice document for each kind of sale; lists and exports at their limits; what a staff member can learn from each screen they may open.

**Result.** 2 High, 6 Medium, 3 Low. Both High findings come from the commands added in stages 2 and 4.

| ID | Severity | Type | Finding | Fix | Where |
|---|---|---|---|---|---|
| E6-01 | High | DEFECT | The Daily Payment Summary would have shown money that never moved: a voided purchase of 300 as 300 paid and 300 received | A voided payment and its reversal are in no total; they are listed in a "Voided" block | 03 §14, FR-RPT-011; 08 §7; TC-RPT-12 |
| E6-02 | High | CONTRA | Two commands broke the module rules that lint enforces: the opening-stock cost correction made `inventory` write a table of `imports`; the variant-wide price change sat under `catalog` but changed phones | The opening-stock correction is an `imports` command (API-MIG-05) that calls `inventory`; the variant-wide price change is an `inventory` command (API-INV-19) | 03 FR-MIG-017, FR-INV-025; 05 B.3; 06 §7; 07; 08 §4.4, §4.5, §8.3; TC-X-29 |
| E6-03 | Medium | CONTRA | The invoice document in the API lacked what the requirements print: paper number and date, exchange credit, a voided exchange | Fields added, with a table of when each is set | 07 §3.3; schema; TC-SAL-34 |
| E6-04 | Medium | GAP | Responses did not show void state; the new commands had no stated response | Void fields per record and a response per command | 07 §3.9 |
| E6-05 | Medium | GAP | An export over 100,000 rows had no stated outcome | Refused, never cut short | 03 FR-RPT-002, §15; 07 §1.6; 08 §7; TC-RPT-13 |
| E6-06 | Medium | CONTRA | "Every POST that changes data needs a key" contradicted the endpoint table | The rule follows the ✔ marks; closing a stock count gains one | 07 §1.2, API-INV-15 |
| E6-07 | Medium | GAP | The Owner review list missed voids, corrections, price changes, undone imports and failed approvals | Added | 03 FR-DSH-008 |
| E6-08 | Medium | CONTRA | The variant-edit rule made `catalog` count phones | Step-up always; the count comes from `inventory` (API-INV-20) | 07; 08 §4.5, §5 |
| E6-09 | Low | GAP | Supplier filters could not select phones with no supplier | "Unknown supplier" | 03 FR-RPT-012; TC-RPT-13 |
| E6-10 | Low | GAP | Staff saw a phone's whole timeline, including a past write-off or supplier return | The staff timeline omits those events | 03 FR-INV-010; 08 §1.6; TC-X-29 |
| E6-11 | Low | GAP | Supplier totals and the limits list did not mention voided purchases or the new bulk limits | Stated | 03 FR-SUP-003; 07 §1.6 |

**Module ownership after the fix.** Every command, the tables it writes, and through whom:

| Command | Module | Writes directly | Through another module's service |
|---|---|---|---|
| Void a return (08 §3.7) | sales | `customer_returns`, `sale_lines`, `sales`, `sale_cancellations` | inventory (devices, events); payments |
| Void a purchase (§2.3), void a supplier return (§2.4) | purchasing | `purchases`, `supplier_returns` | inventory (devices, events, IMEI release); payments |
| Correct a phone (§4.4), target prices (§4.5) | inventory | `devices`, `device_imeis`, `device_events` | none |
| Undo an import (§8.2), correct an opening-stock phone (§8.3) | imports | `import_batches` | inventory (devices, events, IMEI release) |
| Approval failures, re-entry counters | iam | `login_attempts`, `sessions`, `security_events` | called by sales for approvals |

**Walked again after the fixes.**

| Scenario | Result |
|---|---|
| One sale of 100, one purchase of 300 voided, one refund of 90 voided, all on one day | Received 100, Paid 0. Voided block: purchase payment 300 and its reversal, refund 90 and its reversal |
| Invoice of the original sale after an exchange | History has the receipt and "exchange credit to" the replacement invoice; nothing reads as still held |
| Invoice of a replacement sale whose exchange was voided | Status cancelled, `exchangeVoided` true, the receipt and its refund in the history |
| Export of 100,001 rows | Refused before any byte is sent |

**Checked and sound.** Net revenue, profit, units sold and customer totals are right through every void and correction, because a sale keeps its own snapshot of cost and target price and a voided return is counted nowhere. Staff cannot derive cost from anything they are shown. A list or an export can never contain more than the screen for the same user.

## Stage 7: readiness to build

**What was checked.** The delivery plan against everything stages 1 to 6 added; every requirement, endpoint and test case against the traceability matrix; every table against the milestones; the repository tooling against what it claims to check; the coding standards against the rules these reviews produced.

**Result.** 4 High, 4 Medium, 1 Low. None changes what the system does; all of them decide whether a developer starting from the documents would build what the documents now describe.

| ID | Severity | Type | Finding | Fix | Where |
|---|---|---|---|---|---|
| E7-01 | High | GAP | The work breakdown did not contain what the review added; two tables belonged to no milestone | Every addition placed in a milestone | 13 §3, §4 |
| E7-02 | High | CONTRA | "The schema is frozen at the end of M0" while tables were created milestone by milestone, four of 37 in M0; the schema test cannot run on a partial schema | The whole schema is one baseline migration in M0, with the schema and grants tests | 13 §2, §4 |
| E7-03 | High | CONTRA | The planning range still said 30 to 40 weeks and "about three weeks" added | 35 to 46 weeks plus 6 (decision D-33); the additions listed with where they fall | 13 §3; 14 D-33 |
| E7-04 | High | GAP | The "zero orphans" gate was not met: 12 requirements and 34 test cases appeared in no row of the traceability matrix | Matrix completed; the check is now automated | 15 §8c; `tools/check-docs.mjs` |
| E7-05 | Medium | GAP | The local check did not notice a stale or broken OpenAPI file (it happened during stage 6) | The generator has a check mode, run by `pnpm check`, and reads only real endpoint rows | `tools/gen-openapi.mjs`; `package.json` |
| E7-06 | Medium | CONTRA | Stale text in the plan: review by a second person, payment detail fields on refunds, real files on staging | Corrected | 13 §4, §6, §7 |
| E7-07 | Medium | GAP | The rules these reviews produced were not in the coding standards, which is what the developer reads first | Nine rules added to the database section, a checklist line, a hard rule for AI assistants | 16 §9; pull-request template; `CLAUDE.md` |
| E7-08 | Medium | GAP | Nothing said what to do first, though several parts of the repository have never run | A numbered first week at the top of M0 | 13 §4 M0 |
| E7-09 | Low | GAP | The glossary lacked the new terms | Added | `docs/README.md` |

The counts reported to the owner before applying were 47 test cases, 9 requirements and 3 endpoints. The check written for E7-04 reads lists such as "TC-RET-01 to 07, 09" correctly, which the first count did not; the true figures were 34 test cases, 12 requirements and no endpoints.

## Summary of the seven stages

| Stage | Area | High | Medium | Low | Owner decisions |
|---|---|---|---|---|---|
| 1 | Sales, returns, exchange, cancellation | 3 | 5 | 3 | Same-day void of a return (D-29) |
| 2 | Purchases, stock, catalog | 3 | 4 | 2 | Same-day void of a purchase and supplier return; phone correction (D-30); target-price changes (D-31) |
| 3 | Sign-in and approvals | 4 | 5 | 2 | None |
| 4 | Imports, cutover, outage, restore | 4 | 5 | 2 | Undo of an import; opening-stock correction; paper procedure for old returns; one accepted risk (D-32) |
| 5 | Failure behaviour | 3 | 5 | 2 | None |
| 6 | API and reports | 2 | 6 | 3 | None |
| 7 | Readiness to build | 4 | 4 | 1 | Keep all additions; new planning range (D-33) |
| | **Total** | **23** | **34** | **15** | |

Seven of the 23 High findings, and one Medium, were faults introduced by the reviews themselves, in this document or the database review before it: the invoice-number width (E1-02), the money ceiling (E1-03), the backup ended by its own timeout (E5-01), the timeouts "set by a migration" (E5-02), the deadlock between a correction and an undo (E5-03), the cash report counting reversals (E6-01), the two commands in the wrong module (E6-02), and, at Medium, the find-or-create rule applied to customers (E1-04). Each was found by a later stage walking scenarios through the text an earlier stage had written. That is the argument for the first week of M0: the next reviewer of this design is PostgreSQL.

**What has still never happened.** No migration has run. No test has run. The CI workflow has not run with its current configuration. Every claim in this register is about what the documents say, and each has a named test so that the build, not a further read, decides whether it holds.
