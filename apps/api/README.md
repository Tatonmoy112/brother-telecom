# @bt/api

NestJS REST API, a modular monolith. Also runs as the scheduled-job worker.

- Architecture: docs/05-architecture.md
- Endpoints: docs/07-api-specification.md
- Step-level design: docs/08-lld.md
- Security: docs/09-security.md

## Running it

| Command (from the repository root)               | What it does                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `corepack pnpm --filter @bt/api build`           | Builds `apps/api/dist/main.js`                                                                                                                   |
| `corepack pnpm --filter @bt/api migrate`         | Applies the migrations to the database named by `DATABASE_MIGRATION_URL`. Run it once after `pnpm services:up`, and after pulling new migrations |
| `corepack pnpm --filter @bt/api reconcile`       | Runs the integrity check once (docs/06-database-design.md §6). Exit code 0 when every check passes                                               |
| `corepack pnpm --filter @bt/api bootstrap-owner` | Creates the first Owner from `INITIAL_OWNER_LOGIN` and `INITIAL_OWNER_PASSWORD`, once, on a database with no user                                |
| `corepack pnpm --filter @bt/api start`           | Starts the built file. Needs the variables of `.env.example` in the environment                                                                  |
| `corepack pnpm --filter @bt/api dev`             | Runs from source and restarts on change, reading `.env`                                                                                          |

The platform pieces and the application frame exist (docs/13-delivery-plan.md, M0); the business modules follow in milestone order. Every injected dependency is named with `@Inject(TOKEN)` (docs/17-tech-stack.md).
