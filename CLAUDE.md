# Instructions for AI assistants

This is the production repository for the Brother Telecom shop management system (branch `v2`). It is specified before it is built: the documents in `docs/` are the source of truth and the code must follow them.

## Read first

1. `docs/16-engineering-standards.md` — the coding rules. They are enforced by tools.
2. `docs/03-srs.md` — what the system must do (`FR-…` IDs).
3. For the task at hand: `docs/07-api-specification.md` (endpoints), `docs/06-database-design.md` (tables), `docs/08-lld.md` (step-by-step logic), `docs/09-security.md` (permissions).

## Hard rules

- Do not commit to `main`. It holds the confirmed demo. Work on branches from `v2`.
- Do not bypass checks: no `--no-verify`, no blanket `eslint-disable`, no `@ts-ignore`, no loosening of `packages/config` to make an error go away.
- Do not invent requirements. If the documents do not cover something, say so and ask; do not guess.
- Do not change behaviour without updating the matching document in the same change.
- Money is `bigint` poisha everywhere. Never use floating point for money.
- Only `apps/api/src/platform/clock` may read the system clock.
- `packages/domain` is pure: no I/O, no framework, no database.
- Every API input is parsed by a Zod schema from `packages/contracts`. Every route declares a permission.
- Follow the database and transaction rules in `docs/16-engineering-standards.md` section 9: the lock order of `docs/06-database-design.md` section 7, nothing slow or external inside a transaction, a module writes only the tables it owns, and a posted document is voided, never edited.
- Cost, supplier and profit fields must never be sent to a user without `cost.view`.
- Never put secrets, tokens or real personal data in code, tests, fixtures or logs.
- **This repository is public.** Never commit real client data (stock files, customer lists, invoices, screenshots with real data), production or staging hostnames and addresses, account names, provider console details or incident details. They belong in the private operations notebook, outside the repository.
- Never ask for, read or paste production secrets or real client files in an AI session. Work on code, documents and invented fixtures only. If a task seems to need production data, stop and say so.
- Changes to sign-in, guards, response views, database grants or migrations must be checked against `docs/09-security.md` section 12, and the pull request must say so.

## Where code goes

See the table in `CONTRIBUTING.md`. Each folder has a README stating what belongs there. Module dependencies are fixed in `packages/config/eslint/boundaries.mjs`; do not add an import that the linter rejects — move the code or go through the owning module's service.

## Working method

- Order for a feature: contract schema → domain rule with unit tests → migration → service with integration tests → controller → screen.
- Run `pnpm check` (or `corepack pnpm check`) before saying work is done, and report the real result.
- Commit messages: conventional commits, `type(scope): subject`.
- The demo is the behavioural reference. Read it from the tag, never copy it wholesale: `git show demo-v1-confirmed:src/domain/engine.ts`.
- Where the demo and the documents disagree, the documents win. Known differences are listed in `docs/14-decisions-and-open-questions.md`, Part C.
- Text marked `[ASSUMED Q-nn]` in the documents is a default awaiting a client answer. Build to the default; do not remove the marker.

## Commands

`pnpm check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm format`, `pnpm knip`, `pnpm docs:check`, `pnpm services:up`.
