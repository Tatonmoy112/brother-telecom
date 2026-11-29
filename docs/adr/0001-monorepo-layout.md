# ADR-0001: Monorepo layout

**Status:** Accepted (2026-11-29)

## Context

The demo is one Next.js package. Its business rules (`src/domain/engine.ts`, `customers.ts`, `payment-details.ts`) run in the browser, and its screens import those rules directly. Production splits into a Next.js web app and a NestJS API (fixed decision D-09), but both sides still need the same things:

- the same validation of a form before it is sent and when it arrives (mobile format, IMEI checksum, required fields);
- the same pure calculations (discount split, invoice document) for the sale preview and for tests;
- the same request and response shapes.

The demo also remains the client-confirmed behavioural and visual reference, and its test suites are reused (ADR-0017), so it has to stay runnable next to the new code.

## Decision

Production code lives in one pnpm-workspace monorepo:

| Path | Contents | May import |
|---|---|---|
| `apps/web` | Next.js web app | `packages/contracts`, `packages/domain` |
| `apps/api` | NestJS API | `packages/contracts`, `packages/domain` |
| `packages/contracts` | Zod schemas for every request and response, the permission enum, error codes; TypeScript types are inferred from the schemas | `packages/domain` |
| `packages/domain` | Pure rules ported from the demo: IMEI Luhn check, mobile normalisation, `distribute`, sale totals, device and sale state transitions, invoice document builder | nothing |
| `packages/config` | Shared TypeScript and ESLint presets | nothing |

The confirmed demo is **not** part of the production tree. It stays on the `main` branch, frozen at commit `15b56a7` and tagged `demo-v1-confirmed`. Production work happens on the `v2` branch. (Amended 2026-11-29: the first version of this ADR kept the demo as `apps/demo`.)

Rules:

- `packages/domain` has no I/O, no clock and no database access. The current date is passed in.
- `apps/web` and `apps/api` never import from each other.
- The demo is read from the tag when needed, for example `git show demo-v1-confirmed:src/domain/engine.ts` or `git worktree add ../bt-demo demo-v1-confirmed`. It is never copied into `v2`.
- One TypeScript, ESLint and Prettier configuration, held in `packages/config`; Node 22.12 or later (development uses Node 24). Tooling is recorded in ADR-0018.

## Consequences

**Good**
- A changed DTO breaks the web build and the API build in the same pull request.
- The rules the client confirmed are ported once and tested once, then used by both sides.
- The demo stays one command away for comparison and for differential tests.

**Bad**
- Workspace tooling (pnpm filters, build ordering) is more setup than two plain repositories.
- A shared package tempts people to put server-only logic in it. The "no I/O" rule and a lint boundary check guard against this.
- Web and API are released together; independent versioning is not available. Acceptable for one team and one shop.

## Alternatives considered

- **Two repositories (web, API) with a published contracts package.** Rejected: every DTO change needs a publish-and-bump cycle, which is overhead with no benefit for one small team.
- **Single Next.js full-stack app.** Rejected by fixed decision D-09.
- **Generate web types from OpenAPI only, no shared package.** Rejected: it shares shapes but not validation or calculation code, so the sale preview and form checks would be written twice.
- **Leave the demo in a separate repository.** Rejected: differential tests (ADR-0017) need to import the demo's `transact()`.

## Related

- ADR-0002, ADR-0016, ADR-0017
- Documents 05 (architecture), 11 (build and release)
