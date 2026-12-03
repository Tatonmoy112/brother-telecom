# ADR-0002: NestJS module boundaries

**Status:** Accepted (2026-11-29)

## Context

The demo has no modules. One function, `transact()` in `src/domain/engine.ts`, holds every rule and mutates one state object, so a sale freely edits devices, payments, settings (the invoice sequence) and the audit list. That is fine in a prototype but gives production no place to enforce ownership of data, and it makes the deferred features (credit, collections, supplier dues) hard to add without touching everything.

The fixed decision is a modular monolith: one deployable API, with boundaries enforced in code.

## Decision

**Business modules**

| Module | Owns (tables) | Covers |
|---|---|---|
| `iam` | `users`, `user_permissions`, `sessions` | Login, sessions, users, permissions (FR-AUTH) |
| `settings` | `business_settings`, `attribute_values` | Business details, invoice text, thresholds (FR-SET) |
| `catalog` | `brands`, `models`, `variants` | Product catalog (FR-CAT) |
| `parties` | `suppliers`, `customers` | Contacts (FR-SUP, FR-CUS) |
| `inventory` | `devices`, `device_imeis`, `device_events`, `stock_adjustments`, `stock_verifications`, `stock_verification_scans` | Device state, adjustments, verification (FR-INV) |
| `purchasing` | `purchases`, `purchase_lines`, `supplier_returns` | Purchase entry, supplier returns (FR-PUR) |
| `sales` | `sales`, `sale_lines`, `customer_returns`, `sale_cancellations` | Checkout, invoice, returns, exchange, cancellation (FR-SAL, FR-RET) |
| `payments` | `payments`, `payment_allocations` | Recording and allocating money movements (FR-PAY) |
| `reporting` | views only | Dashboard and reports, read-only (FR-RPT, FR-DSH) |
| `audit` | `audit_log` | Audit history (FR-AUD) |
| `files` | `files` | Logo and product images |

**Infrastructure modules:** `db` (connection, transaction runner), `idempotency` (`idempotency_keys`), `numbering` (`document_counters`), `clock` (current time and business date in Asia/Dhaka).

**Dependency rules**

1. `sales` and `purchasing` may depend on `inventory`, `payments`, `parties`, `catalog`, `settings`, `numbering`, `audit` and `files`. Nothing depends on `sales` or `purchasing`.
2. `inventory` may depend on `catalog`, `parties`, `numbering` and `audit`. It does not know about sales or purchases; it exposes operations such as "lock devices", "change status", "append event".
3. `payments` depends only on `parties`, `settings`, `numbering` and `audit`. It has no write endpoint in v1; `sales` and `purchasing` call its `record()` and `allocate()` services.
4. `reporting` reads tables and views directly through `db`. It never calls another module's services and never writes.
5. Every module may depend on the infrastructure modules and on `iam` guards.
6. A module writes only the tables it owns. Another module's data is changed only through that module's exported service, inside the caller's transaction (ADR-0003).
7. No circular imports. A dependency-graph check runs in CI.
8. `settings` may depend on `catalog`, for one read: `GET /lookups` gives each form's suggestion lists as the settings lists followed by the values in use on active variants (FR-CAT-007), and asks `catalog` for those through its service. Added on 2026-12-03 by the project owner's decision, in place of a second route that the web app would have had to join. `catalog` depends only on `files`, so no cycle arises, and `catalog` still may not depend on `settings`.

## Consequences

**Good**
- The device state machine lives in one place (`inventory`), so a sale, a return and an adjustment cannot apply different transition rules.
- Deferred features slot in: customer collections and supplier payments become endpoints on `payments` with no change to `sales` or `purchasing`.
- `reporting` can be tuned or moved to a read replica later without touching write paths.

**Bad**
- A confirm-sale call crosses five modules. The sequence must be documented (08) and the lock order fixed (ADR-0005, ADR-0006).
- `reporting` reading tables directly couples it to the schema; a column rename has to update its views. Accepted, because routing reports through services would be slow and verbose.
- Rule 6 needs discipline: the ORM does not stop a module from importing another module's table object. The CI boundary check covers it.

## Alternatives considered

- **One module per screen** (dashboard, suppliers, products, …). Rejected: screens overlap in data, and purchases would have ended up inside inventory because of where the menu puts them.
- **Layered only** (controllers, services, repositories, no domain modules). Rejected: reproduces the demo's "everything touches everything" shape.
- **Microservices.** Rejected: one shop, one team, and every key workflow needs one atomic transaction across devices, sales and payments.
- **Events between modules** (sale emits "DeviceSold"). Rejected for v1: the workflows must be atomic, and synchronous calls in one transaction are simpler to reason about and test.

## Related

- ADR-0001, ADR-0003, ADR-0009, ADR-0012
- Documents 05 (module map), 08 (per-module design)
