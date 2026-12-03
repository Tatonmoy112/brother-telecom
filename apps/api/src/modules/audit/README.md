# audit module

Append-only audit log and audit history.

- **Owns tables:** audit_log
- **Design:** docs/adr (ADR-0010); docs/08-lld.md §7 ("Audit history as built"); docs/09-security.md §7
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

| Folder          | What it holds                                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `controllers/`  | `audit.controller.ts`: the list, one entry and the CSV export (API-AUD-01 to 03)                                                                                                                        |
| `services/`     | `audit.service.ts`: the one writer of `audit_log`. `audit-history.service.ts`: reading it. `audit-digest.ts` and `audit-digest.job.ts`: the daily digest and the job that stores it (docs/08-lld.md §9) |
| `repositories/` | The queries of the history: the filter, a page, the count, one entry                                                                                                                                    |
