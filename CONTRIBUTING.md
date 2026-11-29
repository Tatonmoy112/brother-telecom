# Contributing

The rules are in [docs/16-engineering-standards.md](docs/16-engineering-standards.md). This page is the short working version.

## Before writing code

1. Find the requirement (`FR-…`) in [docs/03-srs.md](docs/03-srs.md). If there is none, raise a change request first.
2. Find the design: endpoint in [docs/07](docs/07-api-specification.md), tables in [docs/06](docs/06-database-design.md), steps in [docs/08](docs/08-lld.md).
3. Check the open questions in [docs/14](docs/14-decisions-and-open-questions.md). If your work depends on a default marked `[ASSUMED Q-nn]`, build to the default and keep the marker.

## Where code goes

| You are writing                         | It goes in                                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------------- |
| A calculation or validation with no I/O | `packages/domain/src/`                                                             |
| A request or response shape             | `packages/contracts/src/` (`*.schema.ts`)                                          |
| An HTTP route                           | `apps/api/src/modules/<module>/controllers/`                                       |
| A command (one transaction)             | `apps/api/src/modules/<module>/services/`                                          |
| SQL                                     | `apps/api/src/modules/<module>/repositories/`                                      |
| A response shaped by permission         | `apps/api/src/modules/<module>/presenters/`                                        |
| A table change                          | A migration in `apps/api/drizzle/`, plus the schema in `apps/api/src/platform/db/` |
| A screen                                | `apps/web/src/app/` (thin route) and `apps/web/src/features/<feature>/`            |
| A reusable UI piece                     | `apps/web/src/components/`                                                         |

Order of work for a feature: schema in `contracts`, pure rules in `domain` with tests, migration, service with integration tests, controller, then the screen.

## Workflow

1. Branch from `v2`: `feat/sales-confirm`, `fix/imei-search`, `docs/…`, `chore/…`.
2. Commit with conventional messages: `feat(sales): confirm sale endpoint`. The hook rejects anything else.
3. Run `pnpm check`.
4. Open a pull request into `v2` and fill in the template.
5. One approval and green CI, then squash merge.

Never commit to `main`: it holds the confirmed demo.

## Things the tools will stop

`any`, `!`, `@ts-ignore`, enums, default exports, floating promises, `console.log`, `new Date()` or `Date.now()` outside the clock module, `parseFloat` on money, importing a module you are not allowed to depend on, files not in `kebab-case`, functions over 60 lines, lint warnings, unformatted code, bad commit messages.

If a rule is wrong for a real case, disable it on that one line with a reason (`// eslint-disable-next-line <rule> -- <why>`) or propose a change to document 16. Do not use `--no-verify`.

## Changing the rules

Rules live in `packages/config/`. Change the rule and [docs/16](docs/16-engineering-standards.md) in the same pull request, and say why.

## Adding a dependency

Say in the pull request why it is needed and what was considered instead. Versions are pinned exactly, and a version younger than 7 days will not install.
