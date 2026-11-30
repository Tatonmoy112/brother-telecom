# ADR-0011: Authentication and authorization

**Status:** Accepted (2026-11-29)

## Context

The demo has no authentication. The login screen lists active users and the visitor clicks "Continue as …" (`src/components/shell.tsx`); the chosen user ID is stored in `localStorage`. Authorization exists only in the browser:

- `transact()` checks a permission per command: `sale`, `saleEntry` and `customer` need `sales`; `purchase` and `purchaseEntry` need `purchase`; everything else needs the Owner role (`src/domain/engine.ts`).
- Staff see only their own sales (`permittedSale()`).
- Screens hide cost, supplier, profit, stock value and internal notes from staff, and omit them from the inventory CSV.

Hiding cost, supplier and profit from staff is a confirmed business requirement, so it must hold even against someone calling the API directly. The demo's README states plainly that none of this is enforced.

## Decision

**Authentication**

- Username and password. Accounts are created and reset by a user with `users.manage`; there is no self-signup and no email recovery in v1.
- Passwords are hashed with **argon2id** (per-password salt, parameters set in configuration). Minimum length 10; checked against a list of common passwords.
- Login is rate-limited per account and per IP. *(The temporary lockout originally stated here is withdrawn; see the amendment below and ADR-0019.)* Failures and successes are recorded.
- **Server-side sessions.** On login the API creates a `sessions` row and returns an opaque random token in a cookie that is `HttpOnly`, `Secure`, `SameSite=Strict` (originally `Lax`). Only a hash of the token is stored.
- Sessions expire by role: see the amendment below. *(Originally 12 hours idle and 7 days absolute for everyone.)*
- Deactivating a user, changing a password or changing permissions deletes that user's sessions, so the change takes effect on the next request.
- Web and API are served from one origin (the reverse proxy routes `/api`), so there is no CORS. Mutating requests are also checked for a matching `Origin` header as CSRF defence.

**Authorization**

- Roles: `owner` and `staff`. Permissions are a code enum stored per user in `user_permissions`:

  `sales.create`, `purchase.create`, `catalog.manage`, `inventory.adjust`, `sales.refund`, `cost.view`, `reports.view`, `settings.manage`, `users.manage`

- The Owner role implies every permission. In v1 a staff user has `sales.create` and optionally `purchase.create`, matching the demo's `sales` and `purchase`. The other permissions exist so the Owner can delegate later without a code change; v1 screens do not offer them for staff.
- Customer create and edit is allowed with `sales.create`, as in the demo; only the Owner changes a customer's active flag.
- Every endpoint declares its required permission with a guard; an endpoint without a declaration fails a start-up check.
- **Field-level filtering.** Response DTOs for devices, purchases, sales and reports have cost, supplier, profit, stock value and internal-note fields that are removed unless the caller has `cost.view`. Filtering happens in the API's serialisation layer, never in the browser.
- **Row scoping.** Without `cost.view` (the single definition is in document 09), sale queries are restricted to `sold_by = current user` at the query layer.
- At least one active Owner must always exist (service invariant, as in the demo).

## Consequences

**Good**
- Access removal is immediate, which matters when a staff member leaves.
- Tokens are unreadable by scripts in the page and useless if the database leaks, because only hashes are stored.
- Staff cannot obtain cost or profit by inspecting network traffic.
- New delegations (for example a manager who may refund) are a data change.

**Bad**
- Every request does one session lookup. Negligible at this scale; no cache needed.
- No self-service password recovery: a locked-out Owner needs an operator procedure (09, 11).
- Field filtering has to be maintained for every new DTO; a test per endpoint asserts staff responses contain no restricted keys.
- Same-origin deployment is assumed; a separate API domain would require revisiting cookies and CSRF.

## Alternatives considered

- **JWT access and refresh tokens.** Rejected: cannot be revoked instantly without a server-side list, which removes their advantage; there is only one first-party client.
- **Third-party identity provider (Auth0, Clerk, Keycloak).** Rejected: cost and an external dependency for at most ten accounts.
- **Role checks only (owner or staff).** Rejected: the demo already has a per-user optional permission, and delegation needs are likely.
- **bcrypt.** Acceptable, but argon2id is the current recommendation.
- **PIN login on a shared till.** Not requested.

## Related

- ADR-0007, ADR-0010, ADR-0013
- Documents 07 (permission per endpoint), 09 (visibility matrix, threat model)
- FR-AUTH requirements; NFR-SEC category; Q-02, Q-16, Q-23

## Amendment, 2026-11-30: superseded details

Superseded by ADR-0019 and document 09 as of the security review:

- Account lockout is replaced by throttling.
- Session lifetime is by role (Owner 30 minutes idle and 12 hours; staff 2 hours idle and 7 days) and is a constant in code, not configuration. The cookie is `SameSite=Strict`.
- Owners use a second factor and step-up.
- Row scoping: users without `cost.view` see only their own sales **and their own purchases**.
- A short list of actions is checked by role and cannot be delegated (document 09 §3.1). Everything else is checked by permission.
- argon2id parameters are constants in code.
