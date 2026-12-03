# platform/db

Connection pool, transaction helpers and the Drizzle schema (docs/06-database-design.md).

| File                  | What it holds                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| `session-settings.ts` | The limits every connection carries (06 §7.1)                                                             |
| `pool.ts`             | `createPool`: the pool, and how `int8` and `date` values arrive                                           |
| `database.ts`         | `createDatabase`: `transaction` for a command, `snapshot` for reads that must agree (docs/08-lld.md §1.2) |
| `timeouts.ts`         | The longer limits of an import, a worker job and a report                                                 |
| `limiter.ts`          | At most three snapshots at once                                                                           |
| `schema/`             | The tables, as Drizzle definitions                                                                        |
| `search-pattern.ts`   | `searchPattern`: the `LIKE` pattern of a list's search text, with `%` and `_` as ordinary characters      |

Tests that need PostgreSQL are in `apps/api/test/platform/`.

Reading values: through the pool directly, `int8` arrives as `bigint`, `date` as text and `timestamptz` as a `Date`. Through the query builder's raw `execute`, a timestamp arrives as text: ask for what you need in SQL (for example epoch milliseconds), or select through the table definitions, which convert it.
