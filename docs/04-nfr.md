# 04. Non-functional requirements

This document sets the measurable quality targets for the production system. Functional behaviour is in [03-srs.md](03-srs.md). The mechanisms that meet these targets are in [05-architecture.md](05-architecture.md), [09-security.md](09-security.md) and [11-deployment-operations.md](11-deployment-operations.md); how each is tested is in [10-test-strategy.md](10-test-strategy.md).

## 1. Sizing assumptions

All targets are set for one shop.

| Dimension | Planning figure | Basis |
|---|---|---|
| Named user accounts | Up to 10 | One Owner plus sales staff |
| Concurrent users | Up to 10 | Every account active at once |
| Transactions per day | Up to 500 (sales, purchases, returns, adjustments together) | "A few hundred" with headroom |
| Devices on record | Up to 100,000 over 5 years | Tens of thousands, with headroom |
| Devices in stock at once | Up to 5,000 | |
| Customers | Up to 50,000 | One per sale at worst |
| Suppliers | Up to 500 | |
| Catalog | Up to 2,000 variants | |

"Shop hours" means 09:00–23:00 Asia/Dhaka, every day.

Unless stated, performance targets are measured at the server on the production-sized staging dataset (100,000 devices, 80,000 sales) with 10 concurrent users.

## 2. Performance (`PERF`)

| ID | Requirement | Target | How verified |
|---|---|---|---|
| NFR-PERF-01 | A workspace screen is usable after navigation | ≤ 2.5 s at the 75th percentile on a mid-range laptop over a 10 Mbps connection; ≤ 1 s for navigation between screens after first load | Lighthouse run in CI against staging; Playwright timing on the main screens |
| NFR-PERF-02 | List and detail read endpoints respond quickly | 95th percentile ≤ 300 ms | Load test (k6) against staging dataset |
| NFR-PERF-03 | Save endpoints (confirm sale, save purchase, return, cancel, adjust) respond quickly | 95th percentile ≤ 800 ms for a sale of up to 10 phones or a purchase of up to 50 phones | Load test |
| NFR-PERF-04 | Global IMEI search returns results while typing | 95th percentile ≤ 200 ms from 3 typed digits, across all devices and both IMEI slots | Load test; query plan review |
| NFR-PERF-05 | Reports and dashboard load for a 12-month date range | 95th percentile ≤ 3 s | Load test per report |
| NFR-PERF-06 | CSV and Excel exports complete | ≤ 30 s for 50,000 rows, streamed so memory stays flat | Integration test with a generated dataset |
| NFR-PERF-07 | Invoice preview, PDF download and print are ready | ≤ 3 s for a 10-line invoice | Playwright timing |
| NFR-PERF-08 | Simultaneous sales do not block each other | 10 parallel confirm-sale requests on different devices all finish within the NFR-PERF-03 target | Concurrency test |

## 3. Availability and recovery (`AVL`)

| ID | Requirement | Target | How verified |
|---|---|---|---|
| NFR-AVL-01 | The system is available during shop hours | ≥ 99.0% per month during shop hours (09:00–23:00, about 420 hours a month, so at most about 4 hours of unplanned downtime). This is what one application server with a 4-hour recovery time can honestly meet: a single serious failure uses the whole month's allowance | Uptime monitor report |
| NFR-AVL-02 | Data loss after a failure is bounded (recovery point) | ≤ 15 minutes for every failure the provider can recover from. If the whole provider account is lost, recovery is from the nightly off-site backup and up to one trading day of entries is lost (accepted risk RISK-21, document 13) | Database point-in-time recovery enabled; restore drill |
| NFR-AVL-03 | Service is restored after a failure (recovery time) | ≤ 4 hours | Timed restore drill |
| NFR-AVL-04 | Planned maintenance does not interrupt trading | Done outside shop hours; ≤ 5 minutes of downtime per release | Release log |
| NFR-AVL-05 | The user knows when the connection is lost | A visible "connection lost" state within 5 s; no form data is lost; the save can be retried | Playwright test with the network cut |
| NFR-AVL-06 | A retried or double-clicked save never creates a second record | Zero duplicates for a repeated idempotency key | Integration and concurrency tests |
| NFR-AVL-07 | One phone can never be sold twice | Of N parallel sales of the same IMEI, exactly one succeeds | Concurrency test |
| NFR-AVL-08 | Invoice numbers are unique and have no gaps | Zero duplicates and zero gaps under parallel sales and failed saves | Concurrency test |
| NFR-AVL-09 | The database survives the failure of one database server | One primary and two standbys in separate zones, one of them synchronous. Automatic switch-over within 2 minutes with no committed transaction lost | Switch-over drill on staging while sales are being entered (TC-X-24) |

Offline operation is not required. When the system or the shop's internet is down, the shop trades on paper using the outage procedure in document 11 §11.

**What the standbys do and do not do.** The two standby databases protect against a database server or zone failing. They do not protect against a wrong or malicious change, because every change is copied to them within moments, nor against losing the provider account. Point-in-time recovery and the nightly off-site backup (NFR-AVL-02, NFR-OPS-06) therefore remain, unchanged.

**Accepted risk.** The database is now protected against a single failure, but production still runs on one application server with no automatic failover (ADR-0015). A higher availability target needs a second server and a tested failover, at higher monthly cost. The client chooses between the two in writing (sign-off sheet, Q-20); until then the single-server target above applies.

## 4. Security (`SEC`)

Detail and the threat model are in [09-security.md](09-security.md).

| ID | Requirement | Target | How verified |
|---|---|---|---|
| NFR-SEC-01 | All traffic is encrypted | HTTPS only, TLS 1.2 or later, HSTS enabled; HTTP redirects to HTTPS | SSL scan of production |
| NFR-SEC-02 | Passwords are stored safely | argon2id hash; minimum 10 characters; never logged or returned | Code review; unit test |
| NFR-SEC-03 | Sessions expire | Owner: 30 minutes idle, 12 hours absolute. Staff: 2 hours idle, 7 days absolute. Cookie is HttpOnly, Secure, SameSite=Strict. Values are constants in code; the single definition is document 09 §2.4 | Integration test with an injected clock |
| NFR-SEC-04 | Password guessing is limited without letting anyone shut a user out | Throttling per account and address, per address and per account as defined in document 09 §2.5. No account lockout; an Owner is slowed, never refused. At most 4 password verifications at once | Integration tests TC-AUTH-02, 15, 20 |
| NFR-SEC-05 | Every request is authorised on the server | 100% of endpoints declare a required permission; a request without it returns 403 | Automated test that walks every route as each role |
| NFR-SEC-06 | Staff never receive cost, supplier or profit data | These fields are absent from every API response and export for a user without the permission | Automated test comparing responses per role |
| NFR-SEC-07 | Deactivating a user takes effect at once | Their next request is rejected | Integration test |
| NFR-SEC-08 | The audit history cannot be changed | No update or delete is possible, including by the application's database account | Database test |
| NFR-SEC-09 | Backups and stored files are protected | Encrypted at rest; backup storage is in a separate account from production | Configuration review |
| NFR-SEC-10 | Secrets stay out of the code | No secret in the repository or in images; secret scanning in CI | CI check |
| NFR-SEC-11 | Known vulnerable dependencies are not shipped | No high or critical advisory open at release | Dependency audit in CI |
| NFR-SEC-12 | Uploaded files are safe | PNG, JPEG or WebP only, ≤ 2 MB, re-encoded on upload | Integration test |

## 5. Usability and compatibility (`USE`)

| ID | Requirement | Target | How verified |
|---|---|---|---|
| NFR-USE-01 | Supported browsers | Current and previous major version of Chrome, Edge, Firefox and Safari, on Windows, macOS, Android and iOS | Playwright on Chromium, Firefox and WebKit |
| NFR-USE-02 | The layout works at every supported width | No horizontal page scroll and no clipped controls at 320, 360, 390, 480, 768, 820, 1024, 1280, 1366, 1440 and 1920 px; wide tables scroll inside their own container | Playwright layout specs carried over from the demo |
| NFR-USE-03 | Laptop screens use the compact layout | Compact density from 1024 to 1920 px wide, and on wider screens up to 900 px tall: 224 px sidebar (56 px collapsed), 48 px header, 30 px inputs, 28 px buttons; at 1366×768 the dashboard shows 5 metric cards in one row | Screenshot baselines at 1280 and 1366 px |
| NFR-USE-04 | Small screens use the mobile layout | Below 1024 px the sidebar is an off-canvas drawer; forms stack; the checkout summary sits beside the form only from 900 px of available width | Screenshot baseline at 390 px |
| NFR-USE-05 | Invoices print correctly | A4 portrait, one invoice per print job, no navigation or buttons on paper, identical content to the PDF. Printed through the browser's print dialog, so it works with any printer installed on the computer, connected by cable or Bluetooth. No thermal receipt layout and no direct printer control | Print-layout test; manual check on the shop printer |
| NFR-USE-06 | Invoice PDFs are usable | A4, selectable text, embedded Outfit font, shop logo, file under 500 KB | PDF text-extraction test |
| NFR-USE-07 | Reports and lists print in full | Printing includes every row, not only the visible page | Print-layout test |
| NFR-USE-08 | Basic accessibility | Keyboard operation of every action; visible focus; labelled form fields; dialogs trap and return focus; text contrast ≥ 4.5:1; reduced-motion preference respected | axe checks in Playwright; keyboard walkthrough |
| NFR-USE-09 | Language and formats | English interface; money as `৳` with `en-BD` grouping on screen and `BDT` on documents; dates as `29 Nov 2026`, entered as DD/MM/YYYY; all dates in Asia/Dhaka | Unit tests of formatters; wording spec |
| NFR-USE-10 | Barcode scanners work | Any scanner that acts as a keyboard, by USB or Bluetooth, set to send Enter after the code. It opens phone boxes on New purchase, adds phones on New sale, opens a phone from the top-bar search, confirms a return and feeds stock verification. No driver, pairing screen or setting inside the system | E2E tests that type a code followed by Enter at scanner speed; manual check with the shop's own scanner before go-live |
| NFR-USE-11 | Errors are clear | Every rejected save states what is wrong and which field, in plain English; no raw technical error is shown | Review of the error catalogue in 03; e2e tests |

## 6. Capacity (`CAP`)

| ID | Requirement | Target | How verified |
|---|---|---|---|
| NFR-CAP-01 | Concurrent users | 10 active users with all performance targets met | Load test |
| NFR-CAP-02 | Data volume | 100,000 devices, 80,000 sales, 50,000 customers with all performance targets met | Load test on generated dataset |
| NFR-CAP-03 | Daily throughput | 500 transactions a day, with bursts of 5 saves per second | Load test |
| NFR-CAP-04 | Storage growth | Database under 20 GB and file storage under 5 GB after 5 years | Estimate from the staging dataset; monthly monitoring |
| NFR-CAP-05 | Purchase size | One purchase of up to 200 phones saves within 5 s | Integration test |
| NFR-CAP-06 | Server size | Targets are met on one application server with 2 vCPU and 4 GB RAM `[ASSUMED Q-21]` | Load test on that size |

## 7. Operations (`OPS`)

| ID | Requirement | Target | How verified |
|---|---|---|---|
| NFR-OPS-01 | Requests are traceable | Structured JSON logs; every request and audit entry carries the same request ID; no passwords or session tokens in logs | Log review |
| NFR-OPS-02 | Health is observable | Liveness and readiness endpoints on web and API; checked every minute from outside | Monitor configuration |
| NFR-OPS-03 | Failures raise alerts | Alert within 5 minutes for: a scheduled job overdue (the worker has stopped), application-server disk above 80%, site down, error rate above 2% for 5 minutes, database or disk above 80%, backup failure, reconciliation failure. Sent to the Owner and the developer | Alert test in staging |
| NFR-OPS-04 | Application errors are captured | Every unhandled error is recorded with request ID, user ID and release version | Error-tracking dashboard |
| NFR-OPS-05 | Data integrity is checked daily | A nightly job re-checks stock, sale, payment and invoice-number consistency and alerts on any mismatch | Job run log; test with a planted fault |
| NFR-OPS-06 | Backups exist | Continuous point-in-time recovery plus a nightly full dump kept off-site for 30 days | Backup report |
| NFR-OPS-07 | Backups are proven to restore | A restore drill every quarter and before go-live, with the time taken recorded | Drill record |
| NFR-OPS-08 | Data is retained correctly | Business records and audit history: kept for the life of the system, never deleted. Sessions: removed 30 days after expiry. Idempotency keys: removed after 30 days. Application logs: 90 days | Scheduled-job tests |
| NFR-OPS-09 | Releases are repeatable | One-command deploy from CI; rollback to the previous release in ≤ 15 minutes | Release rehearsal in staging |

## 8. Maintainability (`MNT`)

| ID | Requirement | Target | How verified |
|---|---|---|---|
| NFR-MNT-01 | Code is type-safe and consistent | TypeScript strict mode; zero lint and type errors on the main branch | CI |
| NFR-MNT-02 | Business rules are tested | ≥ 90% line coverage in `packages/domain`; every FR group has at least one API integration test | Coverage report; traceability matrix |
| NFR-MNT-03 | Database changes are controlled | Every schema change is a versioned, reviewed migration; no manual changes to production | Migration history table |
| NFR-MNT-04 | Nothing merges untested | Lint, typecheck, unit, integration and e2e must pass before merge | Branch protection |
| NFR-MNT-05 | Module boundaries hold | No import that breaks the dependency rules in 05 | Dependency-rule check in CI |
| NFR-MNT-06 | Supported runtimes | Node.js 24 and PostgreSQL 17 in every environment (development, CI, staging, production). A new major is adopted everywhere at once, in its own pull request, while both remain within vendor support | CI matrix; quarterly review |
| NFR-MNT-07 | Documentation stays current | A change to behaviour, schema or an endpoint updates documents 03, 06 or 07 in the same pull request | Pull-request checklist |

## 9. Dependencies on open questions

| Question | NFRs affected |
|---|---|
| Q-16 users and shared devices | NFR-SEC-03, sizing |
| Q-18 printers | NFR-USE-05 |
| Q-19 offline operation | NFR-AVL-05 |
| Q-20 backup and downtime | NFR-AVL-02, NFR-AVL-03, NFR-OPS-03, NFR-OPS-06 |
| Q-21 hosting budget | NFR-CAP-06 |
| Q-22 language | NFR-USE-09 |
