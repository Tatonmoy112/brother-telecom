# platform/idempotency

Makes a command safe to send twice (docs/07-api-specification.md §1.2, docs/08-lld.md §1.2).

| File                     | What it holds                                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `request-hash.ts`        | `hashRequest`: the fingerprint that tells "the same request again" from "another request under a used key"                          |
| `idempotency-request.ts` | `readIdempotentRequest`: the user, the `Idempotency-Key` header, the route and the hash, from an HTTP request                       |
| `idempotency.ts`         | `Idempotency.run`: the key and the command in one transaction, the replay, the waiting limit, the one retry after a lost connection |

A controller of an idempotent command does four things in this order: parse and validate the body; `readIdempotentRequest(request)`; `idempotency.run(read, (tx) => service.command(tx, input))`; send the status and body the run returned.
