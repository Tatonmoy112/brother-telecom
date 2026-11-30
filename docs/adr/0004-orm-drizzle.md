# ADR-0004: ORM: Drizzle with SQL migrations

**Status:** Accepted (2026-11-29)

## Context

The demo has no database; it validates one JSON object in the browser. Production moves those guarantees into PostgreSQL, and several decisions depend on specific SQL features:

- `SELECT … FOR UPDATE` in a fixed order to stop two people selling the same phone (ADR-0005);
- `UPDATE … RETURNING` on a counter row for invoice numbers (ADR-0006);
- partial unique indexes (open sale line per device), expression indexes (`lower(name)`), CHECK constraints (money ≥ 0, phone format, v1 "discount = 0" on purchases) and a singleton-row constraint on `business_settings`;
- triggers and restricted grants on `audit_log` (ADR-0010);
- SQL views for reporting (ADR-0012).

The data access layer has to express these directly and keep migrations as reviewable SQL.

## Decision

Use **Drizzle ORM** with `drizzle-kit` generating plain SQL migration files that are committed and reviewed.

- The schema is defined in TypeScript in `apps/api/src/db/schema`, one file per owning module.
- Migrations are forward-only, numbered SQL files. Anything Drizzle's schema cannot describe (triggers, grants, views, partial index predicates it does not generate) is written by hand in the same migration sequence.
- Row locking uses Drizzle's `.for('update')`. Reports use the `sql` template for views and aggregates.
- A thin `TransactionRunner` in the `db` module wraps `db.transaction()` and is the only way services open a transaction. Isolation is READ COMMITTED with explicit locks.
- Migrations run as a release step before the new API version starts (11); the API never migrates on boot.
- The application connects with a role that has no DDL rights; a separate role runs migrations.

## Consequences

**Good**
- Locks, constraints and indexes are visible in code and in SQL, not hidden behind an abstraction.
- Query results are typed from the schema, and those types flow into the mapping to `packages/contracts` DTOs.
- Generated SQL is predictable, which matters when reasoning about lock order.

**Bad**
- Drizzle is younger than the alternatives, with a smaller ecosystem and occasional breaking changes; the version is pinned and upgrades are deliberate.
- No built-in NestJS module; a small provider is written and maintained in `db`.
- Less hand-holding than Prisma: relations and joins are written more explicitly, and developers need to know SQL.
- Hand-written migration parts (triggers, views) are outside the schema diff, so a checklist item in review covers them.

## Alternatives considered

- **Prisma.** Mature and widely known. Rejected: `FOR UPDATE`, partial unique indexes and CHECK constraints need raw SQL and hand-edited migrations, which are exactly the parts this design leans on.
- **TypeORM.** The default in NestJS guides. Rejected: weaker type safety, migration generation that needs frequent correction, and entity-class patterns that encourage loading and saving whole objects where targeted locked updates are needed.
- **Kysely (query builder) plus a separate migration tool.** A close second. Rejected because Drizzle gives the same SQL control with schema-driven migrations in one tool.
- **Raw `pg` with hand-written SQL.** Rejected: no typed results, and more boilerplate than the team needs.

## Related

- ADR-0005, ADR-0006, ADR-0010, ADR-0012
- Documents 06 (schema), 11 (migration step in release)

## Amendment, 2026-11-30: what the tool does not cover is verified

The database review (D-28) found that the design depends on objects Drizzle Kit does not generate: triggers, constraint triggers, column-level grants, sequence grants and role settings. They remain hand-written SQL migrations in the same sequence, but a checklist item is no longer the only control: the schema test TC-DB-01 compares the migrated database's catalog with a checked-in list, and the grants test lists every table, view and sequence from the catalog. Every constraint and index is named explicitly in the migration (document 06 §2), because the error mapping depends on the names. `drizzle-kit push` is not used against any shared database. Whether `citext` and `bytea` columns need custom column types in the pinned Drizzle version is confirmed when the first migration is written.
