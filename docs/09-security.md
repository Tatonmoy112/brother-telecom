# 09. Security

This document is the single home of the permission model, the visibility rules and the security controls of the production system. Other documents link here instead of restating them.

The demo has no security: accounts are picked from a list, every rule runs in the browser, and all data sits in `localStorage` where anyone can edit it. Its role behaviour is still the confirmed specification of *who may see and do what*. Production keeps that behaviour and enforces it on the server.

Related: [05-architecture.md](05-architecture.md), [06-database-design.md](06-database-design.md), [07-api-specification.md](07-api-specification.md), requirement groups `FR-AUTH` and `FR-AUD` in [03-srs.md](03-srs.md), category `NFR-SEC` in [04-nfr.md](04-nfr.md).

## 1. Security objectives

| # | Objective | Why it matters for this shop |
|---|---|---|
| SO-1 | Only named, active accounts can use the system | The demo lets anyone "continue as Owner" |
| SO-2 | Staff never receive cost, supplier, profit or other staff's sales | Contractual behaviour confirmed in the demo; hiding in the browser alone is not enough |
| SO-3 | Stock and money records cannot be altered outside the defined workflows | Every device and taka must reconcile |
| SO-4 | Every change is attributable to a person and a time, and the record of it cannot be erased | The demo's audit log has no time and is wiped by reset |
| SO-5 | A retried or replayed request never creates a second sale, purchase or refund | Shop internet is unreliable |
| SO-6 | Customer personal data is protected in transit, at rest and in backups | Names, mobiles and addresses of every buyer |
| SO-7 | The shop can recover from loss of the server or the database | See `NFR-AVL` and [11-deployment-operations.md](11-deployment-operations.md) |

## 2. Authentication

### 2.1 Accounts

- One account per person. No shared logins `[ASSUMED Q-16]`.
- Each account has a unique login name (case-insensitive), a display name, a role (`owner` or `staff`), an active flag and a set of permissions (section 3).
- There is no self-signup and no public registration page.
- **Owner-managed accounts:** only a user with `users.manage` creates accounts, deactivates them and resets passwords.
- **First Owner bootstrap:** the first Owner is created by a one-time command-line seed step during deployment (login name and a temporary password supplied through environment variables). The command refuses to run if any Owner already exists. The temporary password must be changed at first login.
- At least one active Owner must always exist. The server rejects any change that would deactivate or demote the last one (the demo enforces the same rule).

### 2.2 Passwords

| Rule | Value |
|---|---|
| Hash | argon2id (memory 19 MiB or more, 2 iterations, parallelism 1), per-password salt, stored in `users.password_hash` |
| Minimum length | 10 characters; no composition rules |
| Blocklist | Reject the login name, the shop name and a list of common passwords |
| Change | A user changes their own password by giving the current one |
| Reset | An Owner sets a temporary password for another user; the user must change it at next login (`must_change_password`). There is no email or SMS reset flow in v1 |
| After change or reset | All other sessions of that user are revoked |
| Storage and logs | Passwords and hashes never appear in logs, audit entries, API responses or error messages |

### 2.3 Sessions

Sessions are held on the server, not in a JWT, so deactivating a user or changing their permissions takes effect on their very next request (ADR on authentication).

| Property | Value |
|---|---|
| Token | 256 bits from a cryptographic random source, opaque |
| Server storage | `sessions` row holding `HMAC-SHA-256(pepper, token)`, where the pepper is the secret `SESSION_TOKEN_PEPPER` held only in the API's environment, `user_id`, `created_at`, `last_seen_at`, `expires_at`, IP and user agent. The raw token is never stored |
| Cookie | `__Host-bt_session`; `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, no `Domain`. The name and attributes are constants in code. They cannot be changed by configuration, so a deployment mistake cannot drop the `__Host-` protections |
| Pepper rotation | Replacing `SESSION_TOKEN_PEPPER` makes every stored session unreadable, which signs every user out. Done yearly, when a team member with access leaves, and after any suspected leak of the environment |
| Idle timeout | 12 hours without a request `[ASSUMED Q-16]` |
| Absolute lifetime | 7 days, then login is required again |
| Rotation | A new token is issued at login and after a password change |
| Logout | Deletes the session row and clears the cookie |
| Revocation | Deactivating a user, resetting their password or changing their role or permissions deletes all their sessions |
| Housekeeping | Expired rows are purged daily |

Each request loads the session, the user and the user's permissions from the database. Nothing about identity or permission is trusted from the browser.

### 2.4 Login protection

| Control | Value |
|---|---|
| Per-account lockout | 5 failed attempts within 15 minutes locks the account for 15 minutes. An Owner can unlock earlier |
| Per-address rate limit | 20 login attempts per 15 minutes per network address; further attempts get `429 RATE_LIMITED`. This is the only limit value; documents 03 and 04 refer to it |
| Response | The same `401 AUTH_INVALID` and message ("Login or password is incorrect.") for unknown user, wrong password, inactive account and locked account. There is no "account locked" response. Response time does not reveal which: a dummy hash is verified when there is nothing real to verify |
| Telling the user | A locked-out user learns of the lock from the Owner, who sees it under Settings → Users. This is deliberate: an "account locked" message would tell an attacker which login names exist |
| Audit | Every success, failure, lockout and logout is recorded (section 7) |

### 2.5 Login and session sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Web app (browser)
    participant P as Reverse proxy
    participant A as API (iam module)
    participant D as PostgreSQL

    U->>W: Enter login name and password
    W->>P: POST /api/v1/auth/login
    P->>A: Forward (TLS ends at proxy)
    A->>A: Check IP rate limit
    A->>D: Load user by login name
    A->>A: Check lockout, verify argon2id hash
    alt Credentials wrong, inactive or locked
        A->>D: Record failed attempt + audit entry
        A-->>W: 401 generic message
    else Credentials valid
        A->>D: Insert sessions row (token hash, expiry)
        A->>D: Audit entry "login"
        A-->>W: 200 + Set-Cookie __Host-bt_session
        W->>P: GET /api/v1/auth/me
        A->>D: Load session, user, permissions
        A-->>W: Name, role, permissions
        W->>U: Owner lands on Dashboard, staff on Inventory
    end

    Note over W,A: Every later request
    W->>P: Request with cookie
    P->>A: Forward
    A->>D: Look up session by token hash
    alt Missing, expired or user inactive
        A-->>W: 401, web app shows login
    else Valid
        A->>D: Update last_seen_at (at most once a minute)
        A->>A: Permission guard, then handler
        A-->>W: Response filtered for this user
    end
```

## 3. Authorization

### 3.1 Permission model

Permissions are a fixed list defined in code and stored per user in `user_permissions`. A role is a starting set, not a second mechanism.

| Permission | Allows |
|---|---|
| `sales.create` | Create a sale; create and edit customers; view inventory with the staff view; view own sales and invoices |
| `purchase.create` | Enter a purchase using existing suppliers and existing variants; view purchase history and the product catalog |
| `catalog.manage` | Create and edit brands, models and variants; create and edit suppliers, including inline during a purchase |
| `inventory.adjust` | Quarantine, release, write off, recover; stock verification; adjustment history; supplier returns |
| `sales.refund` | Customer return, exchange, sale cancellation; activate or deactivate a customer |
| `cost.view` | See acquisition cost, supplier, purchase link, internal notes, profit, stock value and the customer ledger and payments; see all sales, not only own; see every device status; export sales |
| `reports.view` | Dashboard and all reports with their exports |
| `settings.manage` | Business settings, invoice numbering, payment methods, inventory thresholds, audit history |
| `users.manage` | Create and edit users, reset passwords, unlock accounts |

Rules:

- **Owner implies every permission.** The check is "role is Owner, or the permission is present".
- **V1 staff** always have `sales.create` and may additionally have `purchase.create`. The v1 user form exposes exactly one switch, "Allow purchase entry", as the demo does.
- The other permissions exist so that a future "manager" account needs data, not code. V1 never grants them to staff, and the v1 API rejects any attempt to do so.
- Demo mapping: `"*"` → Owner; `"sales"` → `sales.create`; `"purchase"` → `purchase.create`. Everything the demo checks with `role === "Owner"` maps to one of the other seven.

### 3.2 Role × action matrix

Y = allowed, — = not allowed (the API answers 403; the web app hides the control). "Staff+P" is staff with `purchase.create`.

| Module | Action | Owner | Staff | Staff+P | Permission checked |
|---|---|---|---|---|---|
| Dashboard | View cards, chart, lists | Y | — | — | `reports.view` |
| Suppliers | List, profile, payment history, export | Y | — | — | `cost.view` |
| Suppliers | Create, edit, deactivate | Y | — | — | `catalog.manage` |
| Suppliers | Pick an existing active supplier in purchase entry (name, mobile, address only) | Y | — | Y | `purchase.create` |
| Products | View models, brands, variants | Y | — | Y | `purchase.create` or `catalog.manage` |
| Products | Create, edit, deactivate brand, model, variant | Y | — | — | `catalog.manage` |
| Products | See available stock value on a model | Y | — | — | `cost.view` |
| Inventory | Stock overview, All devices, device page, IMEI search | Y | Y | Y | `sales.create` |
| Inventory | Export device list | Y | Y (no supplier or cost columns) | Y (same) | `sales.create`; columns by `cost.view` |
| Inventory | Stock verification, adjustment history | Y | — | — | `inventory.adjust` |
| Inventory | Quarantine, release, write off, recover | Y | — | — | `inventory.adjust` |
| Inventory | Return device to supplier | Y | — | — | `inventory.adjust` |
| Purchases | History and detail | Y | — | Y (no per-device cost, no payments list) | `purchase.create`; fields by `cost.view` |
| Purchases | New purchase with existing supplier and variants | Y | — | Y | `purchase.create` |
| Purchases | New purchase creating supplier, brand, model or variant inline | Y | — | — | `catalog.manage` |
| Customers | List, overview, create, edit, export list | Y | Y | Y | `sales.create` |
| Customers | Change active status | Y | — | — | `sales.refund` |
| Customers | Sales tab | All sales | Own sales | Own sales | row rule 3.4 |
| Customers | Ledger and Payments tabs, net sales across all staff | Y | — | — | `cost.view` |
| Sales | New sale (any In Stock device) | Y | Y | Y | `sales.create` |
| Sales | History, detail, invoice, PDF, print | All | Own only | Own only | row rule 3.4 |
| Sales | Export sales list | Y | — | — | `cost.view` |
| Sales | Customer return, exchange, cancellation | Y | — | — | `sales.refund` |
| Reports | All six reports, print, Excel, CSV | Y | — | — | `reports.view` |
| Settings | Business, invoice and payments, inventory | Y | — | — | `settings.manage` |
| Settings | Users and permissions | Y | — | — | `users.manage` |
| Settings | Audit history and export | Y | — | — | `settings.manage` |
| Own account | Change own password, sign out, own tab preferences | Y | Y | Y | signed in |

The demo's "Reset workspace" and "Switch account" do not exist in production.

### 3.3 Field-level visibility matrix

Fields marked "hidden" are **absent from the API response**, not merely unrendered.

| Data | Owner (`cost.view`) | Staff | Staff+P |
|---|---|---|---|
| Device acquisition cost | Shown | Hidden | Hidden on device and inventory views (see note 1) |
| Device supplier, purchase link | Shown | Hidden | Hidden on device and inventory views |
| Device internal notes | Shown | Hidden | Hidden |
| Device target price | Shown | Shown `[ASSUMED Q-23]` | Shown |
| Device timeline events | All | Events without supplier or purchase references | Same as staff |
| Device linked sales | All, with gross profit | Own sales only, no profit | Same as staff |
| Device statuses In Stock, Sold, Quarantined | Shown | Shown | Shown |
| Device statuses Returned to Supplier, Written Off | Shown | Not offered as a filter, never listed; direct lookup returns "not found" (see note 2) | Same as staff |
| Inventory stock value, supplier breakdown, supplier filter | Shown | Hidden | Hidden |
| Purchase totals, bill number, supplier name | Shown | No access | Shown |
| Purchase per-device cost, associated payments | Shown | No access | Hidden |
| Sale line cost snapshot, adjusted gross profit | Shown | Hidden | Hidden |
| Sale refunds and return records on own sales | Shown | Shown (amount and date) | Same |
| Other staff's sales | Shown | Hidden | Hidden |
| Customer name, mobile, address, email, notes | Shown | Shown, all customers `[ASSUMED Q-23]` | Shown |
| Customer ledger, payments, net sales across all staff | Shown | Hidden | Hidden |
| Payment account numbers | Full on internal screens | Masked (last 4) | Masked |
| Reports, dashboard figures | Shown | No access | No access |
| Exports | All | Inventory (reduced columns), customer list | Same plus purchases (no cost) |
| Audit history | Shown | No access | No access |
| Users, permissions, settings | Shown | No access (business name, enabled payment methods and attribute lists are readable because forms need them) | Same |

Notes:

1. **Purchase-entry exception (BR-AUTH-04).** Staff with `purchase.create` choose a supplier from a lookup that returns the name, mobile and address of active suppliers, type the purchase rates themselves and see purchase totals. So they know who supplies the shop and what the phones on *their* purchases cost. This is inherent in letting someone enter purchases, it is in the confirmed demo, and the Owner accepts it for each person by ticking "Allow purchase entry". What stays hidden from them: the supplier directory and profiles, cost on inventory and device views, device-level cost on purchases entered by others, payments, stock value and profit.
2. The demo only removes these two statuses from the staff filter list; a staff user can still open such a device through the IMEI search. Production closes that gap.

### 3.4 Row-level rule

- A user without `cost.view` sees only sales where `sales.sold_by` is their own user ID. This applies to the sales list, sale detail, invoice, invoice PDF data, a customer's Sales tab and a device's linked sales.
- Requesting another person's sale returns **404**, not 403, so invoice numbers cannot be probed.
- Customers and In Stock devices are visible to all signed-in users.

### 3.5 Server enforcement

The browser is treated as untrusted. Hiding a menu item is a convenience; the three layers below are the control.

| Layer | What it does | Where |
|---|---|---|
| 1. Session guard | Global. Rejects any request without a valid session (401). Only login and the health check are exempt | `iam` module |
| 2. Permission guard | Every controller method declares the permission it needs with a decorator. A method with no declaration is denied by default and fails a start-up check | `iam` module, all controllers |
| 3. Query scoping | Repositories take the current user as a required argument and add `sold_by = :me` and status restrictions in SQL. There is no "fetch then filter" | `sales`, `inventory`, `parties` |
| 4. Response shaping | Each resource has separate response DTOs (for example `DeviceOwnerView`, `DeviceStaffView`). The handler selects the DTO from the user's permissions; restricted columns are not selected from the database at all | all modules, schemas in `packages/contracts` |
| 5. Command checks | Service methods re-check conditional rules that a route guard cannot express: inline creation needs `catalog.manage`; changing customer status needs `sales.refund`; backdating needs Owner | `purchasing`, `parties`, `sales`, `inventory` |
| 6. Exports | CSV and Excel are generated on the server through the same scoped queries and DTOs, so an export can never contain more than the screen | `reporting` |

Consequences for the web app: it receives the user's permissions from `GET /api/v1/auth/me` and uses them only to decide what to render. Removing a check in the browser reveals an empty control, never data.

## 4. Transport and deployment boundary

- The web app and the API are served from **one origin**. The reverse proxy routes `/api/*` to the API and everything else to the web app. There is no CORS configuration because no cross-origin access is permitted.
- HTTPS only. HTTP redirects to HTTPS. TLS 1.2 or later with an automatically renewed certificate. HSTS enabled.
- The API container and PostgreSQL are not reachable from the internet; only the proxy is.
- **CSRF:** the session cookie is `SameSite=Lax`, and every non-GET request must carry an `Origin` header equal to the site origin, otherwise 403. GET requests never change state. JSON is the only accepted request content type on the API (plus multipart on the upload endpoint).
- **Headers** set by the proxy or the app:

| Header | Value |
|---|---|
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'nonce-…'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `same-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |
| `Cache-Control` on `/api/*` | `no-store` |

  Fonts are self-hosted as in the demo. Product images and the logo are served from the same origin through the `files` module, so `img-src` needs no external host.

### Trust boundaries

```mermaid
flowchart LR
    subgraph Untrusted["Untrusted: shop devices and internet"]
        B["Browser<br/>Next.js web app"]
        X["Anyone on the internet"]
    end
    subgraph Edge["Boundary 1: TLS, rate limit, headers"]
        P["Reverse proxy"]
    end
    subgraph Private["Private network"]
        W["Web container<br/>serves pages, holds no data"]
        A["API container<br/>session guard, permission guard,<br/>query scoping, DTO filtering"]
        subgraph Data["Boundary 2: data"]
            D[("PostgreSQL<br/>app role: no UPDATE or DELETE on audit_log")]
            S[("Object storage<br/>logo, product images")]
        end
    end
    subgraph Offsite["Boundary 3: separate account"]
        K[("Encrypted backups")]
    end
    X -.->|blocked or rate limited| P
    B -->|HTTPS, session cookie| P
    P -->|pages| W
    P -->|"/api"| A
    A -->|"SQL, least-privilege role"| D
    A -->|signed requests| S
    D -->|nightly dump + PITR| K
```

## 5. Input validation and output encoding

| Area | Control |
|---|---|
| Request validation | Every body, query and path parameter is parsed by a Zod schema from `packages/contracts` at the controller boundary. Unknown fields are rejected. The same schemas drive the web forms |
| Business validation | Mobile number format, IMEI Luhn check, money as non-negative safe integers in poisha, date not in the future: all re-validated on the server by `packages/domain`, whatever the browser did |
| SQL | Parameterised queries only, through Drizzle. No string-built SQL. Sort and filter columns come from allow-lists |
| HTML | React escapes output. `dangerouslySetInnerHTML` is not used. Warranty and terms text are plain text |
| CSV and Excel | Cells beginning with `=`, `+`, `-` or `@` are prefixed with `'`, and quotes are doubled, as the demo's `src/lib/export.ts` does. Production also covers a leading tab or carriage return. Applied on the server |
| PDF | The invoice PDF is drawn from the invoice JSON as text, never from HTML |
| File uploads | Logo and product images only. PNG, JPEG or WebP, 2 MB maximum. Type is detected from content, not the file name. Every image is decoded and re-encoded on the server (strips metadata and embedded payloads), stored under a content-hash name, and served with a fixed content type and `nosniff`. SVG is not accepted. Upload requires `settings.manage` (logo) or `catalog.manage` (product image) |
| Product image URL | The demo's free-text image URL is replaced by upload, which removes third-party image requests |
| Size limits | 256 KB JSON body, 2 MB upload, a maximum of 200 lines per purchase and 50 lines per sale |
| Errors | Problem responses carry a stable code and a user-facing message. Stack traces, SQL and internal IDs of other users' records are never returned |

## 6. Idempotency and replay

- Every state-changing POST requires an `Idempotency-Key` header: a UUID the web app generates when the form (or the invoice preview) opens.
- The key is stored in `idempotency_keys`, scoped to the user and the route, **in the same database transaction** as the change, together with a hash of the request body and the response.
- Same key and same body: the stored response is returned and nothing is written. Same key with a different body: 422. A key belonging to another user is treated as unknown.
- Keys are kept 30 days.
- Edits to master data (customer, supplier, catalog, settings, user) require `If-Match` with the record's `version`; a stale version returns 412 (`STALE_VERSION`). This replaces the demo's whole-workspace snapshot check.
- Double sale of a device is prevented in the database (row lock plus unique constraints, see [06-database-design.md](06-database-design.md)), not by idempotency alone.
- A captured session cookie cannot be replayed after logout, timeout or deactivation because the session row is gone.

## 7. Audit policy

`audit_log` is written in the same transaction as the change it describes. If the audit row cannot be written, the change is rolled back.

| Event group | Events | Before / after stored |
|---|---|---|
| Authentication | Login success, login failure (login name as typed, IP), lockout, unlock, logout, session expiry by revocation | No |
| Accounts | User created, edited, deactivated, role or permission changed, password changed, password reset | Yes, never including the password or hash |
| Master data | Customer, supplier, brand, model, variant created or edited | Yes |
| Settings | Any settings change, invoice prefix or next number change, payment method toggle, logo change | Yes |
| Transactions | Purchase, sale, customer return, exchange link, cancellation, supplier return, stock adjustment | After only (documents are immutable), with the reason where the workflow requires one |
| Exports | Each CSV, Excel or report export: which one, filters, row count | No |
| Access refusals | 403 responses on mutation endpoints | No |

Each entry records: timestamp (UTC, displayed in Asia/Dhaka), actor, action, entity type and ID, human reference (for example the invoice number), reason, before and after JSON, request ID and IP address.

Immutability:

- The application's database role has `INSERT` and `SELECT` on `audit_log` and nothing else. A trigger rejects `UPDATE`, `DELETE` and `TRUNCATE`.
- There is no API to edit or delete audit entries and no "Reset workspace" in production. Test and staging data resets run through a separate tool that cannot connect to production.
- Audit entries are retained for the life of the system and are included in backups.
- Only `settings.manage` can read and export the audit history.

## 8. Personal data and data protection

| Data | Where | Protection |
|---|---|---|
| Customer name, mobile, address, email, notes | `customers`, snapshot on `sales` | Access only when signed in; TLS in transit; encrypted disk and encrypted backups |
| Supplier name, contact person, mobile, address | `suppliers`, snapshot on `purchases` | `cost.view`, or name, mobile and address only for `purchase.create` |
| Bank account or wallet numbers on payments | `payments.details` | Optional `[ASSUMED Q-07]`. On invoices, PDFs and staff views only the last 4 digits are shown and holder name and branch are omitted, as the demo's `paymentDescription(…, masked)` does. Full value only with `cost.view` |
| User login names, password hashes, session metadata | `users`, `sessions` | Hashes never leave the database |
| IP addresses | `sessions`, `audit_log` | `settings.manage` only |

Rules:

- **Minimisation:** only the fields in the confirmed forms are collected. No national ID, date of birth or card numbers. The system never stores card data or wallet PINs and never talks to a payment provider.
- **Retention:** financial documents and their customer snapshots are kept permanently, because invoices must stay reprintable. Customers are deactivated, never deleted.
- **Redaction on request `[ASSUMED Q-26]`:** the Owner can redact a customer (SRS FR-CUS-005 to 007). What it does and does not do must be stated honestly to the client and to the person asking:

  | Place | After redaction |
  |---|---|
  | Customer record | Address, email and notes cleared; name and mobile kept; record inactive and unusable for sales |
  | Issued invoices | Unchanged. The name, mobile, address and email printed on each invoice stay, because an invoice is a financial record that must remain reprintable |
  | Audit history | Earlier entries that show the old values stay; audit cannot be edited. The redaction entry itself holds no personal values |
  | CSV and Excel files exported earlier | Outside the system; the shop must delete its own copies |
  | Backups | Still contain the data until they age out (30 days `[ASSUMED Q-20]`). A restore after a redaction must repeat the redaction; the runbook in document 11 says so |

  The system therefore does not claim to erase a person's data. If the client needs true erasure, invoice retention and the audit design have to change, which is a client decision.
- **Logs:** application logs record IDs and codes, not names, mobiles, addresses or request bodies.
- **Backups:** encrypted at rest, stored in a separate account from the server, access limited to the operator. Restores to non-production environments must mask customer mobiles and addresses.
- **Staff devices:** `/api` responses are `no-store`, so the browser cache holds no business data. The web app keeps no business data in `localStorage`; only per-user tab preferences.

## 9. Secrets management

- Secrets: database URL, object-storage keys, backup encryption key, bootstrap Owner password. The session mechanism needs no signing secret because tokens are random and looked up.
- Supplied as environment variables from the host's secret store or an untracked, permission-restricted env file. Never committed; `.env*` stays gitignored and a secret scanner runs in CI.
- Separate credentials per environment. The application database role cannot create or drop tables; migrations run under a separate role during release.
- Rotation: database and storage credentials at least yearly and immediately when anyone with access leaves. The bootstrap password is single-use.
- Secrets are never logged and never sent to the browser. Nothing secret is placed in a `NEXT_PUBLIC_` variable.

## 10. Dependency and supply-chain hygiene

- Lockfile committed; CI installs with a frozen lockfile.
- `pnpm audit` and an automated dependency-update tool run in CI. High and critical findings in runtime dependencies block release.
- New runtime dependencies need a review note in the pull request. The demo's unused packages (`clsx`, `tailwind-merge`) are not carried over.
- Container images use pinned, minimal base images, run as a non-root user and are rebuilt at least monthly for base-image patches.
- GitHub Actions are pinned by commit hash. The deploy credential is scoped to deployment only.
- The main branch is protected: pull request, passing checks and one review before merge.

## 11. Threat model

STRIDE categories: **S**poofing, **T**ampering, **R**epudiation, **I**nformation disclosure, **D**enial of service, **E**levation of privilege.

| # | Type | Threat | Asset | Mitigation | Verified by |
|---|---|---|---|---|---|
| T-01 | S | Password guessing or reuse of leaked passwords | Accounts | argon2id, lockout, IP rate limit, generic error, password blocklist | Integration tests for lockout and limits |
| T-02 | S | Stolen session cookie | Session | `HttpOnly`, `Secure`, `__Host-` prefix, idle and absolute timeouts, revocation on password change, CSP against script injection | E2E cookie-flag check; revocation test |
| T-03 | S | Former staff member keeps using the system | Accounts | Deactivation deletes sessions and blocks login at once | Integration test: deactivate, then next request is 401 |
| T-04 | T | Editing prices, costs or stock from browser tools (trivial in the demo) | Stock and money records | All rules on the server; client sends intent only; totals recomputed server-side; documents immutable | API tests posting tampered totals |
| T-05 | T | Cross-site request forgery | Any mutation | `SameSite=Lax`, Origin check, JSON-only, no state change on GET | Integration test with a foreign Origin |
| T-06 | T | SQL injection through search, sort or filters | Database | Parameterised queries, allow-listed sort columns, Zod validation | Fuzzed search inputs in API tests |
| T-07 | T | Same phone sold twice by two tills | Stock integrity | Row lock, unique IMEI table, partial unique index on open sale lines | Concurrency test: N parallel confirms, one success |
| T-08 | T | Duplicate sale or refund from a retry or double click | Money records | Idempotency keys in the same transaction | Replay test |
| T-09 | R | A user denies making a sale, refund or write-off | Accountability | Named accounts, append-only audit with actor, time, IP and reason | Audit assertions in every command test; trigger test for UPDATE and DELETE |
| T-10 | R | Owner or developer erases history | Audit trail | No reset, no delete API, database role cannot modify `audit_log`, off-site backups | Role-privilege test in CI |
| T-11 | I | Staff read cost, supplier or profit from API responses | Commercial data | Separate DTOs, columns not selected, permission guard | Contract tests asserting restricted keys are absent for a staff session, for every endpoint |
| T-12 | I | Staff open another seller's invoice by guessing its number | Sales data | Query scoping, 404 on foreign records | API test per sale endpoint |
| T-13 | I | Staff reach Owner-only screens by typing the URL | All Owner data | Server guards; the page shell alone holds no data | E2E: staff session against every Owner route and endpoint |
| T-14 | I | Customer data leaks through exports or shared files | Customer PII | Exports generated server-side with the same scoping, export events audited, sales export limited to `cost.view` | Export tests per role |
| T-15 | I | Malicious spreadsheet formula in a customer or supplier name | Whoever opens the export | Formula-prefix escaping on every text cell | Unit test ported from the demo export |
| T-16 | I | Backup or database copy stolen | All data | Encrypted backups in a separate account, restricted access, masked restores outside production | Restore drill checklist |
| T-17 | I | Stored script injection through names, notes or terms text | Other users' sessions | React escaping, CSP, plain-text rendering, PDF drawn as text | E2E with script payloads in every text field |
| T-18 | I | Malicious file uploaded as logo or product image | Server and viewers | Content sniffing, re-encoding, no SVG, size limit, fixed content type | Upload tests with polyglot and oversized files |
| T-19 | D | Request flooding or very large payloads | Availability | Proxy rate limits, body size limits, pagination caps, export row caps | Load test in `NFR-PERF` verification |
| T-20 | D | Account lockout abused to block the Owner | Owner access | Lockout is time-limited; IP rate limit triggers first; bootstrap command can reset an Owner from the server | Runbook step |
| T-21 | E | Staff call an Owner-only endpoint directly | Every restricted action | Deny-by-default permission guard, start-up check for undeclared routes | Generated test: every route × staff session expects 403 unless listed |
| T-22 | E | Staff grant themselves permissions or create an Owner | Accounts | `users.manage` required; v1 rejects granting staff anything beyond `purchase.create`; last-Owner rule | API tests |
| T-23 | E | Staff with purchase entry create fake suppliers or products | Catalog and supplier records | Inline creation needs `catalog.manage` | Ported demo test for inline creation by staff |
| T-24 | E | Compromised dependency or CI action | Server | Lockfile, audit, pinned actions, scoped deploy credential, non-root containers | CI configuration review |

## 12. Security test checklist

Run before first release and at every release that touches `iam`, guards or DTOs. Results are recorded with the release.

Authentication and sessions
- [ ] Login with wrong password, unknown user, inactive user and locked user returns the same message.
- [ ] Fifth failure locks the account; it unlocks after 15 minutes and by Owner action.
- [ ] Cookie has `HttpOnly`, `Secure`, `SameSite=Lax`, `__Host-` prefix and no `Domain`.
- [ ] Session expires after 12 idle hours and after 7 days.
- [ ] Deactivation, password reset and permission change end existing sessions immediately.
- [ ] Bootstrap command refuses to run when an Owner exists.
- [ ] The last active Owner cannot be deactivated or demoted.

Authorization
- [ ] Every route called with no session returns 401.
- [ ] Every route called with a staff session returns 403 unless the matrix in 3.2 allows it (generated from route metadata).
- [ ] Staff responses for device, inventory list, sale, purchase and customer contain none of: cost, supplier, purchase reference, internal notes, profit, ledger.
- [ ] Staff cannot fetch another user's sale, invoice or invoice PDF data (404).
- [ ] Staff cannot fetch a device in Returned to Supplier or Written Off status.
- [ ] Staff+P cannot create a supplier, brand, model or variant inline in a purchase.
- [ ] Staff cannot change a customer's active status.
- [ ] Staff exports contain only the columns in 3.3.

Integrity
- [ ] Tampered totals, prices below 1 poisha, a discount equal to or above the subtotal, future dates and invalid IMEIs are rejected by the API.
- [ ] Parallel sale of one device: exactly one succeeds.
- [ ] Replayed `Idempotency-Key`: one record, identical response; different body: 422.
- [ ] Stale `If-Match` on master data: 412.

Web
- [ ] Mutation with a foreign or missing `Origin` returns 403.
- [ ] All headers in section 4 are present; CSP reports no violations on every screen.
- [ ] Script payloads in every free-text field render as text on screens, invoices and PDFs.
- [ ] Formula payloads are neutralised in every CSV and Excel export.
- [ ] Oversized, mistyped and SVG uploads are rejected; accepted images are re-encoded.

Audit and data
- [ ] Every command writes an audit entry with actor, time and (where required) reason, in the same transaction.
- [ ] `UPDATE`, `DELETE` and `TRUNCATE` on `audit_log` fail for the application role.
- [ ] Logs contain no passwords, tokens, mobiles or addresses.
- [ ] A backup restores successfully and is unreadable without the key.
- [ ] No secrets in the repository (scanner clean) and none in browser bundles.
