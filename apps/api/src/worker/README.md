# Worker

The same program in worker mode (`APP_MODE=worker`): no HTTP server, only the scheduled jobs of docs/08-lld.md §9.

| File               | What it holds                                                             |
| ------------------ | ------------------------------------------------------------------------- |
| `worker.ts`        | The loop: every half minute, run the jobs that are due, one after another |
| `jobs.ts`          | The list of jobs: each schedule with its work                             |
| `worker.module.ts` | Starts the loop with the application and stops it before the pool closes  |

The runner, the schedules and the alert are in `platform/jobs`.

`reconciliation/` holds the nightly integrity check: one SQL statement for each assertion of docs/06-database-design.md §6, and `reconcile`, which runs them and reports IDs and counts.
