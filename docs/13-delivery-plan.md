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

| Phase | Documents | Gate | Who signs |
|---|---|---|---|
| P0 Baseline | Legacy specs restored, 00, 14 | Question list and defaults approved | Project owner |
| P1 Business | 01, 02 | Scope, deferred list and resolved contradictions agreed | Client |
| P2 Requirements | 03, 04, skeleton of 15 | Every demo command, screen, rule and test maps to a requirement or to an explicit dropped / deferred / changed entry | Project lead, QA |
| P3 Architecture | ADRs, 05, 09 | No module cycles; every NFR has a mechanism | Tech lead |
| P4 Detailed design | 06, 07, 08 | Confirm-sale and customer-return walked through tables and endpoints | Tech lead, backend |
| P5 Delivery | 10, 11, 12, 13 | UAT scenarios and restore drill defined | Client, project lead |
| P6 Closure | 15 complete, consistency pass | Zero orphans; every question answered or default accepted in writing | Client, project lead |

M0 may start once P3 is passed, because it builds no business behaviour. M1 onward needs P4.

## 3. Milestones

| Milestone | Scope | Duration | Depends on | Client review |
|---|---|---|---|---|
| M0 Foundation | Monorepo, CI pipeline, environments, database baseline, shared UI shell, shared contracts and domain packages | 2 weeks | P3 | Staging URL works; empty shell visible |
| M1 Access and settings | Login, sessions, users and permissions, business settings, audit history | 2 weeks | M0, P4 | Owner logs in, creates staff, sets business details |
| M2 Catalog and parties | Brands, models, variants, attribute lists, suppliers, customers | 2 weeks | M1 | Master data entered and edited as in the demo |
| M3 Purchasing and inventory | New purchase, purchase history and detail, device list and detail, stock overview, global IMEI search | 3 weeks | M2 | A purchase is entered and its phones appear in stock |
| M4 Sales and invoice | New sale with preview and confirm, invoice view, print and PDF, sales history | 3 weeks | M3 | A sale is made and the invoice printed on the shop printer |
| M5 Returns and adjustments | Customer return, exchange, sale cancellation, supplier return, stock adjustments, stock verification | 3 weeks | M4 | Each reversal is performed and checked against the demo |
| M6 Reports and dashboard | Six reports, dashboard, CSV and Excel exports, report printing | 2 weeks | M5 | Report figures checked against a known dataset |
| M7 Hardening | Load and concurrency tests on production-sized data, security review, accessibility and cross-browser passes, import tools, production environment, restore drill, rollback rehearsal | 3 weeks | M6 | Hardening report: every NFR measured |
| M8 UAT and cutover | Import rehearsal with the client's real files, UAT, fixes, training, cutover evening, first trading days | 2 weeks | M7 | UAT sign-off; go or no-go |
| Contingency | Not assigned to a milestone. Used for client response delays, UAT findings, import-data problems and defects found late | 4 weeks | — | Reported at each milestone review: weeks used, weeks left |

**Estimate: 22 weeks of work plus 4 weeks of contingency, 26 weeks in all, after the documentation gates.** This is an estimate, not a promised date. It assumes the team in section 5, client answers within 5 working days, and usable import files by the end of M6. The go-live date is fixed only at the M7 review.

### 3.1 First vertical slice

The largest risk is that the pieces work alone but not together. So the first thing proven end to end, thinly, is the path the business depends on:

sign in → create supplier → create product → record purchase → device and IMEI exist → stock shows it → create customer → preview sale → confirm sale → invoice → payment recorded → audit entry → nightly reconciliation passes

Each of M1 to M4 ends with this path working as far as that milestone reaches, through the real web app, API and database on staging, as an automated end-to-end test. By the end of M4 the whole path runs. Screens outside the path may still be rough at that point; the path may not be.

```mermaid
gantt
  title Brother Telecom v1 delivery (illustrative start)
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  excludes weekends

  section Foundation
  M0 Foundation                         :m0, 2026-12-07, 2w

  section Core
  M1 Access and settings                :m1, after m0, 2w
  M2 Catalog and parties                :m2, after m1, 2w

  section Stock
  M3 Purchasing and inventory           :m3, after m2, 3w

  section Selling
  M4 Sales and invoice                  :m4, after m3, 3w
  M5 Returns and adjustments            :m5, after m4, 3w

  section Insight
  M6 Reports and dashboard              :m6, after m5, 2w

  section Go-live
  M7 Hardening                          :m7, after m6, 3w
  M8 UAT and cutover                    :m8, after m7, 2w
  Earliest go-live                      :milestone, after m8, 0d
  Contingency (4 weeks)                 :crit, cont, after m8, 4w
```

## 4. Work breakdown

Each row lists the work for the API (`apps/api`), the web app (`apps/web`) and tests. Requirement groups are defined in [03-srs.md](03-srs.md); tables in [06-database-design.md](06-database-design.md).

### M0 Foundation

| Area | Work |
|---|---|
| Repository | **Done on branch `v2` (2026-11-29):** pnpm workspace with `apps/web`, `apps/api`, `packages/contracts`, `packages/domain`, `packages/config`; folder structure; lint, format, typecheck, commit and unused-code rules; module dependency-rule check; CI and security workflow definitions (documents 16 and 17, ADR-0018). Remaining: branch protection on GitHub |
| API | NestJS skeleton; infrastructure modules `db`, `clock`, `idempotency`, `numbering`; error format; request ID and logging; health endpoints; migration tooling; tables `document_counters`, `idempotency_keys`, `audit_log`, `files` |
| Web | Next.js skeleton; application shell, navigation, page header, UI kit, date picker, selects, tables and dialogs ported from the demo with its layout CSS; API client and query layer |
| Domain package | Money, date, mobile and IMEI functions ported from the demo with their unit tests |
| Tests | Vitest, API integration harness with PostgreSQL, Playwright with API seeding; layout baselines for the empty shell |
| Operations | CI pipeline, Docker images, staging environment, secrets, uptime monitor |

### M1 Access and settings

| Area | Work |
|---|---|
| API | `iam`: login, logout, sessions, lockout, users, permissions, password change and reset. `settings`: business details, payment methods, invoice text, low-stock and aging settings, invoice prefix and counter. `audit`: write on every change, list and export. `files`: logo upload. Tables `users`, `user_permissions`, `sessions`, `business_settings`, `payment_methods` |
| Web | Login screen; account menu; Settings sections: Business details, Invoice & payments, Inventory settings, Users & permissions, Audit history; access-denied state; route guards; "Manage tabs" preferences |
| Tests | FR-AUTH, FR-SET and FR-AUD requirements; every route checked as Owner, staff and staff with purchase permission; lockout and session expiry; audit rows cannot be changed |

### M2 Catalog and parties

| Area | Work |
|---|---|
| API | `catalog`: brands, models, variants, attribute value lists, product images. `parties`: suppliers and customers with normalised unique mobile. Tables `brands`, `models`, `variants`, `attribute_values`, `suppliers`, `customers` |
| Web | Products (models grid, brands, variants, model detail and dialogs); Suppliers list, profile and dialog; Customers list, profile and dialog; CSV export of lists |
| Tests | FR-CAT, FR-SUP and FR-CUS requirements; uniqueness rules; deactivate instead of delete; edit conflict handling (stale version); staff restrictions |

### M3 Purchasing and inventory

| Area | Work |
|---|---|
| API | `purchasing`: create purchase with inline supplier and product creation in one transaction, history, detail. `inventory`: devices, IMEI uniqueness, device events, list with filters, stock overview, model stock, IMEI search. `payments`: record and allocate the Cash supplier payment. Tables `purchases`, `purchase_lines`, `devices`, `device_imeis`, `device_events`, `payments`, `payment_allocations` |
| Web | New purchase form (supplier box, one card per phone, summary); purchase history and detail with print; Inventory (All devices, Stock overview, model stock, device detail with timeline); top-bar IMEI search; inventory and purchase CSV |
| Tests | FR-PUR and FR-INV requirements; IMEI check digit and uniqueness across both slots and history; duplicate bill number; staff with purchase permission cannot create suppliers or products; cost and supplier hidden from staff; replayed save creates one purchase |

### M4 Sales and invoice

| Area | Work |
|---|---|
| API | `sales`: preview (no writes), confirm with device locking, invoice numbering, customer and business snapshots, discount split, sale receipt payment; history scoped to the seller for staff; invoice document. Tables `sales`, `sale_lines` |
| Web | New sale form (customer box, cascading phone picker, payment box, summary); invoice preview dialog; invoice view; print; PDF with the ported renderer and fonts; sales history and detail; "Sell" shortcuts from inventory |
| Tests | FR-SAL and FR-PAY requirements; discount split to the poisha; full-payment rule; parallel sale of one IMEI gives exactly one success; parallel sales give gapless invoice numbers; preview never consumes a number; PDF text and print parity; staff see only their own invoices |

### M5 Returns and adjustments

| Area | Work |
|---|---|
| API | `sales`: customer return with refund, exchange link, cancellation with refund and stock restore. `purchasing`: supplier return with refund. `inventory`: adjustments (quarantine, release, write off, recover), stock verification sessions. Tables `customer_returns`, `sale_cancellations`, `supplier_returns`, `stock_adjustments`, `stock_verifications`, `stock_verification_scans` |
| Web | Return dialog with IMEI verification; exchange flow into a linked new sale; cancel-sale dialog; stock action and supplier-return dialogs; Adjustments tab; Stock verification tab; linked returns on the sale detail; optional payment detail fields on refunds |
| Tests | FR-RET, FR-SAL (cancellation), FR-PUR (supplier return) and FR-INV (adjustments, verification) requirements; every allowed and every forbidden device and sale status transition; refund limits; date ordering rules; Owner-only enforcement |

### M6 Reports and dashboard

| Area | Work |
|---|---|
| API | `reporting`: views `v_financial_events`, `v_stock_summary`, `v_supplier_ledger`, `v_customer_ledger`; six report endpoints with filters and totals; dashboard figures; streamed CSV and Excel exports with permission filtering; nightly reconciliation job |
| Web | Reports screen (Stock Summary, Stock Aging, Purchase, Sales, Gross Profit, Daily Payment Summary) with search, filters, sorting, print, Excel and CSV; Dashboard (period selector, five cards, activity chart, recent lists, low stock, aging stock, quick actions); supplier and customer profile figures |
| Tests | FR-RPT and FR-DSH requirements; each report total checked against a fixed dataset with sales, returns, cancellations and write-offs; export contents per role; 50,000-row export; reconciliation job detects a planted fault |

### M7 Hardening

| Area | Work |
|---|---|
| Quality | Load test on production-sized data against the NFR-PERF and NFR-CAP targets; full concurrency suite; accessibility pass; cross-browser pass; security review against [09-security.md](09-security.md); dependency audit |
| Migration | Import screens and templates for suppliers, catalog, customers and opening stock with dry run and error report ([12-data-migration-cutover.md](12-data-migration-cutover.md)); rehearsal with the client's real files |
| Operations | Production environment; backups; alerts tested; restore drill; rollback rehearsal ([11-deployment-operations.md](11-deployment-operations.md)) |

Exit: every NFR in document 04 has a measured result; the restore drill met the recovery time; the rollback was rehearsed; no open Critical or High defect.

### M8 UAT and cutover

| Area | Work |
|---|---|
| Rehearsal | Full import of the client's real files on staging, reconciled and signed (document 12 §7) |
| Acceptance | UAT in staging by the Owner and one staff member against every scenario in document 10 §6; fixes; retest |
| Readiness | Training; user guide (one page per workflow); paper outage book and procedure rehearsed (document 11 §11); support and ownership terms signed (§8.1) |
| Go-live | Cutover evening, day-0 support, 14 days of close support, acceptance meeting |

Exit: UAT signed; cutover checklist complete; every open question in document 14 answered or its default accepted in writing.

## 5. Team

| Role | Responsibility | Allocation |
|---|---|---|
| Project lead / business analyst | Client contact, scope, question log, reviews, UAT, cutover | Part time throughout |
| Tech lead / solution architect | Architecture, ADRs, code review, database design, release approval | Part time; full time in M0, M7 and M8 |
| Backend engineer | `apps/api`, `packages/domain`, migrations, integration tests | Full time |
| Frontend engineer | `apps/web`, `packages/contracts`, end-to-end and layout tests | Full time |
| QA engineer | Reviews acceptance criteria, API contracts and database rules before they are built; writes the financial, concurrency and import test cases from documents 03 and 10; exploratory testing; UAT support | Quarter time in M0 and M1; half time from M2; full time in M7 and M8 |
| DevOps | Environments, pipeline, backups, monitoring | Tech lead's time in M0, M7 and M8; on call otherwise |
| Client: Owner | Answers questions, reviews each milestone, supplies data, UAT, go or no-go | About 2 hours per milestone; 3 days in M8 |

One person may hold more than one role. The durations assume at least one full-time backend and one full-time frontend engineer.

## 6. Definition of done

A requirement is done when:

- [ ] The behaviour matches its FR in 03 and, where the demo covers it, the demo
- [ ] Server-side permission and validation are in place; the web form uses the same shared schema
- [ ] Unit tests cover the rules; an API integration test covers the endpoint; the affected workflow has an end-to-end test
- [ ] Every change to data writes an audit entry
- [ ] The traceability matrix row links requirement, endpoint, table and test case
- [ ] Layout checked at 390, 1280 and 1366 px; no screenshot baseline changed without review
- [ ] Lint, typecheck and all tests pass in CI; code reviewed by a second person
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
| RISK-12 | A key team member becomes unavailable | Medium | Medium | Code review by a second person on everything; documents kept current; pipeline and runbooks written down |
| RISK-13 | Estimates are too low for returns and exchange, the most intricate rules | Medium | Medium | M5 has three weeks; rules are already specified and tested in the demo; M7 holds contingency |
| RISK-14 | Staff resist the change or enter data inconsistently | Medium | Medium | Screens keep the demo's confirmed layout; training on staging; one-page guides; developer on site or on call on day 0 |
| RISK-15 | Hosting account, domain or budget not arranged in time (Q-21) | Medium | Medium | Raised at P5; staging runs on the developer's account until the client's is ready |

The risk list is reviewed at every milestone review.

## 8. After v1

### 8.1 Warranty and support

- 14 days of close support after go-live, with a daily check of backups and the reconciliation job in the first week.
- Defects against the signed requirements are fixed without charge for an agreed warranty period.
- Change requests are estimated separately.

The software is not finished when the deployment succeeds. These points are agreed in writing before the M8 go or no-go `[ASSUMED Q-30]`:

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
