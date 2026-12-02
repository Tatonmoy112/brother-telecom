# platform/logging

Structured JSON logging with request IDs. No personal data or secrets in logs.

| File                    | What it holds                                                               |
| ----------------------- | --------------------------------------------------------------------------- |
| `logger.ts`             | `createLogger`: the process's `pino` logger                                 |
| `request-id.ts`         | Which ID a request gets                                                     |
| `request-middleware.ts` | The first middleware: ID, request context, and the one log line per request |
| `describe-error.ts`     | What a log line may say about a failure                                     |
