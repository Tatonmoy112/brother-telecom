# platform/errors

How a failure becomes a response (docs/08-lld.md §1.5, codes in docs/03-srs.md §15).

| File                    | What it holds                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `app-error.ts`          | `AppError`: what a service throws, by error code                                    |
| `database-error.ts`     | `classifyDatabaseError`: deadlock, timeout, lost connection, duplicate and the rest |
| `unique-constraints.ts` | Which duplicate means which error code                                              |
| `to-problem.ts`         | `toProblem`: any thrown value to the problem body, the log level and the alert flag |

The exception filter that calls `toProblem` comes with the NestJS application.
