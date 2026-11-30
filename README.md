# Brother Telecom

Shop management system for a mobile-phone retailer: purchases, IMEI-level stock, sales and invoices, returns, reports.

This branch (`v2`) is the production system. It currently contains the specification, the folder structure and the engineering rules. **No application code has been written yet.**

The workflow was confirmed with the client using a demo. The demo is on the `main` branch, frozen at the tag `demo-v1-confirmed`:

```bash
git show demo-v1-confirmed:README.md              # read a demo file
git worktree add ../bt-demo demo-v1-confirmed     # check the demo out beside this folder
```

## Where to start

| You want to                          | Read                                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Understand the business and scope    | [docs/01-business-analysis-and-brd.md](docs/01-business-analysis-and-brd.md)                                  |
| See the screens and user stories     | [docs/02-prd.md](docs/02-prd.md)                                                                              |
| Know exactly what the system must do | [docs/03-srs.md](docs/03-srs.md)                                                                              |
| Understand how it is built           | [docs/05-architecture.md](docs/05-architecture.md)                                                            |
| Write code                           | [docs/16-engineering-standards.md](docs/16-engineering-standards.md), then [CONTRIBUTING.md](CONTRIBUTING.md) |
| See every technology used            | [docs/17-tech-stack.md](docs/17-tech-stack.md)                                                                |
| See all documents                    | [docs/README.md](docs/README.md)                                                                              |

## Repository layout

```
apps/
  api/          NestJS API (also runs as the scheduled-job worker)
  web/          Next.js web application
packages/
  domain/       pure business rules, no I/O
  contracts/    Zod schemas and types shared by API and web
  config/       shared TypeScript and ESLint presets
infra/          local services (Compose), Dockerfiles, reverse proxy
tools/          repository scripts
docs/           specification, architecture, ADRs
```

Each folder has a README saying what belongs in it.

## Setup

Requirements: Node.js 24, Docker.

```bash
corepack enable              # once per machine; makes `pnpm` available (may need an administrator shell on Windows)
pnpm install
cp .env.example .env         # then fill in SESSION_TOKEN_PEPPER
pnpm services:up             # local PostgreSQL and S3 mock
```

If `corepack enable` is not possible, prefix commands with `corepack`, for example `corepack pnpm install`.

## Commands

| Command                                   | Does                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------ |
| `pnpm check`                              | Everything CI checks: format, lint, types, tests, unused code, documents |
| `pnpm lint` / `pnpm lint:fix`             | ESLint                                                                   |
| `pnpm typecheck`                          | TypeScript for every package                                             |
| `pnpm test` / `pnpm test:watch`           | Vitest                                                                   |
| `pnpm format`                             | Prettier                                                                 |
| `pnpm knip`                               | Unused files, exports and dependencies                                   |
| `pnpm docs:check`                         | Cross-references in `docs/`                                              |
| `pnpm docs:openapi`                       | Regenerates `docs/api/openapi.yaml`                                      |
| `pnpm services:up` / `pnpm services:down` | Local PostgreSQL and S3 mock                                             |

Run `pnpm check` before pushing.

## Status

| Item                           | State                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Specification and architecture | Written; client questions answered by the project owner, awaiting the client's signature on the sign-off sheet ([docs/14](docs/14-decisions-and-open-questions.md)) |
| Folder structure and rules     | Done                                                                                                                                                                |
| Application code               | Milestone M0 (foundation) may start now; business modules wait for the client's answers ([docs/13](docs/13-delivery-plan.md))                                       |
