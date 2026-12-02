# 16. Engineering standards

This document is the single home of the rules for writing code in this repository. Each rule says how it is enforced. A rule enforced by a tool cannot be skipped; a rule enforced by review is on the pull request checklist.

The rules exist to keep the code **modern, simple, safe and easy to grow**. If a rule gets in the way of that, change the rule here and in the tool configuration in the same pull request. Do not work around it.

Tooling choices are recorded in [ADR-0018](adr/0018-toolchain-and-quality-gates.md); the stack is in [17-tech-stack.md](17-tech-stack.md).

## 1. How rules are enforced

| Gate | When it runs | What it checks | Configuration |
|---|---|---|---|
| Editor | While typing | Format on save, lint errors inline | `.editorconfig`, ESLint and Prettier extensions |
| Pre-commit hook | `git commit` | Lint and format of staged files | `.husky/pre-commit`, `lint-staged.config.mjs` |
| Commit message hook | `git commit` | Conventional commit format | `.husky/commit-msg`, `commitlint.config.mjs` |
| Local check | `pnpm check` before pushing | Format, lint, types, tests, unused code, document cross-references | `package.json` |
| CI | Every pull request and push | The same checks, plus build, integration and end-to-end tests | `.github/workflows/ci.yml` |
| Security CI | Every pull request, push and weekly | CodeQL, secret scan, dependency audit | `.github/workflows/security.yml` |
| Review | Every pull request | The checklist in `.github/pull_request_template.md` | — |

Lint warnings fail the build (`--max-warnings 0`). Hooks are never bypassed with `--no-verify`.

All lint rules live in `packages/config/eslint/`. All compiler rules live in `packages/config/tsconfig/`.

## 2. Modern syntax

| Rule | Enforced by |
|---|---|
| ES modules only (`import` / `export`). No `require`, no CommonJS | `"type": "module"`, `verbatimModuleSyntax` |
| `const` by default, `let` when reassigned, never `var` | `no-var`, `prefer-const` |
| `async` / `await`. Every promise is awaited, returned or explicitly handled | `no-floating-promises`, `no-misused-promises`, `await-thenable` |
| Template literals, object shorthand, spread, arrow callbacks | `prefer-template`, `object-shorthand`, `prefer-spread`, `prefer-arrow-callback` |
| Optional chaining `?.` and nullish coalescing `??` instead of `&&` chains and `\|\|` defaults | `prefer-optional-chain`, `prefer-nullish-coalescing` (typescript-eslint stylistic) |
| `===` always | `eqeqeq` |
| No enums and no namespaces. Use a union type, or an `as const` object when values are needed at run time | `no-restricted-syntax` |
| `import type` for type-only imports | `consistent-type-imports` |
| `type` aliases, not `interface` | `consistent-type-definitions` |
| Named exports only. Default exports only where a framework requires one (Next.js pages, config files) | `import-x/no-default-export` |
| `satisfies` to check a literal against a type without widening it | Review |

Union instead of enum:

```ts
export const DEVICE_STATUSES = ["in_stock", "sold", "quarantined", "written_off", "returned_to_supplier"] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];
```

## 3. Type safety

| Rule | Enforced by |
|---|---|
| `strict` plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noPropertyAccessFromIndexSignature`, `noUnusedLocals`, `noUnusedParameters` | `packages/config/tsconfig/base.json` |
| No `any`. Use `unknown` and narrow | `no-explicit-any`, `no-unsafe-*` |
| No non-null assertion `!` | `no-non-null-assertion` |
| No `@ts-ignore` or `@ts-nocheck`. `@ts-expect-error` only with a written reason | `ban-ts-comment` |
| Every `switch` over a union handles every member | `switch-exhaustiveness-check` |
| Exported functions declare their return type | `explicit-module-boundary-types` |
| Class members that never change are `readonly` | `prefer-readonly` |
| Types for API data are inferred from schemas in `@bt/contracts`. They are never written by hand a second time | Review |
| Data from outside (HTTP, files, environment) is `unknown` until parsed by a schema | Review; §7 |

## 4. Simple code

| Rule | Limit | Enforced by |
|---|---|---|
| Cyclomatic complexity per function | 10 | `complexity` |
| Function length | 60 lines | `max-lines-per-function` |
| File length | 300 lines | `max-lines` |
| Nesting depth | 3 | `max-depth` |
| Parameters | 4; beyond that pass one object | `max-params` |
| No nested ternaries, no reassigning parameters, no `else` after `return` | — | `no-nested-ternary`, `no-param-reassign`, `no-else-return` |

Working rules, checked in review:

1. One file, one responsibility. If the description needs "and", split it.
2. Return early. Handle the failure cases first, then the main path without nesting.
3. Do not abstract until the third use. Two similar pieces of code are fine.
4. No clever generics. If a type needs a comment to be understood, simplify it.
5. A comment explains why, never what. Remove commented-out code.
6. Put a rule in the lowest layer that can hold it: database constraint, then domain function, then service.
7. Prefer a pure function in `@bt/domain` over a method that needs a database to test.

## 5. Naming and files

| Thing | Convention | Enforced by |
|---|---|---|
| Files and folders | `kebab-case` | `check-file/filename-naming-convention` |
| Types, classes, React components | `PascalCase` | `naming-convention` |
| Variables, functions, parameters | `camelCase` | `naming-convention` |
| Constants | `UPPER_CASE` or `camelCase` | `naming-convention` |
| Booleans | Start with `is`, `has`, `can`, `should`, `must`, `did` or `will` | `naming-convention` |
| Money | `…Minor` in code, `…_minor` in SQL, always `bigint` | Review; §6 |
| Database | `snake_case`, plural tables | Review; document 06 §2 |
| API JSON | `camelCase` properties, `snake_case` enum values | Review; document 07 §1 |

File suffixes state the role:

| Suffix | Role | Lives in |
|---|---|---|
| `.controller.ts` | HTTP routes | `modules/<name>/controllers/` |
| `.service.ts` | Application service (commands) | `modules/<name>/services/` |
| `.repository.ts` | SQL access | `modules/<name>/repositories/` |
| `.presenter.ts` | Response building by permission | `modules/<name>/presenters/` |
| `.schema.ts` | Zod schema | `packages/contracts/src/` |
| `.test.ts` | Unit or integration test, beside the code or under `test/` | — |
| `.spec.ts` | Playwright end-to-end test | `apps/web/e2e/` |

## 6. Structure and scalability

| Rule | Enforced by |
|---|---|
| API modules import only the modules allowed in the graph of document 05 B.3 | `boundaries/dependencies` (policies in `packages/config/eslint/boundaries.mjs`) |
| A module writes only the tables it owns and reads other modules' data through their services. `reporting` may read anything and writes nothing | Review; ADR-0002 |
| `@bt/domain` is pure: no Node.js APIs, no frameworks, no database, no clock, no timers | `no-restricted-imports`, `no-restricted-globals`, `boundaries/dependencies` |
| The web app never imports API or database code; the API never imports web code | `no-restricted-imports`, `boundaries/dependencies` |
| Web features do not import each other. Shared pieces move to `components/` or `lib/` | `boundaries/dependencies` |
| Only the `clock` module reads the system clock in the API and domain | `no-restricted-syntax` (bans `new Date()` and `Date.now()`) |
| Money is `bigint` poisha. An amount a user types is a string until `parseMoney` in `@bt/domain` turns it into `bigint`; it is never a `number`, in the API, the domain or the web app. No `parseFloat` / `parseInt` in business code | `no-restricted-syntax`; unit tests of `parseMoney` |
| Business dates are `YYYY-MM-DD` strings; timestamps are UTC | Review; ADR-0008 |
| One transaction per command, started in the application service | Review; document 08 |
| Every list endpoint is paged and sorted on the server | Review; document 07 §1.1 |
| Every new query uses an index; the plan is checked for any table expected to exceed 10,000 rows | Review |
| No state is kept in process memory between requests (so a second API instance can be added) | Review |
| Configuration comes only from validated environment variables | Review; `platform/config` |

What keeps the system easy to grow:

- **Adding a feature** means adding files inside one module, a schema in `@bt/contracts`, and a migration. Other modules do not change.
- **Adding a module** means one folder and one line in the boundary graph.
- **Splitting a module out later** is possible because modules already talk only through services.
- **Scaling up** means a bigger database or a second API container; nothing in the code assumes a single instance.

## 7. Secure coding

| Rule | Enforced by |
|---|---|
| Every request body, query and parameter is parsed with a Zod schema before use | Review; start-up check added in M1 |
| Every route declares its permission. A route without one fails at start-up (deny by default) | Start-up check (`RouteDeclarationsCheck`, built); document 09 |
| Authorisation is checked on the server for every request. Hiding a button is not security | Review; integration tests per permission |
| Fields a user may not see are never selected from the database for that user | Review; presenter tests |
| SQL is always parameterised. No query built by string concatenation or template text; `sql.raw` is banned; sort and filter keys are mapped to columns in code | Lint bans on `sql.raw` and on passing a concatenated or interpolated string to `query` or `execute`; CodeQL |
| No `eval`, `new Function`, dynamic `require`, or shell commands | `no-eval`, `no-new-func`, `security/detect-*` |
| Random values for tokens and IDs come from `node:crypto`, never `Math.random` | `no-restricted-syntax`, `security/detect-pseudoRandomBytes` |
| Regular expressions must not be open to catastrophic backtracking | `security/detect-unsafe-regex` |
| Passwords are hashed with argon2id. Session tokens are stored only as hashes | Review; document 09 |
| No secrets in the repository, in logs, in error messages or in test fixtures | gitleaks; GitHub push protection; `.gitignore` for `.env*`, data files and key files; review |
| **The repository is public (D-23).** Never commit real client data, production or staging hostnames and addresses, account names, provider console details or incident details. They belong in the private operations notebook | Review; `.gitignore`; the rule is repeated in `CLAUDE.md` and `SECURITY.md` |
| Production secrets and real client files never enter the working tree or an AI assistant session | Rule for the developer; document 11 §13 |
| The application database role holds exactly the grants in document 06 §8.1 | Test connected as `bt_app` in CI; start-up check |
| `dangerouslySetInnerHTML` is never used | Lint ban |
| A change to sign-in, guards, response views, grants or migrations records a pass against the checklist in document 09 §12 in its pull request | PR template |
| No personal data (names, mobiles, addresses) in logs | Review |
| Uploaded images are type-checked, size-limited and re-encoded before storage | Review; ADR-0014 |
| CSV and Excel cells starting with `=`, `+`, `-`, `@` are escaped | Unit test in `@bt/domain` |
| Errors returned to the browser carry a code and message only, never a stack trace or SQL | Single exception filter; document 08 §1.5 |
| Dependencies are pinned to exact versions, installed from the lockfile, audited, and not installed until 7 days after publication | `saveExact`, `--frozen-lockfile`, `pnpm audit`, `minimumReleaseAge` in `pnpm-workspace.yaml` |
| Install scripts of dependencies do not run unless listed | `allowBuilds` in `pnpm-workspace.yaml` |
| GitHub Actions are referenced by full commit hash, with the release in a comment. Container images are referenced by tag and digest | Review; Dependabot updates both |
| The application database account cannot alter schema or change audit rows | Database roles; document 06 §8 |

## 8. Errors and logging

| Rule | Enforced by |
|---|---|
| Throw a typed domain error with a code from SRS §15. Never throw strings | Review |
| Never swallow an error. An empty `catch` is not allowed | `no-empty` |
| No `console.*`. Use the logger | `no-console` |
| Log once, at the boundary, with the request ID | Review |
| A log line never holds a request body, a query string, a cookie or header value, a database error's message or a query's parameters | `platform/logging`; integration tests that search the whole log output |
| Every dependency injected into a NestJS class is named with `@Inject(TOKEN)` (document 17) | Start-up fails otherwise; the tests start the real application |
| A NestJS class that exists only to carry a decorator (a module) may be empty; any other empty class is refused | `no-extraneous-class` with `allowWithDecorator`, for `apps/api` only |
| A database CHECK violation reaching the API is a defect, not a user error | Alert; document 08 §1.5 |

## 9. Database

| Rule | Enforced by |
|---|---|
| The schema changes only through committed migrations | CI migration check (M0) |
| Migrations are forward-only and must work with the previous application release | Review |
| Every invariant in document 06 is a constraint, not only application code | Review |
| No `ON DELETE CASCADE` on business tables; nothing is hard-deleted | Review |
| Locks are taken in the order in document 06 §7 | Review; concurrency tests |
| Row locks are `FOR NO KEY UPDATE`, never plain `FOR UPDATE` | Review; TC-DB-18 |
| Nothing slow or external runs inside a transaction: no password hashing, no object-storage call, no file parsing (document 06 §7.1) | Review; TC-DB-06 |
| A command that changes many rows the same way uses one set-based statement per 500 rows, not a statement per row | Review; TC-DB-18 |
| Every constraint and index is named explicitly, by the naming rule of document 06 §2 | Schema test TC-DB-01 |
| A module writes only the tables it owns (document 05 B.3); another module's data is changed through its service | Lint dependency rule; TC-X-29 |
| A row that may be used once (an approval, an authenticator step, a backup code, a challenge) is claimed by a conditional `UPDATE … WHERE <not yet used>`, and zero rows means refusal | Review; TC-DB-05 |
| A posted document is never edited or deleted. A mistake is undone by its void command, which leaves the original and a reversal | Grants (document 06 §8.1); TC-AUD-06 |
| Data is repaired only by a reviewed migration that writes its own audit entry, never in a console (document 11 §9) | Review |
| A timeout is never retried; only a lost connection is, and only for a request that carries an idempotency key | TC-DB-09, TC-DB-11 |

## 10. API

| Rule | Enforced by |
|---|---|
| Contract first: write the schema in `@bt/contracts`, then the endpoint, then the screen | Review |
| Errors use the problem format and codes of document 07 §1.4 | Exception filter; integration tests |
| Mutating `POST` endpoints require `Idempotency-Key`; master-data `PATCH` requires `If-Match` | Interceptor; integration tests |
| The committed OpenAPI file always matches its source | CI regenerates it and fails on any difference. Until milestone M0 the source is the endpoint table in document 07; from M0 it is the schemas in `@bt/contracts`, and the table is then generated from them |
| No breaking change to a response without a coordinated release | Review of the OpenAPI diff in the pull request |

## 11. Testing

| Rule | Enforced by |
|---|---|
| A new business rule comes with a unit test | Review |
| A new endpoint comes with an integration test against real PostgreSQL, including its permission cases | Review |
| A bug fix starts with a failing test | Review |
| Coverage in `@bt/domain` is at least 90% (threshold switched on with the first domain code) | Vitest coverage threshold |
| No skipped or focused tests on the release branch | `forbidOnly` in Playwright; review |
| A test level cannot pass by being empty | `pnpm test:floor`: the number of unit, integration and end-to-end test files must be at or above `tools/test-floor.json`. Playwright runs without `--pass-with-no-tests`. The floor is raised in the pull request that adds tests and is never lowered |
| Tests do not depend on each other or on the real clock | Review; injected clock |

Test levels and the catalogue are in [10-test-strategy.md](10-test-strategy.md).

## 12. Git and review

| Rule | Enforced by |
|---|---|
| Production work is on `v2`. `main` holds the confirmed demo and is not changed | Branch protection (owner sets on GitHub) |
| Short-lived branches from `v2`: `feat/…`, `fix/…`, `docs/…`, `chore/…` | Review |
| Conventional commits: `type(scope): subject`, e.g. `feat(sales): confirm sale endpoint` | commitlint |
| One pull request, one purpose. Aim for under 400 changed lines | Review |
| At least one approving review; CI green; squash merge | Branch protection |
| The pull request names the requirement it implements | PR template |

Allowed commit types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.

### 12.1 Branch protection for `v2`

Set by the repository owner on GitHub (Settings → Branches, or the command below). It is not something a commit can do.

| Setting | Value |
|---|---|
| Require a pull request before merging | On |
| Required status checks | `Format, lint, typecheck, unused code, docs`; `Unit and integration tests`; `Build`; `End-to-end tests`; `CodeQL`; `Secret scan`; `Dependency audit` |
| Require branches to be up to date | On |
| Required approvals | 1 once a second person is on the team (document 09 §10 states the same). With one developer, set 0: GitHub does not let an author approve their own pull request, so 1 would block every merge |
| Allow force pushes, allow deletions | Off |
| Apply to administrators | On |

```bash
gh api -X PUT repos/Tatonmoy112/brother-telecom/branches/v2/protection --input - <<'JSON'
{
  "required_status_checks": {
    "strict": true,
    "contexts": [
      "Format, lint, typecheck, unused code, docs",
      "Unit and integration tests",
      "Build",
      "End-to-end tests",
      "CodeQL",
      "Secret scan",
      "Dependency audit"
    ]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": { "required_approving_review_count": 0 },
  "restrictions": null,
  "allow_force_pushes": false,
  "allow_deletions": false
}
JSON
```

`main` gets the same protection with no required checks, so the confirmed demo cannot be changed by accident.

## 13. Documentation

| Rule | Enforced by |
|---|---|
| A change in behaviour updates SRS, API specification or database design in the same pull request | PR template |
| A decision with lasting effect gets an ADR | Review |
| Every ID referenced in `docs/` exists and every link resolves | `pnpm docs:check` in CI |

## 14. Web and accessibility

| Rule | Enforced by |
|---|---|
| Hooks follow the rules of hooks | `react-hooks` |
| Images have alt text; inputs have labels; interactive elements are reachable by keyboard | `jsx-a11y` |
| Server data is read through the query layer, never fetched ad hoc in components | Review |
| Forms validate with the same `@bt/contracts` schema the API uses | Review |
| The layout and wording confirmed in the demo are not changed without a change request | Visual regression tests; review |

## 15. Dependencies

| Rule | Enforced by |
|---|---|
| Add a dependency only when writing the code yourself would be worse. State the reason in the pull request | Review |
| Exact versions; lockfile committed; installs in CI use `--frozen-lockfile` | `saveExact`; CI |
| Unused dependencies, files and exports are removed | `knip` |
| Updates arrive weekly as grouped pull requests | Dependabot |

Note for the skeleton: `knip` reports unused dependencies as warnings, because the frameworks are declared before any code uses them. Switch `dependencies` and `devDependencies` to `"error"` in `knip.json` at the end of milestone M1.

## 16. Exceptions

A rule may be disabled on one line with `// eslint-disable-next-line <rule> -- <reason>`. The reason is mandatory, unused disables are errors, and the reviewer must agree. A rule is never disabled for a whole file or folder without changing this document.
