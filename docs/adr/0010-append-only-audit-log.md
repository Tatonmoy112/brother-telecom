# ADR-0010: Append-only audit log

**Status:** Accepted (2026-11-29)

## Context

The demo appends one `Audit` entry per committed command: `{id, date, action, reference, reason, actor}` (`src/domain/engine.ts`, end of `transact()`). Its weaknesses (contradiction C-07):

- `date` is always today, with no time, even for a backdated transaction.
- There are no before or after values, so an edit to a supplier, a price or a setting shows that something changed but not what.
- Logins, failed logins and permission changes are not recorded, because the demo has no real login.
- "Reset workspace" erases the whole audit history and is not itself audited (`src/store/provider.tsx`, `src/domain/workspace.ts`).
- Everything lives in `localStorage`, which anyone can edit.

The system handles cash, refunds and stock write-offs performed by staff the Owner must be able to hold to account. The audit trail has to be trustworthy.

## Decision

**Table.** `audit_log` with columns: `id`, `occurred_at TIMESTAMPTZ`, `actor_id`, `action`, `entity_type`, `entity_id`, `reference` (display code such as the invoice number), `reason`, `before JSONB`, `after JSONB`, `request_id`, `ip`. Indexes on `(entity_type, entity_id)` and `(occurred_at)`.

**Writing**

- `AuditService.record(tx, entry)` is called by the service that makes the change, **inside the same transaction**. A change cannot commit without its audit row, and a rolled-back change leaves none.
- One row per user action (matching the demo's one entry per command). Records created inline, such as a new customer during a sale, get their own row sharing the same `request_id`.
- `before` and `after` hold the changed fields only for edits, and a summary (totals, device codes, customer) for transactions.
- `action` values are a code enum covering every command (`sale.confirm`, `sale.cancel`, `sale.return`, `purchase.create`, `device.adjust`, `device.supplier_return`, `supplier.update`, `settings.update`, `user.update`, …) plus security events: `auth.login`, `auth.login_failed`, `auth.logout`, `auth.password_reset`, `user.permissions_changed`. Security events with no surrounding business transaction are written in their own transaction.
- `reason` is mandatory wherever the demo required one (return, cancellation, adjustment, supplier return).
- Never stored: passwords, password hashes, session tokens.

**Immutability**

- The application's database role has `INSERT` and `SELECT` on `audit_log`, and no `UPDATE`, `DELETE` or `TRUNCATE`.
- A trigger raises an error on any `UPDATE` or `DELETE`, as a second barrier against a misconfigured role.
- There is **no "Reset workspace" in production**. Seeding and resetting exist only as scripts for development and test databases and refuse to run when the environment is production.
- Retention: kept for the life of the system; included in every backup.

**Reading.** Users with `settings.manage` see the audit history screen, with search and CSV export as in the demo, plus filters by actor, action and date and a before/after view.

## Consequences

**Good**
- The Owner can answer "who changed this price, when, and from what" and "who refunded this invoice".
- The log survives every operation the application can perform.
- A backdated entry is visible as such: business date on the document, real time in `occurred_at`.

**Bad**
- The table only grows. At this shop's volume that is a few megabytes a year; partitioning is not needed.
- `before` and `after` JSON duplicates data and must be reviewed for sensitive fields whenever a table gains a column.
- A database superuser can still alter the log. Backups and restricted production access are the control (09, 11).
- Every service method has one more mandatory step; a test asserts that each mutating endpoint produces an audit row.

## Alternatives considered

- **Port the demo's entry as is.** Rejected for the weaknesses above.
- **Database triggers capturing every row change.** Rejected: triggers do not know the user, the reason or the business action, and produce many low-level rows per sale.
- **Event sourcing** (the log is the source of truth). Rejected: far more machinery than a single shop needs.
- **Asynchronous audit through a queue.** Rejected: an entry could be lost after the change commits.
- **Hash-chained entries for tamper evidence.** Deferred; can be added without changing the table's meaning.

## Related

- ADR-0003, ADR-0008, ADR-0011
- Documents 06 (`audit_log`), 09 (audit policy), 11 (backups)
- FR-AUD requirements; NFR-SEC category; contradiction C-07 in document 14

## Amendment, 2026-11-30: what immutability means, and bounded security events

The security review (SEC-09, SEC-17) found the original wording too strong.

- The application role cannot change or remove audit entries, and a trigger now sets the timestamp, so the application cannot backdate one. That part holds, and is tested by connecting as that role.
- Anyone holding the schema-owner credential **can** alter audit history. The original text admitted only "a superuser". The compensating control is a nightly digest of each day's entries written to the add-only backup bucket, which makes a later change detectable (document 09 §7, reconciliation R-12).
- Events that anyone can cause without signing in (failed sign-ins, refusals, policy reports) no longer go to the permanent audit log. They go to `security_events`, kept 90 days. A failed sign-in with an unknown login stores no login text.
- Posted documents are immutable at the database: the application role has insert-only grants on them (document 06 §8.1).

## Amendment, 2026-11-30: the digest is defined exactly and checked off the server

The database review (D-28) found that the digest comparison could not run as described: the worker's storage key cannot read the bucket it writes to, and the hashed form of a row was not defined, so a different session time zone would have produced a different hash. Now: the digest expression is fixed in document 06 §4.9 (one UTC day, fixed column order, epoch microseconds, written at least one hour after the day ends); the timestamp trigger uses `clock_timestamp()`; the comparison is made monthly from outside the server against the first stored version of each digest (document 11 §5.4); a restore writes a marker so the days after the recovery point are skipped.
