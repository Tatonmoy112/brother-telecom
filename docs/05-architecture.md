# 05. Architecture: system, application and high-level design

This document gives three views of one system: how it sits in its environment (Part A), how the code is organised (Part B), and how the main flows work end to end (Part C). Each significant choice has an ADR in [adr/](adr/); this document shows how the choices fit together. Tables are in [06-database-design.md](06-database-design.md), endpoints in [07-api-specification.md](07-api-specification.md), step-level logic in [08-lld.md](08-lld.md).

## Architecture in one paragraph

A Next.js web application talks to a NestJS REST API under the same web address. The API is a modular monolith: one deployable process, split into modules with enforced boundaries. All business rules run in the API inside PostgreSQL transactions; the browser only displays and collects. Pure rule functions (IMEI check, mobile normalisation, discount allocation, invoice document building) live in a shared package used by both sides. Files (logo, product images) are in object storage. There is no message queue, cache server or microservice: the load is one shop.

## Part A. System architecture

### A.1 Context

```mermaid
flowchart TB
    Owner([Owner]) --> Web
    Staff([Sales Staff]) --> Web
    Scanner[IMEI scanner<br/>types like a keyboard] -.-> Web
    Printer[A4 printer] <-.- Web
    subgraph System["Brother Telecom system"]
        Web[Web application]
        API[API]
        DB[(PostgreSQL)]
        Files[(Object storage)]
        Web --> API
        API --> DB
        API --> Files
    end
    Ops([Operator]) --> Mon[Monitoring and alerts]
    API --> Mon
    DB --> Bak[(Off-site backups)]
```

No external business systems are integrated in version 1: no payment gateway, SMS, email or accounting link.

### A.2 Containers

```mermaid
flowchart LR
    Browser["Browser<br/>(React app, jsPDF)"]
    subgraph VM["Application server (Docker)"]
        Proxy["Reverse proxy<br/>TLS, /api routing, headers"]
        WebC["web<br/>Next.js"]
        ApiC["api<br/>NestJS"]
        Worker["worker<br/>same image as api,<br/>scheduled jobs"]
    end
    PG[("Managed PostgreSQL cluster<br/>primary + 2 standbys<br/>automatic switch-over<br/>point-in-time recovery")]
    S3[("S3-compatible storage")]
    Browser -- HTTPS --> Proxy
    Proxy -- "/" --> WebC
    Proxy -- "/api" --> ApiC
    ApiC --> PG
    Worker --> PG
    ApiC --> S3
    Worker --> S3
```

| Container | Technology | Responsibility |
|---|---|---|
| Browser app | React 19, TanStack Query, jsPDF | Screens, forms, client-side validation for fast feedback, invoice PDF rendering, print |
| `web` | Next.js (App Router) | Serves the application shell and static assets. Holds no business logic and no database access |
| `api` | NestJS on Node.js 24 | Authentication, authorisation, all business rules, transactions, reports, exports |
| `worker` | Same image as `api`, started in worker mode | Nightly reconciliation, purge of expired sessions and idempotency keys, off-site backup dump |
| PostgreSQL | PostgreSQL 17, managed high-availability cluster: one primary and two standbys in separate zones, one synchronous | System of record. The API uses the cluster's single read-write address, so a switch-over needs no configuration change |
| Object storage | S3-compatible | Logo, product images, import files, backup dumps (separate bucket and account) |
| Reverse proxy | Caddy | TLS, routing `/api` to `api` and everything else to `web`, security headers |

Serving web and API under one origin means cookies are first-party and no cross-origin configuration is needed.

### A.3 Environments

| Environment | Purpose | Data |
|---|---|---|
| Local | Development | Docker Compose: PostgreSQL and a local S3-compatible store; demo fixtures |
| Staging | Client review and UAT | Demo fixtures, then a copy of the client's import files |
| Production | The shop | Real data |

Details are in [11-deployment-operations.md](11-deployment-operations.md).

### A.4 How the non-functional requirements are met

| Requirement area | Mechanism |
|---|---|
| NFR-PERF | Indexed queries (06 §4); server-side paging; reports aggregate in SQL; no N+1 queries (one query per list with joins) |
| NFR-AVL (data safety) | Managed database with point-in-time recovery; nightly off-site dump; restore drill |
| NFR-AVL (correctness under concurrency) | Row locks, unique indexes, idempotency keys (06 §7) |
| NFR-SEC | Server-side sessions, permission guards, response filtering by permission, append-only audit (09) |
| NFR-USE | The demo's CSS and components are ported unchanged; Playwright layout specs kept as regression tests |
| NFR-CAP | Single server sized for 10 users; database and API can be scaled up independently if needed |
| NFR-OPS | Structured logs with request IDs, health endpoints, error tracking, nightly reconciliation |
| NFR-MNT | Monorepo with shared contracts; dependency rules checked in CI; strict TypeScript |

The database is a three-node cluster and survives one node failing without losing committed data (NFR-AVL-09). The transaction helper retries once when a connection drops or the database reports read-only during a switch-over; this is safe because every write command carries an idempotency key.

Limit to state plainly: one application server has no automatic failover. If it fails, service is restored by rebuilding it from the image and configuration; data is safe in the managed database. This is the basis of the availability and restore-time targets in document 04 (99.0% of shop hours, restore within 4 hours), and it is a risk the client accepts in writing.

## Part B. Application architecture

### B.1 Repository layout

```
brother-telecom/
├─ apps/
│  ├─ web/            Next.js application
│  └─ api/            NestJS application (also runs as worker)
├─ packages/
│  ├─ domain/         pure business rules, no I/O
│  ├─ contracts/      Zod schemas and TypeScript types for every request and response
│  └─ config/         shared TypeScript and ESLint presets
├─ infra/             Dockerfiles, Compose, proxy config
├─ tools/             repository scripts (docs check, OpenAPI generation)
├─ docs/              this document set
└─ .github/           CI workflows, templates
```

The confirmed demo is not in this tree: it stays on the `main` branch at the tag `demo-v1-confirmed` and is read from there when its code, tests or CSS are needed.

pnpm workspaces. `domain` depends on nothing. `contracts` depends on `domain`. `web` and `api` depend on both. `web` never imports from `api`.

### B.2 What moves where from the demo

| Demo | Production |
|---|---|
| `src/domain/engine.ts` pure helpers (`imeiValid`, `distribute`, `money`, date helpers) | `packages/domain` |
| `src/domain/customers.ts` (`normalizeMobile`, `validMobile`, settlement maths) | `packages/domain` (normalisation, validation); settlement becomes SQL views |
| `src/domain/payment-details.ts` | Not carried over: every payment is Cash (C-23) |
| `src/lib/invoice-document.ts`, `invoice-pdf.ts` | `packages/domain` (document model), `apps/web` (PDF renderer) |
| `src/domain/engine.ts` `transact()` cases | `apps/api` service methods, one per command |
| `src/domain/validation.ts` | Database constraints + nightly reconciliation (06 §6) |
| `src/store/*` (Redux + localStorage) | TanStack Query against the API |
| `src/features/*`, `src/components/*`, CSS | `apps/web`, ported with data access replaced |
| `src/lib/export.ts` | `apps/api` (server-side CSV and Excel) |
| `src/lib/ui-preferences.ts` | `apps/web`, unchanged (per-user tab visibility stays in the browser) |

### B.3 API modules

```mermaid
flowchart TD
    subgraph Workflows
        sales
        purchasing
        imports
    end
    subgraph Core
        inventory
        payments
        parties
        catalog
        settings
    end
    subgraph Platform
        iam
        audit
        files
        numbering
        idempotency
        clock
        db
    end
    reporting
    sales --> inventory & payments & parties & catalog & settings & numbering
    purchasing --> inventory & payments & parties & catalog & numbering
    imports --> purchasing & parties & catalog & files
    inventory --> catalog & numbering
    payments --> numbering
    settings --> files & numbering
    catalog --> files
    reporting --> db
    Workflows --> audit & idempotency & clock & iam
    Core --> audit & clock & iam
```

| Module | Owns (tables) | Responsibility |
|---|---|---|
| `iam` | `users`, `user_permissions`, `sessions` | Sign-in, sessions, password rules, permission guard, current-user context |
| `settings` | `business_settings`, `attribute_values` | Settings sections |
| `catalog` | `brands`, `models`, `variants` | Catalog maintenance; find-or-create used by purchasing |
| `parties` | `suppliers`, `customers` | Directories and profiles; find-or-create used by purchasing and sales |
| `inventory` | `devices`, `device_imeis`, `device_events`, `stock_adjustments`, `stock_verifications`, `stock_verification_scans` | Device queries; the only code that changes device status; adjustments; verification |
| `purchasing` | `purchases`, `purchase_lines`, `supplier_returns` | Purchase entry; supplier return |
| `sales` | `sales`, `sale_lines`, `customer_returns`, `sale_cancellations` | Preview, confirm, invoice document, return, exchange, cancellation |
| `payments` | `payments`, `payment_allocations` | `record()` and `allocate()` used by sales and purchasing; payment history queries. No write endpoints of its own in v1 |
| `reporting` | views only | Dashboard and the six reports; CSV and Excel export. Read-only |
| `imports` | `import_batches` | Dry run and import of suppliers, catalog, customers, opening stock |
| `audit` | `audit_log` | `record()` called inside every transaction; audit history query |
| `files` | `files` | Upload, re-encode, store, serve |
| `numbering` | `document_counters` | Issue the next display code |
| `idempotency` | `idempotency_keys` | Interceptor for mutating requests |
| `clock` | — | Current instant and current business date in Asia/Dhaka; replaceable in tests |
| `db` | — | Connection pool, transaction helper, Drizzle schema |

Dependency rules, checked in CI:

1. Nothing depends on `sales`, `purchasing` or `imports`.
2. Core modules do not depend on each other except as drawn.
3. A module writes only to the tables it owns. It reads other modules' data through their exported services. `reporting` is the exception: it reads any table or view directly and writes nothing.
4. Only `inventory` changes `devices.status`, through one method that also writes the device event.

### B.4 Layers inside a module

| Layer | Contents | Rules |
|---|---|---|
| Controller | Routes, request parsing with `contracts` schemas, permission decorators | No business logic |
| Application service | One method per command; opens the transaction; calls domain functions, repositories and other modules' services | The only place transactions start |
| Domain (`packages/domain`) | Pure functions: validate, calculate, decide | No database, no clock, no randomness; inputs in, result or error out |
| Repository | SQL through Drizzle; takes the transaction handle | No business rules |
| Presenter | Builds the response from rows for the caller's permissions | Fields the caller may not see are never selected or returned |

### B.5 Request lifecycle

```mermaid
sequenceDiagram
    participant B as Browser
    participant P as Proxy
    participant G as Guards
    participant I as Idempotency
    participant C as Controller
    participant S as Service
    participant D as PostgreSQL
    B->>P: POST /api/v1/... (cookie, Idempotency-Key)
    P->>G: forward + request ID
    G->>D: load session and user
    G-->>B: 401 / 403 if not allowed
    G->>I: allowed
    I->>D: look up key
    I-->>B: stored response if replay
    I->>C: new request
    C->>C: validate body (contracts)
    C->>S: command
    S->>D: BEGIN
    S->>D: locks, checks, writes, audit, idempotency row
    S->>D: COMMIT
    S-->>B: 201 + body
```

A failed rule raises a typed domain error; the transaction rolls back; a single exception filter turns it into the error format of document 07 with the code from SRS §15.

### B.6 Cross-cutting behaviour

| Concern | Design |
|---|---|
| Transactions | One per command, started by the application service through `db.transaction()`. Nested module calls receive the same handle |
| Time | `clock.today()` gives the business date. No code calls the system clock directly |
| Identity | A request-scoped context holds the user, permissions and request ID |
| Validation | Shape and format by `contracts` schemas at the controller; business rules in domain functions and services; final guarantees by database constraints |
| Errors | Typed errors with a code; constraint violations are mapped to the matching code (e.g. unique `device_imeis.imei` → `IMEI_EXISTS`) |
| Audit | `audit.record()` inside the transaction, so an audit row exists if and only if the change committed |
| Logging | JSON logs with request ID, user ID, route, duration, outcome. No passwords, tokens or personal data in logs |
| Configuration | Environment variables validated at start-up; the process refuses to start if any is missing |

### B.7 Web application

| Topic | Design |
|---|---|
| Rendering | Client-rendered workspace behind sign-in, as the demo. Next.js serves the shell; data comes from the API |
| Routing | Real App Router routes per screen (the demo's single catch-all route is replaced), same URLs as the PRD screen inventory |
| Server state | TanStack Query: one query key per resource and filter set; mutations invalidate affected keys |
| Forms | The demo's form components, validated with the same `contracts` schemas the API uses |
| Sale draft | Held in component state; the idempotency key is created when the form opens and renewed after a successful save |
| Permissions | The API returns the user's permissions at sign-in; the UI hides what the user cannot use. This is convenience only; the API enforces |
| Invoice PDF | The API returns the invoice document JSON; the browser renders it with the ported jsPDF code and for print with the ported `InvoiceView` |
| Offline | A banner appears when the connection is lost; typed data stays in the form; saves can be retried safely |
| UI preferences | "Manage tabs" stays in browser storage per user |
| Styling | The demo's `globals.css` and `workspace-density.css` carried over |

## Part C. High-level design of the main flows

### C.1 Confirm sale

```mermaid
sequenceDiagram
    actor U as Seller
    participant W as Web
    participant A as sales service
    participant Inv as inventory
    participant Pay as payments
    participant N as numbering
    participant D as PostgreSQL
    U->>W: Preview invoice
    W->>A: POST /sales/preview
    A->>D: read devices, customer, settings (no locks, no writes)
    A-->>W: invoice document (not saved)
    U->>W: Confirm sale
    W->>A: POST /sales (Idempotency-Key)
    A->>D: BEGIN
    A->>D: find or create customer
    A->>Inv: lock devices in ID order
    Inv->>D: SELECT ... FOR UPDATE
    A->>A: domain: validate, allocate discount
    A->>N: next invoice number
    N->>D: UPDATE document_counters RETURNING
    A->>D: insert sale and sale lines (snapshots)
    A->>Inv: mark sold + events
    A->>Pay: record sale receipt + allocation
    A->>D: audit, idempotency row
    A->>D: COMMIT
    A-->>W: 201 sale + invoice document
    W-->>U: Invoice page (print / PDF)
```

If another seller confirmed one of the same phones first, the status check after the lock fails, the transaction rolls back (releasing the invoice number) and the seller sees "This device is no longer in stock."

### C.2 Purchase with inline creation

```mermaid
sequenceDiagram
    actor U as Owner
    participant W as Web
    participant A as purchasing service
    participant Par as parties
    participant Cat as catalog
    participant Inv as inventory
    participant Pay as payments
    participant D as PostgreSQL
    U->>W: Save purchase
    W->>A: POST /purchases (Idempotency-Key)
    A->>D: BEGIN
    A->>Par: find or create supplier
    A->>Cat: find or create brand, model, variant per row
    A->>A: domain: validate rows, IMEI Luhn, duplicates in request
    A->>D: insert purchase and lines
    A->>Inv: create devices + IMEIs + events
    Inv->>D: INSERT (unique IMEI index decides)
    A->>Pay: record Cash purchase payment + allocation
    A->>D: audit, idempotency row
    A->>D: COMMIT
    A-->>W: 201 purchase
```

### C.3 Customer return

```mermaid
sequenceDiagram
    actor U as Owner
    participant W as Web
    participant A as sales service
    participant Inv as inventory
    participant Pay as payments
    participant D as PostgreSQL
    U->>W: Authorize return and refund
    W->>A: POST /sales/{id}/returns (Idempotency-Key)
    A->>D: BEGIN
    A->>D: lock sale row
    A->>Inv: lock device
    A->>A: domain: line open? IMEI matches? value and refund limits? dates?
    A->>D: insert customer_return, close sale line, update sale status
    A->>Inv: mark quarantined + event
    A->>Pay: record customer refund + allocation (if value > 0)
    A->>D: audit, idempotency row
    A->>D: COMMIT
    A-->>W: 201 return
```

### C.4 Reading with restricted fields

For a list such as inventory, the presenter chooses the column set from the caller's permissions before the query runs. A user without `cost.view` gets a query that does not select cost, supplier or purchase columns and that filters out hidden statuses. The same rule applies to CSV exports, which are produced by the API.

## Part D. Seams for deferred features

| Feature | Where it plugs in | What is already in place |
|---|---|---|
| Credit sales and collections | `sales.confirm` accepts a received amount below total; new `payments` endpoints | `payments` + `payment_allocations`; `v_sale_settlement.due`; `sales.due_date` |
| Supplier dues and payments | `purchasing.create` accepts a paid amount; new `payments` endpoints | Same payment model; `v_purchase_settlement` |
| Purchase discount and extra costs | `purchasing.create` | Columns on `purchases`; `distribute` in `packages/domain` |
| Tax | `sales.confirm`, invoice document | `sales.tax_minor` |
| Notifications | New module subscribing to committed commands | Audit rows identify every command |
| More roles | `iam` | Permission-based guards; roles are only presets |

## Part E. Decision index

| Topic | ADR |
|---|---|
| Monorepo layout | [ADR-0001](adr/0001-monorepo-layout.md) |
| Module boundaries | [ADR-0002](adr/0002-nestjs-module-boundaries.md) |
| Command to service mapping | [ADR-0003](adr/0003-command-to-service-mapping.md) |
| ORM | [ADR-0004](adr/0004-orm-drizzle.md) |
| IMEI uniqueness and double-sale safety | [ADR-0005](adr/0005-imei-uniqueness-and-double-sale-safety.md) |
| Document numbering | [ADR-0006](adr/0006-document-numbering.md) |
| Idempotency and optimistic concurrency | [ADR-0007](adr/0007-idempotency-and-optimistic-concurrency.md) |
| Money and time | [ADR-0008](adr/0008-money-and-time.md) |
| Payments and allocations | [ADR-0009](adr/0009-payments-and-allocations.md) |
| Audit log | [ADR-0010](adr/0010-append-only-audit-log.md) |
| Authentication and authorisation | [ADR-0011](adr/0011-authentication-and-authorization.md) |
| Reporting | [ADR-0012](adr/0012-reporting-on-live-sql.md) |
| Invoice PDF and exports | [ADR-0013](adr/0013-invoice-pdf-and-exports.md) |
| File storage | [ADR-0014](adr/0014-file-storage.md) |
| Hosting and backups | [ADR-0015](adr/0015-hosting-and-backups.md) |
| Frontend | [ADR-0016](adr/0016-frontend-architecture.md) |
| Testing | [ADR-0017](adr/0017-testing-and-demo-suite-reuse.md) |
