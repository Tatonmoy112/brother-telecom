# Architecture decision records

Each record captures one decision, the demo behaviour or constraint that forced it, and what was rejected. Records are immutable once accepted: to change a decision, add a new ADR that supersedes the old one and update the status here.

New records start from [0000-template.md](0000-template.md).

| ID | Title | Status | Decision in one line |
|---|---|---|---|
| [ADR-0001](0001-monorepo-layout.md) | Monorepo layout | Accepted | pnpm workspace with `apps/web`, `apps/api`, `packages/contracts`, `packages/domain`; the frozen demo is kept as the behavioural reference |
| [ADR-0002](0002-nestjs-module-boundaries.md) | NestJS module boundaries | Accepted | Eleven business modules and four infrastructure modules; `sales` and `purchasing` sit at the top and nothing depends on them |
| [ADR-0003](0003-command-to-service-mapping.md) | Command-to-service mapping | Accepted | Each demo command becomes one service method in one database transaction behind one endpoint |
| [ADR-0004](0004-orm-drizzle.md) | ORM: Drizzle with SQL migrations | Accepted | Drizzle, because the design relies on row locks, partial unique indexes and CHECK constraints |
| [ADR-0005](0005-imei-uniqueness-and-double-sale-safety.md) | IMEI uniqueness and double-sale safety | Accepted | `device_imeis` with `UNIQUE(imei)`, `SELECT … FOR UPDATE` on devices, partial unique index on open sale lines |
| [ADR-0006](0006-document-numbering.md) | Document numbering | Accepted | `document_counters` rows incremented inside the business transaction; UUID keys, distinct display prefixes |
| [ADR-0007](0007-idempotency-and-optimistic-concurrency.md) | Idempotency and optimistic concurrency | Accepted | `Idempotency-Key` on every mutating POST, replay returns the stored response; master data uses `version` with If-Match |
| [ADR-0008](0008-money-and-time.md) | Money and time | Accepted | `BIGINT` poisha, a business `DATE` in Asia/Dhaka plus `created_at`, one backdating rule |
| [ADR-0009](0009-payments-and-allocations.md) | Payments and allocations | Accepted | `payments` plus `payment_allocations`; balances and ledgers are derived views; "paid in full" is a v1 service rule |
| [ADR-0010](0010-append-only-audit-log.md) | Append-only audit log | Accepted | `audit_log` with before and after values, written in the same transaction, never updated or deleted; no reset in production |
| [ADR-0011](0011-authentication-and-authorization.md) | Authentication and authorization | Accepted | Server-side sessions in an HttpOnly cookie, argon2id, permission enum, response fields stripped by permission |
| [ADR-0012](0012-reporting-on-live-sql.md) | Reporting on live SQL | Accepted | Reports read live SQL views built on `v_financial_events`; a nightly job re-checks integrity |
| [ADR-0013](0013-invoice-pdf-and-exports.md) | Invoice PDF and exports | Accepted | API returns the invoice document JSON and the browser renders the PDF; CSV and Excel are generated on the server |
| [ADR-0014](0014-file-storage.md) | File storage | Accepted | S3-compatible object storage behind a port; logo and product images are file references |
| [ADR-0015](0015-hosting-and-backups.md) | Hosting and backups | Accepted | Docker images on one VM behind a reverse proxy, managed PostgreSQL with point-in-time recovery, off-site dumps |
| [ADR-0016](0016-frontend-architecture.md) | Frontend architecture | Accepted | Next.js App Router as an authenticated client app with TanStack Query; demo components and CSS ported |
| [ADR-0017](0017-testing-and-demo-suite-reuse.md) | Testing and demo-suite reuse | Accepted | Demo rule tests move to `packages/domain`; engine tests become API integration tests on real Postgres; Playwright specs kept |
| [ADR-0018](0018-toolchain-and-quality-gates.md) | Toolchain and quality gates | Accepted | pnpm workspaces without a task runner, strict TypeScript 6, one flat ESLint configuration with boundary policies, hooks, supply-chain rules and CI merge gates |
| [ADR-0019](0019-owner-step-up-and-totp.md) | Protecting the Owner account | Accepted | Second factor and backup codes for Owners, short role-based sessions, step-up for sensitive actions, throttling instead of lockout, two Owners and a recovery tool |

## Conventions

- Requirements are cited by module group (for example "FR-SAL requirements"); the numbered requirements live in [03-srs.md](../03-srs.md).
- Non-functional requirements are cited by category (for example NFR-PERF); they live in [04-nfr.md](../04-nfr.md).
- Open client questions are cited as `Q-nn` from [14-decisions-and-open-questions.md](../14-decisions-and-open-questions.md).
- Table names are the ones defined in [06-database-design.md](../06-database-design.md).
