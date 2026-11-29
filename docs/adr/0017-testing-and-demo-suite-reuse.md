# ADR-0017: Testing and demo-suite reuse

**Status:** Accepted (2026-11-29)

## Context

The demo carries the most precise statement of what the client confirmed: its tests.

- **Vitest**, `tests/*.test.ts` (8 files): engine rules run through `transact()`, including `domain.test.ts`, `immediate-payment.test.ts` (the rules from the client's last update), `customers.test.ts` and `purchase-entry.test.ts`, plus pure checks (IMEI, discount split, payment details, invoice document).
- **Playwright**, `tests/browser/*.spec.ts` (18 specs): workflows (`checkout`, `purchase-entry`, `customers`, `transaction-controls`, `invoice-pdf`, `collection-access`, `payment-tracking`) and layout (`laptop-layout`, `responsive`, `reference` screenshots at 390px and 1280px, `ui-controls`, `wording`). They seed data by writing `localStorage`.
- **Fixtures**, `tests/fixtures/*`: a realistic dataset (12 suppliers, 18 models, 40 variants, 250 devices, 60 purchases, 100 sales).

Rewriting the system risks quietly changing confirmed behaviour. The tests are the cheapest way to detect that. Production also adds risks the demo could not have: real concurrency, a real database, authentication and server-side permission filtering.

## Decision

**Levels**

| Level | Where | What |
|---|---|---|
| Unit | `packages/domain`, `packages/contracts` | Pure rules: IMEI Luhn, mobile normalisation, `distribute`, sale totals, state transitions, invoice document builder, schema validation |
| API integration | `apps/api`, against real PostgreSQL (Testcontainers) | Every endpoint through HTTP: rules, constraints, permissions, field filtering, audit rows |
| Concurrency | `apps/api`, real PostgreSQL | Races the demo could not exercise |
| End-to-end | Playwright against the running web and API | Confirmed workflows and layout |
| Reconciliation | SQL assertions (ADR-0012) | Run at the end of integration and end-to-end suites |

**Reuse of the demo suites**

1. **Pure-rule tests** move to `packages/domain` almost unchanged, since the functions are ported unchanged.
2. **Engine tests** are re-expressed as API integration tests. A small test driver exposes the demo's verbs (`purchase`, `sale`, `customerReturn`, `cancelSale`, `adjust`, …) as HTTP calls, so each case keeps its name, steps and assertions.
3. **Fixtures** (`seed.ts`, `seed-expansion.ts`, `transactions.ts`) become database builders that create the same dataset through services.
4. **Playwright workflow specs** are kept; `localStorage` seeding is replaced by API seeding and a real login. **Layout specs** and screenshot baselines are kept as a visual regression gate, since the UI is ported unchanged (ADR-0016).
5. **Not carried over as is:** `workspace.test.ts` and `workspace.spec.ts` (browser storage, tab sync, reset) are rewritten as session and persistence tests. Tests that exist only for deferred features or legacy credit data are parked with a note.
6. **Differential test.** A scripted sequence of commands runs through the demo's `transact()` (checked out from the tag `demo-v1-confirmed` into a temporary git worktree) and through the API; the resulting states are normalised and compared. An explicit allow-list names every intentional difference (the resolved contradictions C-01 to C-17 in document 14). Any other difference fails the build.

**New tests the demo could not have**

- N parallel confirmations of a sale for the same IMEI: exactly one succeeds, the rest get 409.
- Parallel sales of different phones: invoice numbers are unique and gapless.
- A replayed `Idempotency-Key`: one record, identical response.
- Two purchases entering the same IMEI at once: one succeeds.
- Stale `If-Match` on master data returns 412.
- For every endpoint, as staff: no cost, supplier or profit keys in the response; other sellers' sales are not returned; Owner-only actions return 403.
- Every mutating endpoint writes exactly one audit row per action; `audit_log` rejects update and delete.

**Policy**

- Integration tests never mock the database.
- Time is fixed through `ClockService`.
- CI runs unit and integration tests on every pull request; end-to-end and differential tests before merge to the main branch.
- UAT scenarios for the client are defined in document 10 and derived from the old spec's acceptance scenarios, minus credit.

## Consequences

**Good**
- Behaviour the client confirmed is protected by the same cases that defined it.
- Intentional changes are listed in one place and justified, not discovered later.
- The risks specific to a multi-user server are tested directly.

**Bad**
- The differential harness and its allow-list are extra code that must be maintained until v1 ships; it is retired after acceptance.
- Real-database tests are slower than the demo's in-memory ones; containers are reused per suite and suites run in parallel.
- Screenshot baselines are sensitive to fonts and browser versions; CI pins both.
- The differential test depends on the `demo-v1-confirmed` tag being present in the repository the CI job clones, and on the demo's dependencies still installing.

## Alternatives considered

- **Write new tests from the SRS only.** Rejected: discards the most exact record of confirmed behaviour and invites accidental change.
- **Mock the database in service tests.** Rejected: the design's guarantees are locks and constraints, which mocks do not exercise.
- **In-memory Postgres substitute (pg-mem, SQLite).** Rejected: no faithful `FOR UPDATE`, partial indexes or triggers.
- **End-to-end tests only.** Rejected: too slow and too coarse for rule-level coverage.

## Related

- ADR-0001, ADR-0003, ADR-0005, ADR-0007, ADR-0010, ADR-0011, ADR-0012, ADR-0016
- Documents 10 (test strategy), 15 (traceability)
- NFR-MNT category
