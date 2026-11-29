# ADR-0003: Command-to-service mapping

**Status:** Accepted (2026-11-29)

## Context

Every write in the demo is a `Command` (the union in `src/domain/types.ts`) passed to `transact()` in `src/domain/engine.ts`. A command either fully applies or throws, and the whole workspace is then re-validated (`src/domain/validation.ts`). Two commands, `saleEntry` and `purchaseEntry`, call `transact()` recursively to create a customer, supplier, brand, model or variant in the same step as the sale or purchase. Three commands (`pay`, `collectCustomer`, `amendPurchase`) are blocked.

The client confirmed behaviour at this command level, so the production API should keep the same unit of work: one user action, one atomic change.

## Decision

Each demo command becomes one application-service method that runs in exactly one database transaction, behind one endpoint.

| Demo command | Endpoint | Service method |
|---|---|---|
| `purchaseEntry`, `purchase` | `POST /purchases` (body may embed a new supplier and new brand, model or variant) | `PurchasingService.create` |
| `saleEntry`, `sale` (dry run) | `POST /sales/preview` (no writes, no number consumed) | `SalesService.preview` |
| `saleEntry`, `sale` | `POST /sales` (body may embed a new customer; `exchangeReturnId` makes it an exchange) | `SalesService.confirm` |
| `customerReturn` | `POST /sales/:id/returns` | `SalesService.returnLine` |
| `cancelSale` | `POST /sales/:id/cancel` | `SalesService.cancel` |
| `supplierReturn` | `POST /devices/:id/supplier-return` | `PurchasingService.returnDevice` |
| `adjust` | `POST /devices/:id/adjustments` | `InventoryService.adjust` |
| `customer`, `supplier`, `brand`, `model`, `variant`, `user`, `settings` | REST `POST` and `PATCH` on the resource, with If-Match (ADR-0007) | the owning module's service |
| `pay`, `collectCustomer`, `amendPurchase` | not exposed in v1 | `PaymentsService.record` and `allocate` exist internally for later use |

Rules for every service method:

1. The controller validates the body against the `packages/contracts` schema, checks the permission, and passes the idempotency key (ADR-0007).
2. The service opens one transaction through `db` and passes the transaction handle to every other service it calls. Inline creation of a customer, supplier or product is a plain call to `PartiesService` or `CatalogService` with that handle, replacing the demo's nested `transact()`.
3. Steps run in a fixed order: lock rows, load state, run pure checks from `packages/domain`, write, record payments, take document numbers, write the audit entry, store the idempotency response, commit.
4. Pure checks and calculations are not rewritten in services; they are imported from `packages/domain`.
5. Any failure rolls back everything, including inline-created records and consumed numbers.
6. The demo's whole-workspace `validateWorkspace()` is not run per request. Each of its checks becomes either a database constraint (06) or a named invariant asserted by the nightly reconciliation job (ADR-0012).

## Consequences

**Good**
- The confirmed workflows map one-to-one, so every demo engine test has an obvious API equivalent (ADR-0017).
- Preview and confirm share one code path up to the write step, so the preview cannot disagree with the saved invoice.
- Partial saves cannot occur: a purchase never exists without its devices, payment and audit entry.

**Bad**
- `POST /purchases` and `POST /sales` accept embedded "new" records, which makes their bodies and permission checks more complex than plain REST (staff with `purchase.create` but without `catalog.manage` must use existing records).
- Long transactions hold device locks while several modules run. Bounded by invoice size; measured against NFR-PERF.
- Integrity that the demo re-checked on every save is now only as strong as the constraints and the nightly job.

## Alternatives considered

- **Single generic `POST /commands` endpoint.** Rejected: opaque to HTTP tooling, permissions and OpenAPI, and awkward to cache or rate-limit.
- **Fine-grained REST with the client orchestrating** (create customer, then sale, then payment). Rejected: a dropped connection would leave half a sale, which the confirmed workflow never allows.
- **Run the demo engine on the server against a loaded snapshot.** Rejected: loading and re-validating the whole dataset per request does not scale and gives no row-level concurrency control.

## Related

- ADR-0002, ADR-0005, ADR-0006, ADR-0007, ADR-0010
- Documents 07 (endpoint catalogue), 08 (transaction steps per command)
- Q-03 (exchange settlement), Q-24 (editing a purchase)
