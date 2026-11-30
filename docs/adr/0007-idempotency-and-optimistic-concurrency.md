# ADR-0007: Idempotency and optimistic concurrency

**Status:** Accepted (2026-11-29)

## Context

The demo protects saves in two ways (`src/store/provider.tsx`, `src/domain/engine.ts`):

- **Request keys.** Each save carries a key (`REQ-…`). A key already in `processed[]` is rejected with "This transaction has already been submitted." The list grows without limit.
- **Snapshot comparison.** Before saving, the stored workspace is compared with the copy the user was looking at; any difference rejects the save with "Workspace changed. Review the latest records and try again."

In production the first problem is real and common: on a shop's internet connection a "Confirm sale" request can succeed on the server while the response is lost. The user or the browser retries, and without protection the phone is invoiced twice or the retry fails confusingly. The second mechanism has no equivalent, because there is no single snapshot; what remains is two people editing the same supplier, customer, product or setting.

## Decision

**Idempotency for transactional POSTs**

- Every mutating `POST` (`/purchases`, `/sales`, `/sales/:id/returns`, `/sales/:id/cancel`, `/devices/:id/supplier-return`, `/devices/:id/adjustments`, and creation of master data) requires an `Idempotency-Key` header containing a UUID. A missing key returns HTTP 400.
- The web app generates the key when the form opens (for a sale, when the preview is produced) and reuses it for every retry of that submission. A new key is generated only after success or after the user edits the form.
- Table `idempotency_keys (user_id, key, route, request_hash, status_code, response, created_at)` with primary key `(user_id, key)`.
- The key is **reserved as the first statement of the business transaction**: `INSERT INTO idempotency_keys (user_id, key, route, request_hash) … ON CONFLICT (user_id, key) DO NOTHING`. The stored response is written to that row at the end of the same transaction. Either the business change and the key both exist, or neither does.
- On a request whose key already exists:
  - same route and same `request_hash`: return the stored status and response body, with header `Idempotent-Replay: true`. No second record is created.
  - different route or hash: HTTP 422 "key reused with a different request".
- Two concurrent requests with the same key: the second request's insert waits on the first one's uncommitted row. If the first commits, the second insert reports a conflict, and the request reads the row and replays the stored response. If the first rolls back, the second insert succeeds and the request runs the command itself. Because the reservation happens before any device is locked, the second request can never fail with a business error (such as "device no longer in stock") caused by its own first attempt. (Amended 2026-11-30: the earlier design looked the key up before the transaction and inserted it at the end, which allowed exactly that failure.)
- Keys are scoped to the user: the primary key is `(user_id, key)`, so a key sent by one user can never replay a response belonging to another.
- Only successful (2xx) outcomes are stored. A validation failure stores nothing, so the user can correct the form and resubmit with the same key.
- Keys older than 30 days are purged by a scheduled job.
- `POST /sales/preview` writes nothing and needs no key.

**Optimistic concurrency for master data**

- `suppliers`, `customers`, `brands`, `models`, `variants`, `users`, `business_settings` and `devices` carry `version int`.
- `GET` returns `ETag: "<version>"`. `PATCH` requires `If-Match`; a stale version returns HTTP 412 and the web app shows "This record was changed by someone else" with the latest values.
- Missing `If-Match` on `PATCH` returns HTTP 428.

Transactional documents (purchases, sales, returns) are never edited, so they need no version; their safety comes from row locks (ADR-0005).

## Consequences

**Good**
- A retried sale is harmless: the user lands on the invoice that was already created. This is a deliberate improvement on the demo, which shows an error on replay.
- The idempotency table is bounded, unlike the demo's `processed[]`.
- Lost-update protection is per record, so two people can edit different suppliers at once; the demo would reject one of them.

**Bad**
- Every form must manage a key and its lifetime; a shared hook in `apps/web` handles this.
- Stored responses must be filtered for the same user only; the key is scoped by `user_id` for that reason.
- Storing response JSON duplicates data for 30 days.
- A replayed response reflects the record as it was at creation, not as it is now.

## Alternatives considered

- **Reject replays with an error, as the demo does.** Rejected: the user cannot tell whether the sale was saved.
- **Natural-key deduplication** (same customer, same devices, same day). Rejected: fragile, and the device lock already rejects a true duplicate without telling the user the first one succeeded.
- **Write the key after commit in a separate step.** Rejected: a crash between the two leaves a saved sale with no key.
- **Redis for keys.** Rejected: adds a component and loses atomicity with the business transaction.
- **Pessimistic edit locks on master data.** Rejected: abandoned locks need clean-up, and conflicts are rare.

## Related

- ADR-0003, ADR-0005, ADR-0016
- Documents 07 (header conventions, error codes), 08, 10 (replayed-key test)
- NFR-AVL and NFR-USE categories; Q-19 (online only, safe retry)

## Amendment, 2026-11-30: retry after a lost connection

The database review (D-28) fixes one rule for a connection lost during a database switch-over (document 06 §7.1). The server retries a command once, on a fresh connection, **only when it carries an idempotency key**: if the first attempt had committed, the key replays its stored response. A request without a key is not retried by the server and returns `503`; a master-data edit that had in fact committed then answers `412` to the browser's repeat, and the screen reloads the record. The limit of three requests waiting on one key is counted in the API process. `Idempotency.run` is entered after the body is validated and never contains password hashing or a storage call.
