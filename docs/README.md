# Brother Telecom production system: document set

This folder defines the production rebuild of the Brother Telecom shop management system. The client confirmed the workflow using the demo, which is kept on the `main` branch at the tag `demo-v1-confirmed` (commit `15b56a7`). This branch, `v2`, holds the production system. The demo is the behavioural and visual reference; these documents are the specification for building it properly.

No production code is written until the gates in [13-delivery-plan.md](13-delivery-plan.md) are passed.

## Fixed decisions

| Topic | Decision |
|---|---|
| Stack | Next.js web app + NestJS REST API (modular monolith) + PostgreSQL, all TypeScript |
| V1 scope | Exactly the confirmed demo behaviour, designed so deferred features can return without a redesign |
| Deferred (not in v1) | Credit sales, customer collections, supplier dues and later payments, purchase discount and extra costs, supplier advances and opening balances, supplier return as credit, payment by bank transfer or mobile wallet |
| Payment | Cash only, for every sale, purchase and refund |
| Team | One developer working with AI assistance |
| Scale | One shop, one stock location. No branch or tenant keys |
| Locale | BDT, Asia/Dhaka, English interface |

## Documents and reading order

| # | Document | Audience | Status |
|---|---|---|---|
| 01 | [Business analysis and BRD](01-business-analysis-and-brd.md) | Client, project lead | Draft |
| 02 | [Product requirements (PRD)](02-prd.md) | Client, design, engineering | Draft |
| 03 | [Software requirements (SRS)](03-srs.md) | Engineering, QA | Draft |
| 04 | [Non-functional requirements](04-nfr.md) | Engineering, operations | Draft |
| 05 | [Architecture: system, application, HLD](05-architecture.md) | Engineering | Draft |
| 06 | [Database design](06-database-design.md) | Backend, database | Draft |
| 07 | [API specification](07-api-specification.md) and [openapi.yaml](api/openapi.yaml) | Frontend, backend | Draft |
| 08 | [Low-level design](08-lld.md) | Backend | Draft |
| 09 | [Security](09-security.md) | Engineering, operations | Draft |
| 10 | [Test strategy](10-test-strategy.md) | QA, engineering | Draft |
| 11 | [Deployment and operations](11-deployment-operations.md) | Operations | Draft |
| 12 | [Data migration and cutover](12-data-migration-cutover.md) | Project lead, client | Draft |
| 13 | [Delivery plan](13-delivery-plan.md) | Project lead, client | Draft |
| 14 | [Decisions and open questions](14-decisions-and-open-questions.md) | Client, project lead | Draft |
| 14a | [Client sign-off sheet](14a-client-sign-off-sheet.md) | Client | To send. Generated from 14 with `pnpm docs:signoff` |
| 15 | [Traceability matrix](15-traceability-matrix.md) | QA, project lead | Draft |
| 16 | [Engineering standards](16-engineering-standards.md) | Everyone who writes code | In force |
| 17 | [Technology stack](17-tech-stack.md) | Engineering, operations | In force |
| — | [adr/](adr/) | Engineering | Draft |
| — | [reviews/](reviews/) | Engineering, project lead | Design review of 2026-11-30 with its response, the security review of 2026-11-30, the database and architecture review of 2026-11-30, and the staged edge-case review |
| — | [legacy/](legacy/) | Reference only | Superseded |

"Draft" means written and internally consistent but not yet reviewed by the client. Every assumption that still needs a client answer is marked inline as `[ASSUMED Q-nn]` and listed in document 14.

Client readers need 01, 02, 12, 13, 14 and 14a. Engineers start at 03 and read through 09, and follow 16 when writing code.

## Identifier conventions

Each fact has one home. Other documents refer to it by ID instead of restating it.

| Prefix | Meaning | Defined in | Format |
|---|---|---|---|
| `BG-` | Business goal | 01 | `BG-01` |
| `BR-` | Business rule | 01 | `BR-<AREA>-nn` |
| `UC-` | Use case | 02 | `UC-nn` |
| `SCR-` | Screen | 02 | `SCR-<MOD>-nn` |
| `FR-` | Functional requirement | 03 | `FR-<MOD>-nnn` |
| `NFR-` | Non-functional requirement | 04 | `NFR-<CAT>-nn` |
| `ADR-` | Architecture decision | adr/ | `ADR-00nn` |
| `TBL-` | Database table | 06 | `TBL-<table_name>` |
| `API-` | Endpoint | 07 | `API-<MOD>-nn` |
| `TC-` | Test case | 10 | `TC-<MOD>-nn` |
| `Q-` | Open question for the client | 14 | `Q-nn` |

Module codes (`<MOD>` and `<AREA>`):

| Code | Module |
|---|---|
| `AUTH` | Login, sessions, users, permissions |
| `SET` | Business settings |
| `SUP` | Suppliers |
| `CUS` | Customers |
| `CAT` | Product catalog (brand, model, variant) |
| `INV` | Inventory: devices, adjustments, stock verification |
| `PUR` | Purchases and supplier returns |
| `SAL` | Sales, invoices, cancellation |
| `RET` | Customer returns and exchanges |
| `PAY` | Payments and refunds |
| `RPT` | Reports and exports |
| `DSH` | Dashboard |
| `AUD` | Audit history |
| `MIG` | Data import |
| `GEN` | Rules that apply to every module |
| `X` | Cross-cutting test cases (`TC-X-nn`) only |

Other local numbering: client UAT scenarios `U-nn` (document 10); confirmed decisions `D-nn` and demo contradictions `C-nn` (document 14); reconciliation assertions `R-nn` (document 06); delivery risks `RISK-nn` (document 13).

NFR categories (`<CAT>`): `PERF`, `AVL`, `SEC`, `USE`, `CAP`, `OPS`, `MNT`.

## Glossary

| Term | Meaning |
|---|---|
| Brand / Model / Variant | Catalog levels. A variant is one sellable combination of a model: ROM (storage), RAM, colour and optional region |
| Device | One physical phone, identified by IMEI. Stock is counted in devices, never in quantities |
| IMEI | 15-digit handset identifier with a Luhn check digit. Unique across both IMEI slots of every device ever recorded |
| Purchase rate | What the shop paid the supplier for one device. Becomes the device's acquisition cost |
| Target price | The selling price the Owner hopes to get for one specific device. Set at purchase |
| Opening stock | The phones the shop already owned at go-live, loaded from a file as a batch. Not a purchase: no payment is recorded for it |
| Outage sale | A sale written on paper while the system was unavailable and entered afterwards by the Owner, keeping its paper number and date |
| Approval | An Owner's password and authenticator code entered on a staff member's screen to allow one sale below the staff price limit |
| Step-up | Entering the password again inside a signed-in session before a sensitive action |
| Void | Undoing a return, a purchase or a supplier return on the day it was entered. The original stays, marked voided, with a reversal entry that cancels its payment |
| Reversal | The payment entry that cancels the payment of a voided document. It is not money that moved and is in no cash total |
| Voided (device status) | A phone whose purchase was voided or whose opening-stock import was undone. Counted nowhere; its IMEI is free again |
| Correction | An Owner's change to the IMEI, IMEI 2 or variant of a phone that has never been sold; for an opening-stock phone also its cost or supplier |
| Suggested price | An optional reference price on a variant. Display only |
| In Stock | Device is available to sell |
| Sold | Device is on a completed sale |
| Quarantined | Device is held for inspection (after a customer return or by Owner action) and cannot be sold |
| Written Off | Device removed from sellable stock as a loss |
| Returned to Supplier | Device sent back to the supplier. Terminal state |
| Invoice | The customer-facing document of a sale. One sale has one invoice number |
| Snapshot | A copy of customer, business and cost details stored on the sale at confirmation, so later edits do not change old invoices |
| Customer return | A sold device comes back and the customer is refunded |
| Exchange | A customer return and a replacement sale recorded together. The return value is taken off the replacement's price and only the difference is paid in Cash |
| Exchange credit | The part of a return value set against the replacement sale in an exchange, instead of being paid out |
| Standby database | A copy of the database kept in step with the main one, which takes over if the main one fails. It is not a backup |
| Cancellation | Reversal of a whole sale that has had no returns; stock is restored and the payment refunded |
| Poisha | 1/100 of a taka. All money is stored as whole poisha |
| Owner | Full-access role |
| Sales Staff | Restricted role: sells, maintains customers, sees only their own invoices, never sees cost, supplier or profit |
| Business date | The shop-local calendar date (Asia/Dhaka) a transaction belongs to |
| Idempotency key | A unique value sent with a save request so a retried request cannot create a second record |

## Source of truth in the demo

Paths below are in the demo at the tag `demo-v1-confirmed`. Read a file with `git show demo-v1-confirmed:<path>`.

| Topic | Demo file |
|---|---|
| Current confirmed behaviour | `README.md` (repo root) |
| Entities, enums, commands | `src/domain/types.ts` |
| Rules, validations, calculations | `src/domain/engine.ts` |
| Settlement and customer rules | `src/domain/customers.ts` |
| Integrity checks | `src/domain/validation.ts` |
| Screens | `src/features/*.tsx`, `src/components/shell.tsx` |
| Acceptance behaviour | `tests/*.test.ts`, `tests/browser/*.spec.ts` |
