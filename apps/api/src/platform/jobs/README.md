# platform/jobs

Scheduled jobs (docs/08-lld.md §9, docs/11-deployment-operations.md §8).

| File               | What it holds                                                                           |
| ------------------ | --------------------------------------------------------------------------------------- |
| `job-schedules.ts` | Which jobs this build contains, and when each runs                                      |
| `schedule.ts`      | When a job is due, worked out from the time and its last run; nothing is kept in memory |
| `job-runner.ts`    | One run: the advisory lock, the `job_runs` row, the alert on failure                    |
| `alert.ts`         | Posts a failure to `ALERT_WEBHOOK_URL`                                                  |
| `clock-check.ts`   | The hourly comparison of the application's clock with the database's                    |
| `job-health.ts`    | The rule behind `/api/health/jobs`                                                      |

A job's work lives with the module that owns its data; `src/worker/jobs.ts` puts the list together.
