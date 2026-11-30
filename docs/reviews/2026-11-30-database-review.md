# Database and architecture review, 2026-11-30

**Scope.** The system, high-level, low-level and database design on branch `docs/review-improvements`: documents 05, 06 and 08 in full, with 03, 07, 09, 11, 12, nine ADRs and the database init script read against them. No application code exists and nothing was run against PostgreSQL: a finding is a defect in what the documents tell the developer to build, and "Fixed" means the documents and configuration now specify the right thing, with a named test, not that the schema has been proven.

**How it was done.** Two passes, merged: the author's end-to-end read of documents 05, 06 and 08, and an independent database review that also read the surrounding documents. They agreed on most points. The independent pass found the most serious defect (DB-01).

**Result.** The table structure is sound and needed no redesign, but the design could not have been built as written. 8 High, 19 Medium, 9 Low, of which 4 are simplifications. All are fixed in the documents (decision D-28).

Types: **DEFECT** cannot work as written; **CONTRA** documents disagreed; **GAP** not specified; **SIMPLIFY** more machinery than one shop needs.

## A. Findings

### High

| ID | Type | Finding | Fix | Where |
|---|---|---|---|---|
| DB-01 | DEFECT | An exchange left the original sale's "collected" and amount due wrong (sale 100, returned at 90 against a replacement: due −90), so the nightly "nothing is due" check would fail on the first exchange | Collected = Cash received + exchange credit in − Cash refunded − exchange credit out. Both amount-due formulas written out | 06 §5; 08 §1.4, §3.6; 03 §13.2; ADR-0009; TC-DB-03 |
| DB-02 | DEFECT | Purchase entry inserted purchase lines before the devices they reference; every purchase would have failed on the foreign key | Order is purchase, devices, lines | 08 §2.1; 05 C.2; 06 §4.6; TC-DB-02 |
| DB-03 | GAP | State with no table: the Owner's pending sign-in token; results of scheduled jobs shown in the Owner's security notice; the `IMP-` number | Tables `login_challenges` and `job_runs`; import numbering under DB-05 | 06 §4.1, §4.9; 08 §6.1, §6.2d, §9 |
| DB-04 | CONTRA | Three commands broke the single lock order (a new party's code taken before device locks and out of counter order; the approval row locked after devices) | Follows from DB-05; the approval row is locked first; the lock-order table lists every row a command may lock | 06 §7; 08 §1.2, §3.1, §3.3 |
| DB-05 | SIMPLIFY | Eleven gapless counters, when only invoice numbers must be gapless | Sequences for every other code; `document_counters` holds the invoice row only | 06 §4.2; 08 §1.2; ADR-0006; 03 FR-GEN-016 |
| DB-06 | DEFECT | The audit digest check could not run: the worker cannot read the bucket it writes to; the hashed form of a row was undefined; a restore left digests for rows that no longer exist | Digest expression fixed exactly; comparison made monthly off the server against the first stored version; restore marker | 06 §4.9, R-12; 08 §9; 11 §5.2, §5.4; 09 §7; ADR-0010; TC-AUD-07 |
| DB-07 | GAP | No lock, statement or transaction timeout anywhere; one hung transaction holding the invoice counter would stop all selling. File storage was called inside the import transaction | Role settings; nothing slow or external inside a transaction; pool sizes; timeout errors mapped | 06 §7.1; 08 §1.2, §1.5, §8; 11 §3, §3.1; init SQL; TC-DB-06 |
| DB-08 | CONTRA | Grants did not cover what commands write (no delete on suggestion lists or expired approvals; `import_batches.file_id`; `security_events` listed twice; the readiness check could not read the migration journal) | Grants table rebuilt against every command; the grants test lists objects from the catalog | 06 §8, §8.1; TC-AUD-06 |

### Medium

| ID | Type | Finding | Fix | Where |
|---|---|---|---|---|
| DB-09 | DEFECT | A file could not be uploaded twice (global unique hash): dry run then real import, or a logo re-upload, would fail | Unique per purpose for images, with reuse; import files not de-duplicated | 06 §4.9 |
| DB-10 | DEFECT | Two nightly checks could not be computed: the staff price limit and seller's role at the time of sale were not stored; "no gap in invoice numbers" would alarm forever after the Owner raised the next number | `sales.staff_limit_percent`; `invoice_prefix` and `invoice_seq`; R-08 checks within a run; prefix upper case only | 06 §4.2, §4.7, R-08, R-13, R-14; 08 §3.3, §5 |
| DB-11 | GAP | One approval could serve two sales; an authenticator code or backup code could be accepted twice at once | Unique index on the approval; conditional updates | 06 §4.1, §4.7, §7; 08 §1.2, §6.1; TC-DB-05 |
| DB-12 | GAP | Two purchases creating the same brand, model or variant at once: one failed with "already exists" | Insert-or-use for find-or-create | 06 §7; 08 §1.2; TC-DB-04 |
| DB-13 | CONTRA | Constraint names in the error mapping were not defined in the schema; five unique indexes had no error code | Naming rule; every mapped constraint named; complete map; four new error codes | 06 §2; 08 §1.5; 03 §15 |
| DB-14 | CONTRA | Document 12 said supplier names are unique; the schema had no such index | Unique index; recorded as a difference from the demo (C-33) | 06 §4.3; 03 FR-SUP-001, FR-PUR-002; 14 C-33 |
| DB-15 | GAP | Copied columns could disagree with their source (a return's sale, device and amount; a device's supplier; a purchase line's purchase) | Composite foreign keys | 06 §1, §4.5 to §4.7; TC-DB-02 |
| DB-16 | DEFECT | A device's "latest event" was ordered by transaction start time, which can be out of order | `device_events.device_version`; the status update checks the old status | 06 §4.5, R-07; 08 §1.3; TC-DB-07 |
| DB-17 | DEFECT | Business dates: stock age computed from the database clock (a day short until 06:00 Dhaka); an outage sale's device event dated today; "today" read twice | Age from a date parameter; one sale date per command; explicit conversion for audit date filters | 06 §1, §5; 08 §1.2, §3.1, §3.3, §7; TC-DB-10 |
| DB-18 | GAP | Switch-over: documents disagreed on retries; the commit setting behind "no committed sale lost" was not stated | One rule: retry only keyed commands, otherwise 503; cluster commit requirement; owner item O-02 extended | 06 §7.1; 08 §1.2; 05 A.4; ADR-0007, ADR-0015; TC-DB-09 |
| DB-19 | DEFECT | The Dashboard was described as parallel queries on one snapshot, which one connection cannot do | Sequential statements in one repeatable-read, read-only transaction | 06 §7; 08 §1.2, §7 |
| DB-20 | GAP | Migrations: triggers, grants and role settings are outside what the tool generates and nothing verified them; no lock-wait rule; text ordering differed between local and production | Hand-written migrations plus a schema test; `lock_timeout` in every migration; built-in `C.UTF-8` locale everywhere; database set-up steps | 06 §1, §8; 11 §3.1, §6.2; ADR-0004; compose and CI; TC-DB-01 |
| DB-21 | DEFECT | Columns the constraints did not protect: scan result `missing`; verification counts; a null in the aging array; closed-at without a reason; reserved tax column; forbidden device moves; scans after close; promoting a paused staff member; approver "must be an Owner" | Each corrected, including a check on allowed device moves and three aging columns | 06 §4; 08 §4.2, §5; TC-DB-08 |
| DB-22 | DEFECT | Customer redaction as written violated its own check (reason not set) | Statement corrected | 08 §5 |
| DB-23 | CONTRA | "Every table has `id` and `created_by`" was untrue for a dozen tables | Table classes and a per-table matrix | 06 §2.1 |
| DB-24 | CONTRA | Document 05 was stale (five tables without an owning module; `imports → purchasing`; old idempotency flow; staging with client files); document 10 still put the client's real stock file on shared staging | 05 Parts A to C; 06 diagrams; lint module graph; document 10 | 05; 06 §3; `packages/config/eslint/boundaries.mjs`; 10 |
| DB-25 | CONTRA | Job lists disagreed across three documents; the reconciliation job ran 8 of 13 assertions | One job list (08 §9); assertions R-01 to R-15 in order, two new | 06 §6; 08 §9; 11 §8; 15 |
| DB-26 | GAP | Indexes missing for stated screens and purges; one useless index | Complete index list per table | 06 §4 |
| DB-27 | SIMPLIFY | General request rate limits were counted in PostgreSQL: a replicated write on every read | Counted in the API process; only sign-in throttling stays in the database | 09 §4 |

### Low

| ID | Type | Finding | Fix | Where |
|---|---|---|---|---|
| DB-28 | DEFECT | Paper invoice number and variant uniqueness did not ignore case and spacing consistently | Normalised unique indexes; trimmed attribute columns | 06 §4.4, §4.7 |
| DB-29 | GAP | The per-line money ceiling existed only in the API | Check constraint on rate, price, cost and target columns | 06 §2 |
| DB-30 | GAP | "At most 3 waiters per key" had no mechanism; an import report could bloat the key row | Counted in the API process; the report is a file | 08 §1.2; 06 §4.9 |
| DB-31 | CONTRA | Device codes taken one per line in one place and all at once in another; "at least Cash enabled" survived the cash-only decision | Reserved once; text removed | 08 §2.1, §5 |
| DB-32 | GAP | After a point-in-time restore, new sales would reuse invoice numbers already printed | Runbook step: raise the next number; re-enter lost sales as outage sales | 11 §5.2 |
| DB-33 | SIMPLIFY | Supplier and customer ledger views were specified though no screen reads them | Not built in version 1; noted under deferred features | 06 §5, §9; 13; TC-PAY-04 |
| DB-34 | SIMPLIFY | The IMEI search test asserted the query plan | It asserts response time | 06 §4.5; TC-INV-12 |
| DB-35 | GAP | Where UUIDv7 comes from was unstated (PostgreSQL 17 has no built-in) | One function in `platform/db` | 06 §2 |
| DB-36 | CONTRA | Stale text: failed sign-ins "audited" after they moved to security events | Corrected | 06 §4.9; 03 FR-AUD-002; TC-AUD-05 |

Considered and not changed: the independent pass suggested dropping the two deferred constraint triggers on payments as more than one shop needs. They are kept, because they are what stops a payment being recorded against another party's document, and ADR-0009 chose them deliberately.

## B. Checked and found sound

- IMEI uniqueness through `device_imeis`, and the partial unique index on open sale lines, are expressible and correct.
- Reserving the idempotency key by insert-first is correct under `READ COMMITTED`, including when the first transaction rolls back.
- The composite foreign key and kind-to-target checks on payment allocations are valid PostgreSQL; the three generated columns work with insert-only grants.
- Return, cancellation, exchange, adjustment and supplier return take their locks in one consistent order.
- Column-level update grants are enough for row locks and version increments.
- A rollback restores the invoice counter, so numbers stay gapless across retries.
- Insert order of every command satisfies the foreign keys, purchase now included. Walked by hand: purchase (purchase, devices, IMEIs, events, lines, payment, allocation); sale (customer, sale, lines, device updates, events, payment, allocation); return (return, line close, sale status, device, payment, allocation); exchange (return, replacement sale referencing it, lines, devices, payment); cancellation (cancellation, lines, devices, payment); opening stock (file, batch, devices, IMEIs, events).
- The three exchange examples recomputed with the corrected formula give an amount due of zero on both sales in each case.
- No partitioning is needed at this volume; the dump works as the application role.

## C. What this review could not do

Nothing here has run against a database. The first migration, in M0 and M1, is the real test, and TC-DB-01 with the grants test is specified so that a schema differing from document 06 fails the build. Three points depend on tool or provider behaviour and are confirmed then: the names Drizzle Kit gives constraints when they are not named by hand, its handling of `citext` and `bytea` columns, and whether the chosen database provider allows the built-in `C.UTF-8` locale (owner item O-02).
