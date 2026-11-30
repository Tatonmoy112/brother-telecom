## What and why

<!-- One or two sentences. Link the requirement: FR-…, API-…, or the issue. -->

Requirement:

## Checklist

- [ ] The change matches the requirement in `docs/03-srs.md` (or the requirement is updated in this PR)
- [ ] Tests added or updated: unit for rules, integration for endpoints, failing test first for bug fixes
- [ ] Documents updated in this PR where behaviour changed (`03-srs`, `06-database-design`, `07-api-specification`)
- [ ] No new `any`, `!`, `@ts-ignore`, `eslint-disable` without a written reason
- [ ] Inputs validated with a schema from `@bt/contracts`; every new route declares a permission
- [ ] Restricted fields (cost, supplier, profit) cannot reach a user without `cost.view`
- [ ] Money is `bigint` poisha end to end; no clock access outside the clock module
- [ ] Migration (if any) is forward-only, reviewed as SQL, and works with the previous release
- [ ] Database and transaction rules of `docs/16-engineering-standards.md` section 9 hold: lock order, nothing slow inside a transaction, a module writes only its own tables, every constraint named
- [ ] No secrets, personal data or tokens in code, logs, tests or fixtures
- [ ] Nothing real is in this change: no client data, hostnames, account names or incident details (the repository is public)
- [ ] A new runtime dependency is named here with the reason it is needed
- [ ] If this touches sign-in, guards, response views, database grants or migrations: I went through `docs/09-security.md` section 12 in a separate sitting, and note the result below
- [ ] `pnpm check` passes locally

## Security impact

<!-- None / describe. Anything touching sign-in, permissions, money, files or exports needs a second look. -->

## How to verify

<!-- Steps a reviewer can follow. -->
