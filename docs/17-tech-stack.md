# 17. Technology stack

This document lists every technology the system uses, what it is for, and the version installed when the repository was set up (2026-11-29). Exact versions are in `pnpm-lock.yaml`; that file is the source of truth. Why each was chosen is in the ADRs.

## 1. Version policy

| Rule | Detail |
|---|---|
| Exact versions | Every dependency is pinned exactly and installed from the lockfile |
| Release age | A version is not installed until 7 days after publication (`minimumReleaseAge`) |
| Updates | Weekly grouped pull requests from Dependabot; each must pass CI |
| Major upgrades | One at a time, in their own pull request, with the changelog read |
| Runtime support | Node.js and PostgreSQL stay on versions their vendors still support (NFR-MNT-06) |
| Install scripts | Only packages listed under `allowBuilds` in `pnpm-workspace.yaml` may run install scripts (currently `esbuild`) |

## 2. Runtime and workspace

| Technology | Version | Purpose |
|---|---|---|
| Node.js | 24 | Runtime for API, web and tooling. The same major in development, CI, staging and production; `.node-version` and `engines` enforce it |
| pnpm | 12.23 | Package manager and workspace runner, used through Corepack (`packageManager` in `package.json`) |
| TypeScript | 6.0 | Language for all code |

TypeScript 7.0 is available but is not used yet: the type-aware lint rules (`typescript-eslint` 8) support TypeScript below 6.1. Move to 7 when the lint stack supports it.

## 3. API (`apps/api`)

| Technology | Version | Purpose | Decision |
|---|---|---|---|
| NestJS (`@nestjs/common`, `core`, `platform-express`) | 12.6 | HTTP framework, modules, dependency injection | ADR-0002 |
| Drizzle ORM | 0.45 | Typed SQL access, transactions, row locks | ADR-0004 |
| drizzle-kit | 0.31 | Generates SQL migrations | ADR-0004 |
| `pg` | 8.23 | PostgreSQL driver | |
| Zod | 4.6 | Validation of every input; schemas shared with the web app | ADR-0001 |
| `zod-openapi` | 6.0 | Generates the OpenAPI file from the schemas | ADR-0013 |
| `@node-rs/argon2` | 2.2 | Password hashing (argon2id) | ADR-0011 |
| `helmet` | 8.3 | Security headers | Document 09 |
| `@nestjs/throttler` | 6.8 | Rate limiting | Document 09 |
| `cookie-parser` | 1.4 | Session cookie parsing | ADR-0011 |
| `pino` | 10.4 | Structured JSON logs with request IDs. The request line is written by the application's own middleware, so that what may be logged is decided in one tested place | Document 05 B.6 |
| `esbuild` | 0.28 | Builds the API into one file (`tools/build-api.mjs`) | Document 11 §3 |
| `tsx` | 4.23 | Runs the API from source during development | |
| `exceljs` | 4.4 | Excel export, streamed | ADR-0013 |
| `sharp` | 0.35 | Re-encoding of uploaded images | ADR-0014 |
| `@aws-sdk/client-s3` | 3.x | S3-compatible object storage | ADR-0014 |

## 4. Web (`apps/web`)

| Technology | Version | Purpose | Decision |
|---|---|---|---|
| Next.js (App Router) | 16.4 | Web framework; serves the application shell | ADR-0016 |
| React, React DOM | 19.3 | UI | |
| TanStack Query | 5.108 | Server state: fetching, caching, invalidation | ADR-0016 |
| React Hook Form + `@hookform/resolvers` | 7.92, 7.0 | Forms validated by `@bt/contracts` schemas | ADR-0016 |
| Zod | 4.6 | Same schemas as the API | |
| Tailwind CSS + `@tailwindcss/postcss` | 4.3 | Styling pipeline (the demo's hand-written CSS is carried over on top of it) | |
| `lucide-react` | 1.77 | Icons | |
| Recharts | 3.11 | Dashboard chart | |
| `react-hot-toast` | 2.6 | Toast messages | |
| jsPDF | 4.2 | Invoice PDF in the browser | ADR-0013 |
| `@fontsource/outfit` | 5.3 | Typeface | |

## 5. Shared packages

| Package | Depends on | Purpose |
|---|---|---|
| `@bt/domain` | nothing | Pure business rules |
| `@bt/contracts` | `@bt/domain`, Zod | Request and response schemas and types |
| `@bt/config` | lint plugins | TypeScript and ESLint presets |

## 6. Data

| Technology | Version | Purpose |
|---|---|---|
| PostgreSQL | 17 | System of record. Extensions `citext`, `pg_trgm`. The same major in development, CI, staging and production, so migrations are always tested on the version they will run on |
| S3-compatible object storage | — | Logo, product images, import files, backups. Locally: Adobe S3Mock 5.2 (a test double; no credentials, not for production) |

## 7. Testing

| Technology | Version | Purpose |
|---|---|---|
| Vitest + `@vitest/coverage-v8` | 5.1 | Unit and integration test runner, coverage |
| Supertest | 7.3 | HTTP assertions against the API |
| Testcontainers + `@testcontainers/postgresql` | 12.2 | Real PostgreSQL for integration and concurrency tests |
| `@nestjs/testing` | 12.6 | Test modules |
| Playwright | 1.65 | End-to-end and visual regression tests |
| `@axe-core/playwright` | 4.14 | Accessibility scan |
| k6 | external binary, added with the load test in M7 (Hardening) | Load test |

## 8. Code quality

| Technology | Version | Purpose |
|---|---|---|
| ESLint (flat config) | 10.15 | Linting |
| `typescript-eslint` | 8.73 | Type-aware rules (strict and stylistic presets) |
| `eslint-plugin-boundaries` | 7.4 | Module boundary rules |
| `eslint-plugin-import-x` + `eslint-import-resolver-typescript` | 4.18, 4.4 | Import order, duplicates, default-export ban |
| `eslint-plugin-security` | 4.2 | Unsafe patterns |
| `eslint-plugin-check-file` | 3.3 | File naming |
| `eslint-plugin-react-hooks` | 7.1 | Rules of hooks |
| `eslint-plugin-jsx-a11y` | 6.10 | Accessibility |
| `@next/eslint-plugin-next` | 16.4 | Next.js rules |
| `eslint-config-prettier` | 10.1 | Turns off rules that conflict with Prettier |
| Prettier | 3.10 | Formatting |
| knip | 6.47 | Unused files, exports and dependencies |
| husky + lint-staged | 9.1, 17.6 | Git hooks |
| commitlint + `config-conventional` | 21.2 | Commit message format |

Known peer warning: `eslint-plugin-jsx-a11y` 6.10 declares support up to ESLint 9. It was checked on ESLint 10 in this repository and reports violations correctly. Remove this note when the plugin declares ESLint 10.

## 9. CI and security

| Technology | Purpose |
|---|---|
| GitHub Actions | CI (`ci.yml`) and security (`security.yml`) workflows; every action pinned to a commit hash |
| CodeQL | Static security analysis |
| gitleaks | Secret scanning of the full history |
| `pnpm audit` | Known vulnerabilities in production dependencies |
| Dependabot | Weekly updates for npm, GitHub Actions and Compose images |
| Trivy | Container image scan, added with the Dockerfiles in M0 |

## 10. Delivery and operations

| Technology | Purpose | Decision |
|---|---|---|
| Docker | Application images | ADR-0015 |
| Docker Compose | Local PostgreSQL and S3 mock (`infra/compose`), images pinned by tag and digest | |
| Caddy | TLS, routing, security headers | ADR-0015 |
| Managed PostgreSQL with point-in-time recovery | Production database | ADR-0015 |
| Error tracking service (Sentry-compatible, set by `ERROR_TRACKING_DSN`) | Unhandled errors with request and release | Document 11 |
| Uptime monitor | Health checks and alerts | Document 11 |

## 11. Deliberately not used

| Not used | Why |
|---|---|
| Turborepo or Nx | Five workspace packages; pnpm's own workspace commands are enough. Revisit if CI time becomes a problem |
| Redis or a message queue | One shop, about 10 users. PostgreSQL handles sessions, idempotency keys and job locking |
| Microservices | A modular monolith with enforced boundaries gives the separation without the operations cost (ADR-0002) |
| GraphQL or tRPC | A plain REST API with shared Zod schemas is simpler and documented by OpenAPI |
| A global client state library (Redux, Zustand) | Server state lives in TanStack Query; the rest is component state |
| Prisma | The design relies on row locks, partial indexes and CHECK constraints that Drizzle expresses directly (ADR-0004) |
| JWT | Server-side sessions allow immediate revocation (ADR-0011) |

## 12. What is declared but not yet used

Every package above is declared in a `package.json` so its version is fixed, audited and updated from day one. The NestJS preset (`packages/config/tsconfig/nest.json`) was confirmed on 2026-12-02 when the API was bootstrapped: decorators compile in the type check, in the test runner and in the build. One rule follows from the tools: **every injected dependency is named with `@Inject(TOKEN)`**. Neither the build tool nor the test runner writes the decorator metadata from which NestJS would otherwise guess a dependency by its type, so a constructor parameter without `@Inject` fails at start-up, in the tests as in production. `@nestjs/schedule` was dropped too: its timers live in memory, so a job missed while the worker was down would wait a whole day; the worker instead works out what is due from `job_runs` (document 08 §9). Two more packages listed at the start were dropped unused: `@nestjs/terminus` (its answer is a detailed document, and the health endpoints must answer one word) and `pino-http` with `nestjs-pino`. The Next.js preset (`next.json`) is still checked against the empty skeleton only.
