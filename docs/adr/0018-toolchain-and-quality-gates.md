# ADR-0018: Toolchain and quality gates

**Status:** Accepted, 2026-11-29

## Context

The demo was written quickly to confirm a workflow. It had one lint preset, no commit rules, no boundary checks, and its access rules ran only in the browser. The production system must stay readable and safe as it grows and as people join, and the rules in [16-engineering-standards.md](../16-engineering-standards.md) are only useful if a tool enforces them.

The repository is a pnpm monorepo with two applications and three packages (ADR-0001).

## Decision

1. **pnpm workspaces, run through Corepack.** `packageManager` in the root `package.json` fixes the pnpm version. No task runner on top (no Turborepo or Nx).
2. **Strict TypeScript from the first line.** One base preset in `packages/config/tsconfig/base.json` with `strict` and the additional checks listed in document 16 §3. Applications and packages extend it.
3. **TypeScript 6.0, not 7.0.** The type-aware lint rules do not support TypeScript 7 yet.
4. **One flat ESLint configuration** in `packages/config/eslint/`, re-exported by the root `eslint.config.mjs`. It uses the type-checked strict presets, module boundary policies generated from the module graph of ADR-0002, security rules, and project-specific bans (enums, system clock, `Math.random`, `parseFloat` in business code).
5. **Prettier owns formatting.** ESLint rules that overlap are switched off. Documents under `docs/` are not reformatted.
6. **Git hooks with husky.** Pre-commit runs lint and format on staged files; commit-msg enforces conventional commits.
7. **Supply-chain rules in `pnpm-workspace.yaml`.** Exact versions, a 7-day minimum release age, and an explicit allow-list for dependency install scripts.
8. **Merge gates.** A pull request merges only when all of these pass:

| Gate | Workflow |
|---|---|
| Format, lint (zero warnings), typecheck, unused code, document cross-references | `ci.yml` / `quality` |
| Unit and integration tests with coverage | `ci.yml` / `test` |
| Build | `ci.yml` / `build` |
| End-to-end tests | `ci.yml` / `e2e` |
| CodeQL, secret scan, dependency audit | `security.yml` |
| One approving review | Branch protection |

9. **Internal packages are consumed as source.** `@bt/domain` and `@bt/contracts` export their TypeScript files directly; the applications compile them. There is no separate build step for packages.

## Consequences

Good:

- A rule that matters is checked by a machine, at commit time and again in CI.
- New contributors, including AI assistants, get immediate and specific feedback.
- Module boundaries cannot erode silently: a forbidden import is a lint error naming both modules.
- The same `pnpm check` runs locally and in CI.

Costs:

- Strict rules slow the first days of a new contributor.
- Type-aware linting is slower than syntax-only linting.
- Staying on TypeScript 6 until the lint stack supports 7 is a deliberate lag.
- Without a task runner there is no build cache; acceptable at this size.
- `eslint-plugin-jsx-a11y` currently declares support only up to ESLint 9. It was verified to work on ESLint 10 here, but the peer warning remains until the plugin is updated.

## Alternatives considered

| Alternative | Why not |
|---|---|
| Turborepo | Planned at first. Removed during setup: it adds a tool and a requirement for a global package manager binary, for a cache that five small packages do not need |
| Biome instead of ESLint and Prettier | Faster, but has no equivalent of the module boundary policies and type-aware rules this design depends on |
| ESLint configuration per package | Rules would drift between packages |
| Building internal packages to `dist` | Extra build step and stale-output problems for no benefit inside one repository |
| Relaxed TypeScript now, strict later | Tightening later means fixing every file at once; it rarely happens |

## Related

ADR-0001, ADR-0002, ADR-0017; documents [16](../16-engineering-standards.md) and [17](../17-tech-stack.md); NFR-MNT.
