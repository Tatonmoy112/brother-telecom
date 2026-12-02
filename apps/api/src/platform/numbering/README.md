# platform/numbering

Display codes (docs/06-database-design.md §4.2, docs/08-lld.md §1.2, ADR-0006).

- `nextInvoice(tx)`: the gapless invoice number, from the one row of `document_counters`. It locks that row until the transaction ends, so it is always a command's last lock.
- `nextCode(tx, kind)`, `reserveCodes(tx, kind, n)`: every other code, from a PostgreSQL sequence. No lock; a rolled-back command leaves a harmless gap.
