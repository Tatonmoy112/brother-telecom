# 13. Delivery plan

This document sets out how the production system is built and delivered: milestones, the work in each, when the client reviews, what "done" means, and the risks.

Durations are estimates for the team in section 5. They are relative: the schedule starts when the documentation gates in section 2 are passed, and the chart in section 3 shows one possible start date.

## 1. Approach

- The confirmed demo is the reference. Each milestone delivers working screens in staging that the client can compare with the demo.
- Work is delivered module by module, in the order the business uses them: you cannot sell what you have not purchased.
- Every milestone ends with a client review in staging. Feedback is fixed inside the next milestone unless it changes scope, in which case it is logged in [14-decisions-and-open-questions.md](14-decisions-and-open-questions.md).
- Nothing outside the v1 scope in [01-business-analysis-and-brd.md](01-business-analysis-and-brd.md) is built. The deferred features are in section 8.

## 2. Documentation gates (before development)

Development starts when these are passed.

| Phase | Documents | Gate | Who signs | Signed (name, date) |
|---|---|---|---|---|
| P0 Baseline | Legacy specs restored, 00, 14 | Question list and defaults approved | Project owner | |
| P1 Business | 01, 02 | Scope, deferred list and resolved contradictions agreed | Client | |
| P2 Requirements | 03, 04, skeleton of 15 | Every demo command, screen, rule and test maps to a requirement or to an explicit dropped / deferred / changed entry | Project lead, QA | |
| P3 Architecture | ADRs, 05, 09 | No module cycles; every NFR has a mechanism | Tech lead | |
| P4 Detailed design | 06, 07, 08 | Confirm-sale and customer-return walked through tables and endpoints | Tech lead, backend | |
| P5 Delivery | 10, 11, 12, 13 | UAT scenarios and restore drill defined | Client, project lead | |
| P6 Closure | 15 complete, consistency pass | Zero orphans; every question answered or default accepted in writing | Client, project lead | |

No gate has been signed yet. With one developer (decision D-13) the same person wrote the documents and would sign P2 to P4, which is a weak check. The compensating steps: the owner reads documents 04, 09, 10, 11, 12, 13 and the ADRs end to end before signing P3 and P4 (open item O-08 in document 14), and the external design review of 2026-11-30 stands as the independent review of P2 to P4. The client signs P1, P5 and P6 through the sign-off sheet.

**M0 starts now (decision D-14).** It builds no business behaviour, so it does not wait for the client. On 2026-11-30 the project owner closed every client question except Q-21 (hosting and budget) on the client's behalf (decision D-21), so the whole database schema is built and frozen in M0, as one baseline migration with its tests, and M1 can follow. The client's own signature on the sign-off sheet is still outstanding: anything the client changes after that point is rework, and is handled as a change request with its cost stated (RISK-17).

## 3. Milestones

| Milestone | Scope | Duration | Depends on | Client review |
|---|---|---|---|---|
| M0 Foundation | Monorepo, CI pipeline, environments, the whole database schema as one baseline migration with its schema and grants tests, shared UI shell, shared contracts and domain packages | 4 to 5 weeks | P3 | Staging URL works; empty shell visible |
| M1 Access and settings | Login with throttling and the Owner's second factor, sessions, users and permissions, business settings, audit history | 3 to 5 weeks | M0, P4 | Owner logs in, creates staff, sets business details |
| M2 Catalog and parties | Brands, models, variants, attribute lists, suppliers, customers | 3 to 4 weeks | M1 | Master data entered and edited as in the demo |
| M3 Purchasing and inventory | New purchase, purchase history and detail, device list and detail, stock overview, global IMEI search, same-day void of a purchase, device corrections, target-price changes | 5 to 6 weeks | M2 | A purchase is entered and its phones appear in stock |
| M4 Sales and invoice | New sale with preview and confirm, invoice view, print and PDF, sales history, staff price limit with Owner approval, outage sales | 5 to 6 weeks | M3 | A sale is made and the invoice printed on the shop printer |
| M5 Returns and adjustments | Customer return, exchange, sale cancellation, supplier return, stock adjustments, stock verification, same-day void of a return and of a supplier return | 5 to 7 weeks | M4 | Each reversal is performed and checked against the demo |
| M6 Reports and dashboard | Six reports, dashboard with the Owner review list, CSV and Excel exports, report printing | 3 to 4 weeks | M5 | Report figures checked against a known dataset |
| M7 Hardening | Load and concurrency tests on production-sized data, security review, accessibility and cross-browser passes, import tools with undo and opening-stock correction, production environment, restore drill, rollback rehearsal | 5 to 6 weeks | M6 | Hardening report: every NFR measured |
| M8 UAT and cutover | Import rehearsal with the client's real files, UAT, fixes, training, cutover evening, first trading days | 2 to 3 weeks | M7 | UAT sign-off; go or no-go |
| Contingency | Not assigned to a milestone. Used for client response delays, UAT findings, import-data problems and defects found late | 6 weeks | — | Reported at each milestone review: weeks used, weeks left |

**Planning range: 35 to 46 weeks of work plus 6 weeks of contingency, for one developer working with AI assistance (decisions D-13, D-33).** This is a range for planning, not an estimate anyone has validated and not a promised date. It was 30 to 40 weeks before the reviews of 2026-11-30. Those reviews added work the demo never had: the whole schema built and tested in M0 (about one week); sign-in hardening in M1 (two to three days); same-day void of a purchase, device corrections and target-price changes in M3 (about a week and a half); staff price limit, approval and outage sales were already counted in M4, which gains the rules found around them; same-day void of a return and of a supplier return in M5 (about a week); undo of an import and opening-stock correction in M7 (three to four days); failure behaviour across M0 (two days). Together five to six weeks. The owner decided to keep all of it in version 1 (D-33): each item removes a mistake that would otherwise be permanent.

- An earlier version of this plan gave 22 weeks for two full-time engineers. That figure is withdrawn: the team is one person.
- Nobody has yet measured how fast one developer with AI assistance builds to these standards. The range is the two-engineer plan re-sequenced into a single stream, with an allowance for one person doing backend, frontend, tests and operations in turn.
- **The plan is re-baselined at the end of M1**, from the time M0 and M1 actually took. That measured figure, not this range, is what is given to the client.
- It assumes client answers within 5 working days and usable import files by the end of M6. The go-live date is fixed only at the M7 review.

### 3.1 First vertical slice

The largest risk is that the pieces work alone but not together. So the first thing proven end to end, thinly, is the path the business depends on:

sign in → create supplier → create product → record purchase → device and IMEI exist → stock shows it → create customer → preview sale → confirm sale → invoice → payment recorded → audit entry → nightly reconciliation passes

Each of M1 to M4 ends with this path working as far as that milestone reaches, through the real web app, API and database on staging, as an automated end-to-end test. By the end of M4 the whole path runs. Screens outside the path may still be rough at that point; the path may not be.

```mermaid
gantt
  title Brother Telecom v1 delivery, one developer (illustrative: midpoint of the planning range)
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  excludes weekends

  section Foundation
  M0 Foundation                         :m0, 2026-12-07, 23d

  section Core
  M1 Access and settings                :m1, after m0, 20d
  M2 Catalog and parties                :m2, after m1, 18d

  section Stock
  M3 Purchasing and inventory           :m3, after m2, 28d

  section Selling
  M4 Sales and invoice                  :m4, after m3, 28d
  M5 Returns and adjustments            :m5, after m4, 30d

  section Insight
  M6 Reports and dashboard              :m6, after m5, 18d

  section Go-live
  M7 Hardening                          :m7, after m6, 28d
  M8 UAT and cutover                    :m8, after m7, 13d
  Earliest go-live                      :milestone, after m8, 0d
  Contingency (6 weeks)                 :crit, cont, after m8, 30d
```

## 4. Work breakdown

Each row lists the work for the API (`apps/api`), the web app (`apps/web`) and tests. Requirement groups are defined in [03-srs.md](03-srs.md); tables in [06-database-design.md](06-database-design.md).

**Tables.** Every table is created in M0 by the baseline migration. "Uses tables" in a later milestone names the tables that milestone's code first reads and writes; it creates none. A schema change after M0 is its own reviewed migration (document 06 §8).

**Test cases** follow their requirement group (document 10 §4): `TC-AUTH`, `TC-SET` and `TC-AUD` in M1; `TC-CAT`, `TC-SUP`, `TC-CUS` in M2; `TC-PUR` and `TC-INV` in M3, except supplier return, adjustments and verification, which are M5; `TC-SAL` and `TC-PAY` in M4; `TC-RET` in M5; `TC-RPT` and `TC-DSH` in M6; `TC-MIG` in M7. Of the cross-cutting ones, the schema test TC-DB-01, the grants test TC-AUD-06 and TC-DB-12, 13 and 16 are M0; every other `TC-DB` and `TC-X` case is written with the command it exercises; TC-X-24 to 28 are M7.

### M0 Foundation

**First week, in this order.** Nothing here has ever run; each step proves a piece of the repository before any feature depends on it.

1. Open the pull request from `docs/review-improvements` into `v2` and get CI green. The workflow has never run with the database roles, the locale setting, the OpenAPI check or the pinned action versions.
2. **Done 2026-12-01.** Start the local database (`pnpm services:up`) on a fresh volume and confirm the init script: three roles, two extensions, the role defaults (`SHOW lock_timeout` as `bt_app` returns `5s`), the `C.UTF-8` locale.
3. **Done 2026-12-01: six migrations, 37 tables, 5 views, 11 sequences.** Write the baseline migration from document 06: all 37 tables, the sequences, every named constraint and index, the triggers, the views, the grants.
4. **Done 2026-12-01: 612 database tests.** Write and pass the schema test TC-DB-01 and the grants test TC-AUD-06 against it. Where PostgreSQL or Drizzle Kit disagrees with document 06, the document is corrected in the same pull request; each difference is recorded in document 06 at the rule it changed.
5. Only then: the API skeleton and the rest of this milestone. **Part done 2026-12-02:** configuration, the clock, the error mapping, the connection pool and the `transaction` and `snapshot` helpers, with their tests on the real database (TC-DB-13, and the helper's share of TC-DB-06, TC-DB-11 and TC-DB-15). **Also done 2026-12-02:** the NestJS application around them: request ID and context, the request log, the one exception filter, `/api/health/live` and `/api/health/ready`, the entry file, and the build into one file that Node.js starts. **Also done 2026-12-02:** the ID generator (UUIDv7), display-code numbering (the gapless invoice counter and the code sequences), the audit writer, and the migrate command. **Also done 2026-12-02:** idempotency (`Idempotency.run`, the request hash, the waiting limit, the one retry after a lost connection). **Also done 2026-12-02:** the job runner, worker mode, the failure alert, `/api/health/jobs`, and the first two jobs (idempotency purge, clock check). **Also done 2026-12-02:** the reconciliation job with its sixteen checks (R-01 to R-17 without R-12), each proved by a row made wrong on purpose, and the command that runs it by hand. The platform is complete; next is milestone M1, access and settings. **M1 started 2026-12-02:** password hashing with its load limit, the password and login rules, the list of common passwords, session tokens and lifetimes, and the command that creates the first Owner. **Also done 2026-12-02:** sign-in over HTTP with throttling, the session cookie, the session guard for every route (deny by default), the origin check, sign-out and `GET /auth/me`. **Also done 2026-12-02:** the second factor for Owners: authenticator codes (RFC 6238), the secret encrypted at rest, enrolment and its confirmation, ten backup codes, and the second sign-in step (`POST /auth/login/verify`). **Also done 2026-12-02:** a declaration of who may use it on every route, with the start-up check and the permission guard; password re-entry (step-up); changing one's own password; a user's own sessions; regenerating backup codes. **Also done 2026-12-02:** user management (list, create, edit, temporary password, release of a paused account, reset of another Owner's authenticator) with the last-Owner rule. **Also done 2026-12-02:** replacing one's own authenticator (migration `0006`: a pending secret beside the confirmed one) and the Owner recovery tool. **Also done 2026-12-02:** the Owner's security notice (`GET /auth/notices`, acknowledge), read from the audit history, the security events and the failed job runs. **Also done 2026-12-03:** the hourly purge of sessions, sign-in challenges and attempts, the daily purge of security events and old job runs, and the `clock_drift` event of the clock check. The access module is complete but for what sales adds to it (approvals). **Also done 2026-12-03:** the settings module: reading the settings, the three edits (business, invoicing with the invoice prefix and next number, inventory with the suggestion lists) and the lookups. **Also done 2026-12-03:** the files module for images (the storage port and its S3 adapter, the image rule with re-encoding, upload, serving with the download check) and the logo in the business settings. **Also done 2026-12-03:** the report endpoint for browser policy violations (`POST /csp-reports`), with its limit for each address. **Also done 2026-12-03:** the audit history (list, one entry, CSV export), and with it what every later export uses: the CSV writer with formula escaping, the export limit and the export's audit entry. Next in M1: the audit digest job.

Needed from the owner before step 1 can finish: branch protection on `v2` (O-11). Before staging can be built: the hosting and database providers and the account holders (O-01, O-02, O-10).

| Area | Work |
|---|---|
| Repository | **Done on branch `v2` (2026-11-29):** pnpm workspace with `apps/web`, `apps/api`, `packages/contracts`, `packages/domain`, `packages/config`; folder structure; lint, format, typecheck, commit and unused-code rules; module dependency-rule check; CI and security workflow definitions (documents 16 and 17, ADR-0018). Remaining: branch protection on GitHub |
| API | NestJS skeleton; infrastructure modules `db`, `clock`, `idempotency`, `numbering`; error format; request ID and logging; health endpoints; the three health endpoints; migration tooling; **the baseline migration for the whole schema** with the schema test (TC-DB-01) and the grants test (TC-AUD-06); session settings on every connection (document 06 §7.1); the scheduled-job runner with `job_runs`, the clock check and the backup dump; platform code first uses tables `document_counters`, `idempotency_keys`, `audit_log`, `files`, `job_runs` |
| Web | Next.js skeleton; application shell, navigation, page header, UI kit, date picker, selects, tables and dialogs ported from the demo with its layout CSS; API client and query layer |
| Domain package | Money, date, mobile and IMEI functions ported from the demo with their unit tests |
| Tests | Vitest, API integration harness with PostgreSQL, Playwright with API seeding; layout baselines for the empty shell |
| Operations | CI pipeline, Docker images, staging environment, secrets, uptime monitor |

### M1 Access and settings

| Area | Work |
|---|---|
| API | `iam`: sign-in with throttling, second factor for Owners with backup codes, sessions with role-based timeouts, step-up, own-session list, users, permissions, password change and reset, recovery tool, security notices, sign-in challenges, approval-failure accounting, the password in every user-management request, replacement of one's own authenticator. The audit digest job. `settings`: business details, invoice text, low-stock and aging settings, invoice prefix and counter. `audit`: write on every change, list and export. `files`: logo upload. Uses tables `users`, `user_permissions`, `sessions`, `login_attempts`, `login_challenges`, `user_totp`, `user_backup_codes`, `security_events`, `business_settings` |
| Web | Login screen; account menu; Settings sections: Business details, Invoice & payments, Inventory settings, Users & permissions, Audit history; access-denied state; route guards; "Manage tabs" preferences |
| Tests | FR-AUTH, FR-SET and FR-AUD requirements; every route checked as Owner, staff and staff with purchase permission; throttling, second factor, step-up and session expiry by role; database grants asserted as the application role; audit rows cannot be changed |

**API part done 2026-12-03.** Everything in the API row is built and tested, the audit digest job last. The Web row is not started.

### M2 Catalog and parties

| Area | Work |
|---|---|
| API | `catalog`: brands, models, variants, attribute value lists, product images. `parties`: suppliers and customers with normalised unique mobile. Uses tables `brands`, `models`, `variants`, `attribute_values`, `suppliers`, `customers` |
| Web | Products (models grid, brands, variants, model detail and dialogs); Suppliers list, profile and dialog; Customers list, profile and dialog; CSV export of lists |
| Tests | FR-CAT, FR-SUP and FR-CUS requirements; uniqueness rules; deactivate instead of delete; edit conflict handling (stale version); staff restrictions |

**API part done, but for what later milestones supply.** Done 2026-12-03: brands, models (with the product image), variants (with step-up on a change of what a variant is), the suggestion lists joined with the values in use on active variants, and suppliers (list, create, edit, one supplier, the lookup of the purchase form, the CSV export), and customers (list, create, edit, one customer; only an Owner switches one off or on; redaction and restoring; the CSV export). Left for M3 and M4, where their data comes from: the stock figures of models, and the cards and tabs of the supplier and customer profiles. The Web row is not started.

### M3 Purchasing and inventory

| Area | Work |
|---|---|
| API | `purchasing`: create purchase with inline supplier and product creation in one transaction, history, detail, same-day void. `inventory`: devices, IMEI uniqueness, device events, list with filters, stock overview, model stock, IMEI search, device correction (IMEI, IMEI 2, variant), target price for one phone and for a variant's phones, variant usage. `payments`: record and allocate the Cash supplier payment, and its reversal. Uses tables `purchases`, `purchase_lines`, `devices`, `device_imeis`, `device_events`, `payments`, `payment_allocations` |
| Web | New purchase form (supplier box, one card per phone, summary); purchase history and detail with print; Inventory (All devices, Stock overview, model stock, device detail with timeline); top-bar IMEI search; inventory and purchase CSV |
| Tests | FR-PUR and FR-INV requirements; IMEI check digit and uniqueness across both slots and history; duplicate bill number; staff with purchase permission cannot create suppliers or products; cost and supplier hidden from staff; replayed save creates one purchase |

### M4 Sales and invoice

| Area | Work |
|---|---|
| API | `sales`: preview (no writes), confirm with device locking, invoice numbering, customer and business snapshots, discount split, sale receipt payment; staff price limit and Owner approval; outage sales; history scoped to the seller for staff; invoice document. Uses tables `sales`, `sale_lines`, `sale_approvals` |
| Web | New sale form (customer box, cascading phone picker, payment box, summary); invoice preview dialog; invoice view; print; PDF with the ported renderer and fonts; sales history and detail; "Sell" shortcuts from inventory |
| Tests | FR-SAL and FR-PAY requirements; discount split to the poisha; full-payment rule; parallel sale of one IMEI gives exactly one success; parallel sales give gapless invoice numbers; preview never consumes a number; PDF text and print parity; staff see only their own invoices |

### M5 Returns and adjustments

| Area | Work |
|---|---|
| API | `sales`: customer return with refund, condition and destination; one-step exchange settling the difference; cancellation with refund and stock restore; same-day void of a return or of a whole exchange. `purchasing`: supplier return with refund, and its same-day void. `inventory`: adjustments (quarantine, release, write off, recover), stock verification sessions, with phones that changed during the count. Uses tables `customer_returns`, `sale_cancellations`, `supplier_returns`, `stock_adjustments`, `stock_verifications`, `stock_verification_scans` |
| Web | Return dialog with IMEI verification; exchange step inside the return dialog with settlement summary and invoice preview; cancel-sale dialog; stock action and supplier-return dialogs; Adjustments tab; Stock verification tab; linked returns on the sale detail; void actions on returns, purchases and supplier returns |
| Tests | FR-RET, FR-SAL (cancellation), FR-PUR (supplier return) and FR-INV (adjustments, verification) requirements; every allowed and every forbidden device and sale status transition; refund limits; date ordering rules; Owner-only enforcement |

### M6 Reports and dashboard

| Area | Work |
|---|---|
| API | `reporting`: views `v_financial_events`, `v_stock_summary`, `v_stock_losses`, the sale and purchase settlement views; six report endpoints with filters and totals; dashboard figures and the Owner review list; the "Voided" block and "entered later" marks of the Daily Payment Summary; the 100,000-row export limit; streamed CSV and Excel exports with permission filtering; nightly reconciliation job |
| Web | Reports screen (Stock Summary, Stock Aging, Purchase, Sales, Gross Profit, Daily Payment Summary) with search, filters, sorting, print, Excel and CSV; Dashboard (period selector, five cards, activity chart, recent lists, low stock, aging stock, quick actions); supplier and customer profile figures |
| Tests | FR-RPT and FR-DSH requirements; each report total checked against a fixed dataset with sales, returns, cancellations and write-offs; export contents per role; 50,000-row export; reconciliation job detects a planted fault |

### M7 Hardening

| Area | Work |
|---|---|
| Quality | Load test on production-sized data against the NFR-PERF and NFR-CAP targets; full concurrency suite; accessibility pass; cross-browser pass; security checklist of [09-security.md](09-security.md) §12; an **external security test** by someone other than the developer (TC-X-28); dependency audit |
| Migration | Import screens and templates for suppliers, catalog, customers and opening stock with dry run and error report, undo of an opening-stock import, and correction of an opening-stock phone's cost or supplier ([12-data-migration-cutover.md](12-data-migration-cutover.md)); uses table `import_batches`; rehearsal with the client's real files in the temporary rehearsal instance |
| Operations | Production environment; backups; alerts tested; restore drill; database switch-over drill; rollback rehearsal ([11-deployment-operations.md](11-deployment-operations.md)) |

Exit: every NFR in document 04 has a measured result; the restore drill met the recovery time; the rollback was rehearsed; no open Critical or High defect.

### M8 UAT and cutover

| Area | Work |
|---|---|
| Rehearsal | Full import of the client's real files in the temporary rehearsal instance, reconciled and signed (document 12 §7); the instance is then destroyed |
| Acceptance | UAT in staging by the Owner and one staff member against every scenario in document 10 §6; fixes; retest |
| Readiness | Training; user guide (one page per workflow); paper outage book and procedure rehearsed (document 11 §11); support and ownership terms signed (§8.1) |
| Go-live | Cutover evening, day-0 support, 14 days of close support, acceptance meeting |

Exit: UAT signed; cutover checklist complete; every open question in document 14 answered or its default accepted in writing.

## 5. Team

One developer builds the system, working with AI assistance (decision D-13). That person holds every role below.

| Role | Responsibility | Held by |
|---|---|---|
| Project lead / business analyst | Client contact, scope, question log, reviews, UAT, cutover | The developer |
| Architect and tech lead | Architecture, ADRs, database design, release approval | The developer |
| Backend | `apps/api`, `packages/domain`, migrations, integration tests | The developer |
| Frontend | `apps/web`, `packages/contracts`, end-to-end and layout tests | The developer |
| QA | Test cases from documents 03 and 10, exploratory testing, UAT support | The developer |
| Operations | Environments, pipeline, backups, monitoring, incidents | The developer |
| Client: Owner | Answers questions, reviews each milestone, supplies data, UAT, go or no-go | About 2 hours per milestone; 3 days in M8 |

### 5.1 What one person cannot do, and what replaces it

| Missing | Consequence | What is done instead |
|---|---|---|
| A second person to review code | Mistakes the author cannot see reach the main branch | Every pull request gets an automated AI code review before merge, in addition to CI. Its findings are answered in the pull request. This is weaker than a human reviewer and is not described to the client as one |
| A separate tester | The person who wrote a rule also decides whether it is right | Test cases are written from documents 03 and 10 **before** the code. The financial, concurrency and import cases added after the design review are mandatory. The client tests each milestone on staging |
| A second reader of the design | Design errors go unnoticed | The external design review of 2026-11-30; a second review is commissioned before M4 (sales), where the financial rules are built |
| Cover for absence | Work stops, and so does support after go-live | Everything needed to continue is in the repository: documents, decision log, runbooks. The client holds the accounts and the backup key (Q-30) |
| Parallel work | Backend and frontend cannot progress at once | Each feature is built in one stream: contract, domain rule, migration, API, then screen (document 16) |

Branch protection on `v2` therefore requires a pull request and passing CI with zero human approvals (document 16 §12.1). When a second person joins, it changes to one approval.
## 6. Definition of done

A requirement is done when:

- [ ] The behaviour matches its FR in 03 and, where the demo covers it, the demo
- [ ] Server-side permission and validation are in place; the web form uses the same shared schema
- [ ] Unit tests cover the rules; an API integration test covers the endpoint; the affected workflow has an end-to-end test
- [ ] Every change to data writes an audit entry
- [ ] The traceability matrix row links requirement, endpoint, table and test case
- [ ] Layout checked at 390, 1280 and 1366 px; no screenshot baseline changed without review
- [ ] Lint, typecheck and all tests pass in CI; the automated review of §5.1 has run and its findings are answered in the pull request
- [ ] Documents 03, 06 and 07 updated if behaviour, schema or an endpoint changed

A milestone is done when:

- [ ] Every requirement in its scope is done
- [ ] It is deployed to staging with migrations applied from the previous milestone's state
- [ ] The client review is held and its findings are logged
- [ ] No open defect of severity "blocks a workflow" or "wrong money or stock figure"

The release is done when the go-live readiness checklist in 11 and the cutover checklist in 12 are complete and UAT is signed.

## 7. Risks

Probability and impact: Low, Medium, High.

| # | Risk | Probability | Impact | Mitigation |
|---|---|---|---|---|
| RISK-01 | Client is slow to answer the open questions, so work proceeds on defaults that later change | High | Medium | Every default is written down and marked `[ASSUMED Q-nn]`; policy questions (Q-01 to Q-08) are pressed for before P1 sign-off; schema reserves room for the likely alternatives |
| RISK-02 | Scope creep: the client asks for credit sales, dues or expenses during the build | Medium | High | Deferred list signed at P1; requests go to the post-v1 roadmap with a separate estimate; the payment model already allows them |
| RISK-03 | Tax or VAT turns out to be required (Q-01) | Medium | High | Asked first; a nullable tax amount is reserved; invoice layout kept in one place |
| RISK-04 | Production behaviour drifts from the confirmed demo | Medium | High | Demo test cases re-expressed as API tests; demo screenshots kept as layout baselines; client review each milestone against the demo |
| RISK-05 | Two staff sell the same phone, or invoice numbers collide, under real concurrent use | Low | High | Row locks, unique constraints and a counter row by design; dedicated concurrency tests in M4 and M7 |
| RISK-06 | Staff see cost, supplier or profit through an endpoint or export | Low | High | Fields filtered on the server by permission; automated per-role response comparison on every route |
| RISK-07 | Opening-stock data is incomplete or wrong (missing costs, mistyped IMEIs) | High | Medium | Template and dry run early; rehearsal with real files in staging a week before; scan instead of typing; reconciliation and Owner sign-off |
| RISK-08 | Shop internet is unreliable | Medium | Medium | Clear connection-lost state and safe retry; paper invoice fallback with same-day entry; mobile hotspot as backup; offline mode is out of scope (Q-19) |
| RISK-09 | Invoice does not print correctly on the shop's printer, or a thermal printer is expected (Q-18) | Medium | Medium | Print a staging invoice on the real printer in M4, not at go-live |
| RISK-10 | Data loss or long outage after go-live | Low | High | Point-in-time recovery, nightly off-site dumps, tested restore, pre-release snapshots |
| RISK-11 | Profit figures change compared with the demo because write-offs and retained refunds are now reported (Q-04, Q-05) | Medium | Low | Shown as separate lines so gross profit on sales stays comparable; explained at the M6 review |
| RISK-12 | The one developer becomes unavailable (illness, other work) | Medium | Medium | Automated review on every pull request (§5.1); documents kept current; pipeline and runbooks written down |
| RISK-13 | Estimates are too low for returns and exchange, the most intricate rules | Medium | Medium | M5 has the longest range; the exchange settlement is new (not in the demo) and has worked examples and invariants to test against; contingency is separate |
| RISK-14 | Staff resist the change or enter data inconsistently | Medium | Medium | Screens keep the demo's confirmed layout; training on staging; one-page guides; developer on site or on call on day 0 |
| RISK-15 | Hosting account, domain or budget not arranged in time (Q-21) | Medium | Medium | Raised at P5; staging runs on the developer's account until the client's is ready |
| RISK-16 | One person writes, tests and reviews everything, so errors of understanding are not caught | High | High | Controls in section 5.1: tests written first from the documents, automated review on every pull request, client review each milestone, a second external design review before M4 |
| RISK-17 | The client, on reading the sign-off sheet, disagrees with an answer the owner gave on their behalf, after the schema is frozen or a module is built | Medium | High | Send the sheet before M0 ends; the three largest decisions (Cash only, one-step exchange, three-node database) are stated first and in plain words; a disagreement becomes a change request with its cost and delay stated before any rework |
| RISK-18 | The planning range for one developer is wrong | High | Medium | Re-baseline at the end of M1 from measured pace; report the measured figure to the client; contingency is separate and visible |
| RISK-19 | The repository is public, so the design, its known weaknesses and later the source are open to anyone looking for a way in | Medium | High | Accepted by the owner (D-23). Nothing real is committed (document 09 §10); push protection on; no security depends on the design being secret; the external security test before go-live |
| RISK-20 | An Owner loses the phone with the authenticator | Medium | Medium | Backup codes on paper; a second Owner account; the recovery tool with call-back |
| RISK-21 | The whole hosting provider account is lost (closed, taken over or deleted). Recovery is from the nightly off-site backup, so up to one trading day of entries is lost and there is no list of what they were | Low | High | **Accepted by the project owner (2026-11-30).** Separate backup account with add-only access; multi-factor sign-in and a break-glass holder on every account (document 11 §13); the 15-minute recovery point covers every other failure. If the client wants this covered, a second dump at midday halves the loss |

The risk list is reviewed at every milestone review.

## 8. After v1

### 8.1 Warranty and support

- 14 days of close support after go-live, with a daily check of backups and the reconciliation job in the first week.
- Defects against the signed requirements are fixed without charge for an agreed warranty period.
- Change requests are estimated separately.

The software is not finished when the deployment succeeds. These points are agreed in writing before the M8 go or no-go:

| Point | To agree | Default until agreed |
|---|---|---|
| Hosting and domain accounts | Whose name they are in | The client's |
| Running costs | Who pays hosting, database, storage, domain and monitoring | The client |
| Alerts | Who receives them, at what hours | Developer and Owner; shop hours |
| Backups | Who checks the nightly report and runs the quarterly restore drill | Developer during warranty; then per the maintenance agreement |
| Backup encryption key | Who holds copies | Client and developer, each offline |
| Critical incident | Who responds, how fast (system down, wrong money or stock figures) | Developer; response within 2 working hours in shop hours |
| Other defects | Response and fix times by severity (document 10 §9) | High: next working day. Medium and Low: next release |
| Warranty period | Length, and what it covers | To be set in the contract |
| After warranty | Monthly maintenance agreement or pay per incident; who applies security updates | To be set in the contract |
| If the engagement ends | The client receives the repository, a full database export, the backup private key, the operations notebook and every account, and the developer's access is removed and all secrets rotated | Written into the contract |
| Change requests | How they are raised, estimated and charged | Written request; separate estimate; client approval before work |

### 8.2 Roadmap for deferred features

These were removed from v1 by the client's requirements update. The design keeps them possible: payments are recorded separately from sales and purchases and allocated to them, balances are calculated and never stored, and the reserved columns exist.

| Order | Feature | What it adds | Already prepared in v1 | Rough size |
|---|---|---|---|---|
| 1 | Credit sales and customer collections | Sell with part or no payment, due date, later collections with receipts, Customer Dues and Aging report, overdue figures on the dashboard | `payments` and `payment_allocations`; nullable `sales.due_date`; customer ledger view | 4–5 weeks |
| 2 | Supplier dues and later payments | Purchase with part or no payment, standalone supplier payments allocated to the oldest or a chosen purchase, Supplier Dues report, non-cash purchase payment | Same payment model; supplier ledger view | 3–4 weeks |
| 3 | Purchase discount and extra costs | Discount and transport or other costs on a purchase, spread across the phones' costs | `purchases.discount_minor` and `incidental_minor`; `devices.cost_minor` held separately from the purchase rate | 1–2 weeks |
| 4 | Supplier advances and opening balances | Pay a supplier ahead; carry a starting balance | Unallocated payment remainder; an opening payment kind | 1–2 weeks |
| 5 | Supplier return as credit | Return a phone for credit against future purchases instead of a refund | `supplier_returns.settlement` | 1 week |
| 6 | Purchase correction | Owner corrects a purchase total with a logged reason | Audit history with before and after values | 1–2 weeks |

Features 2 to 5 depend on each other less than on feature 1's groundwork; the order follows business value as described in the legacy specification.

### 8.3 Other candidates (not committed)

Raised in the legacy specification or by the open questions. Each needs a client decision before it is estimated.

| Candidate | Related question |
|---|---|
| VAT or tax on invoices | Q-01 |
| Used phones and trade-ins | Q-17 |
| Thermal receipt layout | Q-18 |
| Bangla interface and invoices | Q-22 |
| Expense register and net profit | — |
| Day closing and cash drawer count | — |
| Invoice by SMS, WhatsApp or email | — |
| Low-stock and aging notifications | — |
| Second branch with stock transfer | — |
