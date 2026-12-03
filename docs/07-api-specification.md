# 07. API specification

This document is the single home of the HTTP interface between the web application and the API. The machine-readable contract is [api/openapi.yaml](api/openapi.yaml); request and response types are implemented once as Zod schemas in `packages/contracts` and the OpenAPI file is generated from them during the build. If this document and the generated file disagree, the schemas win and this document is corrected.

There is one source at a time, and CI enforces it. **Until milestone M0** no schemas exist, so the source is the endpoint table in §2: `pnpm docs:openapi` generates the file from it and CI fails if the committed file differs. **From M0** the source is `packages/contracts`: the same command generates the file from the schemas, the same CI check applies, and the table in §2 is checked against the generated file instead of feeding it.

Requirements come from [03-srs.md](03-srs.md); permissions from [09-security.md](09-security.md); tables from [06-database-design.md](06-database-design.md).

## 1. Conventions

| Topic | Rule |
|---|---|
| Base path | `/api/v1` on the same origin as the web application |
| Format | JSON, UTF-8. Property names in `camelCase` |
| Authentication | Session cookie set by `POST /auth/login`. No tokens in JavaScript |
| Origin check | Every non-GET request, including sign-in, must carry an `Origin` header equal to the application's origin |
| Download check | Exports, files and invoice data must carry `Sec-Fetch-Site: same-origin`, so a link on another site cannot trigger a download |
| Step-up | Endpoints marked ⚿ need the password to have been re-entered in the last 10 minutes (`POST /auth/step-up`); otherwise `403 STEP_UP_REQUIRED`. The client then asks for the password and repeats the request with the same idempotency key. **User management is stricter:** API-AUTH-06 to 09 and 17 carry the acting user's `currentPassword` in the body of every request and do not use the 10-minute window; a missing or wrong one answers `422` on `currentPassword`, and the fifth wrong one ends the session |
| IDs | UUID strings. Display codes (`invoiceNo`, `purchaseNo`, `code`) are separate fields |
| Money | Integer poisha in fields ending `Minor`, e.g. `totalMinor: 11000000` for ৳110,000.00 |
| Dates | Business dates as `YYYY-MM-DD`. Timestamps as ISO 8601 UTC |
| Enumerations | Lower snake case, e.g. `in_stock`, `returned_to_supplier`, `partially_returned` |
| Request ID | Every response carries `X-Request-Id`, errors and unknown addresses included. The API keeps the ID the reverse proxy sends when it is 8 to 64 letters, digits or hyphens, and otherwise creates one; the same ID is in the error body, the log line and the audit entry |
| Body size | A JSON body may be at most 1 MB; a larger one is answered `413 PAYLOAD_TOO_LARGE`. Uploads and imports have their own limits |

### 1.1 Lists

Query parameters: `page` (1 to 1,000), `pageSize` (default 25, maximum 100), `sort` (field, prefix `-` for descending), `q` (search text, at most 100 characters) and the filters listed per endpoint.

Each endpoint has one list of allowed `sort` and filter keys **per permission view**. A key that only a wider view has is answered with the same `422` as a key that does not exist. `summary` is computed from the caller's view.

```json
{
  "items": [],
  "page": 1,
  "pageSize": 25,
  "total": 132,
  "summary": {}
}
```

`summary` carries list-level figures such as totals for the current filter. Totals always cover every matching row, not only the page.

### 1.2 Idempotency

The endpoints marked ✔ in §2 require the header `Idempotency-Key: <uuid>`: every command that creates or changes business records. The `POST` endpoints without the mark are sign-in steps, previews, approvals and uploads, which either change nothing or are harmless to repeat. The web application creates the key when a form or dialog opens and reuses it for retries.

```mermaid
sequenceDiagram
    participant W as Web
    participant A as API
    participant D as Database
    W->>A: POST /sales (Idempotency-Key: K)
    A->>D: BEGIN, reserve K, business writes, store response on K, COMMIT
    A--xW: response lost (network)
    W->>A: POST /sales (Idempotency-Key: K) retry
    A->>D: find K
    A-->>W: same 201 response as the first time
```

| Case | Result |
|---|---|
| Key not seen before | Request is processed |
| Same key, same body | The stored response is returned; nothing new is created |
| Same key, different body | `422 IDEMPOTENCY_CONFLICT` |
| Key missing | `400 IDEMPOTENCY_KEY_REQUIRED` |
| Same key sent twice at the same moment | One command runs. The other waits for it and returns the same response. The wait is a database lock wait and ends after 5 seconds (document 06 §7.1): a duplicate of a command that takes longer, such as a large import, is answered `409 BUSY`, and sent again once the first has finished it receives the stored response. At most 3 requests of one user wait on one key; a further one is answered `429 RATE_LIMITED` |
| Same key value used by another user | Treated as a different key; keys belong to the user who sent them |

Only successful outcomes are stored. A request that failed validation can be corrected and sent again with the same key. "The same body" means the same content: the order of a JSON object's properties and of the query parameters does not matter, the order of a list does. A request for another record's address under a used key is a different request (`IDEMPOTENCY_CONFLICT`).

### 1.3 Editing master data

`GET` of a single master record returns `ETag: "<version>"` and a `version` field. `PATCH` requires `If-Match: "<version>"`. If the record has changed, the API answers `412 STALE_VERSION`.

`PATCH` bodies contain only the fields to change.

### 1.4 Errors

Errors use `application/problem+json`:

```json
{
  "type": "https://brother-telecom/errors/DEVICE_NOT_AVAILABLE",
  "title": "This device is no longer in stock.",
  "status": 409,
  "code": "DEVICE_NOT_AVAILABLE",
  "requestId": "01JE…",
  "errors": [
    { "path": "lines[1].deviceId", "code": "DEVICE_NOT_AVAILABLE", "message": "This device is no longer in stock." }
  ]
}
```

`code` values and messages are listed in SRS §15. `errors` is present when the problem can be tied to fields; `path` uses the request body's property names so the form can show the message beside the field.

| Status | Meaning |
|---|---|
| 400 | Malformed request: a body that is not readable JSON is `BAD_REQUEST` |
| 401 | Not signed in or session expired. The web app asks for sign-in over the current screen, keeps what was typed, and repeats a save with the same idempotency key (FR-AUTH-026) |
| 403 | Signed in but not allowed; or step-up, a second factor or a same-origin header is required |
| 404 | Not found, or not visible to this user. An address or method the API does not have is answered the same way, in the same format |
| 409 | Conflicts with current data (duplicate, wrong status) |
| 412 | Stale version on `PATCH` |
| 422 | Fails a business rule or validation |
| 429 | Rate limited |

### 1.5 Field visibility

Responses contain only the fields the caller is permitted to see. Fields marked ◆ below are returned only with `cost.view`. They are omitted, not nulled.

### 1.6 Limits

Request body 256 KB. A money field holds at most 1,000,000,000 poisha (৳1 crore). A purchase has at most 200 lines; a sale at most 50. Image upload 2 MB. Import file 5 MB and 5,000 data rows. A stock count holds at most 20,000 scanned IMEIs. A variant-wide price change covers at most 2,000 phones. An export has at most 100,000 rows; a larger one is refused (`EXPORT_TOO_LARGE`), never cut short.

## 2. Endpoint catalogue

"Perm" is the permission required; `any` means any signed-in user; `owner` means role Owner. "Idem" marks endpoints that require `Idempotency-Key`.

### 2.1 Access (`AUTH`)

| ID | Method and path | Purpose | Perm | Idem | Requirements |
|---|---|---|---|---|---|
| API-AUTH-01 | `POST /auth/login` | Sign in with login and password. Staff: sets the session cookie. Owner: returns "code required" and a pending token valid 5 minutes | public | | FR-AUTH-001 to 003, 009, 012 |
| API-AUTH-02 | `POST /auth/logout` | End the session | any | | FR-AUTH-004 |
| API-AUTH-03 | `GET /auth/me` | Current user, role, permissions, `mustChangePassword` | any | | FR-AUTH-005, 011 |
| API-AUTH-04 | `POST /auth/password` | Change own password: `currentPassword` and `newPassword`. Ends the user's other sessions, sets a new session cookie and returns the user | any | | FR-AUTH-008, 011 |
| API-AUTH-05 | `GET /users` | List users. `q` searches the name and the login name; `sort` is `name` or `login`. Each item: `id`, `name`, `login`, `role`, `isActive`, `allowPurchaseEntry`, `mustChangePassword`, `isPaused`, `hasSecondFactor`, `lastLoginAt`, `version` | `users.manage` | | FR-AUTH-006 |
| API-AUTH-06 | `POST /users` | Create a user ⚿: `name`, `login`, `role`, `temporaryPassword`, `allowPurchaseEntry`, `isActive`. The body carries `currentPassword` on every call (FR-AUTH-023). The password is temporary: it must be changed at first sign-in and expires in 72 hours. Returns 201 with the user | `users.manage` | ✔ | FR-AUTH-006, 011 |
| API-AUTH-07 | `PATCH /users/{id}` | Edit name, role, active, purchase entry ⚿, with `If-Match` (the `version` from the list). The body carries `currentPassword`. `LAST_OWNER` when no active Owner would remain. A change of role, active or purchase entry ends the user's sessions. Returns the user. The login name cannot be changed | `users.manage` | | FR-AUTH-003, 006, 007 |
| API-AUTH-08 | `POST /users/{id}/reset-password` | Set a `temporaryPassword` ⚿ (expires in 72 hours, must be changed at sign-in). The body carries `currentPassword`. Ends the user's sessions. Not on oneself. Answers 204 | `users.manage` | | FR-AUTH-006, 011, 023 |
| API-AUTH-09 | `POST /users/{id}/release` | Release a staff account paused by throttling ⚿. The body carries `currentPassword`. Answers 204, also when the account was not paused | `users.manage` | | FR-AUTH-012 |
| API-AUTH-10 | `POST /auth/login/verify` | Owner second step: `pendingToken` plus `code` (an authenticator or backup code); sets the session cookie and returns the user as API-AUTH-01 does. A code already used answers `409 CODE_ALREADY_USED` | public | | FR-AUTH-014 to 016 |
| API-AUTH-11 | `POST /auth/step-up` | Re-enter the `password`; valid 10 minutes for this session. Answers 204. A wrong password answers `422` on `password`; the fifth ends the session (`401 AUTH_REQUIRED`) | any | | FR-GEN-020 |
| API-AUTH-12 | `GET /auth/sessions` | The caller's own sessions, most recently used first: `id`, `createdAt`, `lastSeenAt`, `ip`, `userAgent`, `isCurrent`. Not paged | any | | FR-AUTH-018 |
| API-AUTH-13 | `DELETE /auth/sessions` | End all the caller's other sessions ⚿. Returns `ended`, the number ended | any | | FR-AUTH-018 |
| API-AUTH-14 | `POST /auth/totp/enrol` | Start enrolment: returns the secret and QR data once (`secret` in base32, `otpauthUri`). Replacing a confirmed authenticator needs `currentPassword` and `code` (authenticator or backup code) in the body: a missing one answers `422` on its field, a wrong one is counted like a wrong password re-entry (the fifth ends the session), and a code already used answers `409 CODE_ALREADY_USED`. The old authenticator stays in force until API-AUTH-15 | owner | | FR-AUTH-014, 024 |
| API-AUTH-15 | `POST /auth/totp/confirm` | Complete enrolment, or a replacement, with a valid code of the new authenticator; returns the 10 `backupCodes` once. A wrong code answers `422 VALIDATION_FAILED` on `code`. Completing a replacement cancels the old backup codes and ends the Owner's other sessions | owner | | FR-AUTH-014, 015, 024 |
| API-AUTH-16 | `POST /auth/totp/backup-codes` | Regenerate backup codes ⚿: returns the 10 new `backupCodes` once and cancels the old set | owner | | FR-AUTH-015 |
| API-AUTH-17 | `POST /users/{id}/reset-totp` | Clear another Owner's authenticator and backup codes ⚿. The body carries `currentPassword`. Ends that Owner's sessions. Not on oneself, and only for an Owner. Answers 204 | `users.manage` | | FR-AUTH-016 |
| API-AUTH-18 | `GET /auth/notices` | Security notice for the signed-in Owner: `items`, newest first, and `through`, the time of the newest (null when there is none). Each item: `kind`, `occurredAt`, `count`, `account`, `actor`, `role`, `operator`, `job`. Not paged; read after sign-in and whenever the application loads | owner | | FR-AUTH-019 |
| API-AUTH-19 | `POST /auth/notices/acknowledge` | Mark the notice as read as far as `through` (the value API-AUTH-18 returned). Answers 204. What happened after that time stays in the notice | owner | | FR-AUTH-019 |

### 2.2 Settings and files (`SET`)

| ID | Method and path | Purpose | Perm | Idem | Requirements |
|---|---|---|---|---|---|
| API-SET-01 | `GET /settings` | All settings: `version` and the sections `business` (name, phone, address, `logoFileId`, the fixed `currency` and `timezone`), `invoicing` (`invoicePrefix`, `nextInvoiceNumber`, `warrantyText`, `termsText`, `staffPriceLimitPercent`) and `inventory` (`lowStockThreshold`, `agingDays`, `suggestions`). One version for all sections, also sent as `ETag` | `settings.manage` | | FR-SET-001 |
| API-SET-02 | `PATCH /settings/business` | Name, phone, address, logo file ⚿, with `If-Match`. `logoFileId` is the ID of an uploaded logo (API-SET-06) or `null` to remove it. Returns all settings | `settings.manage` | | FR-SET-001, 002 |
| API-SET-03 | `PATCH /settings/invoicing` | Prefix, next number, staff price limit, warranty, terms ⚿, with `If-Match`. Returns all settings. `409 INVOICE_NUMBER_IN_USE` when the next number is not above every number used with the prefix | `settings.manage` | | FR-SET-001, FR-SAL-019 |
| API-SET-04 | `PATCH /settings/inventory` | Threshold, the three aging boundaries, suggestion lists ⚿, with `If-Match`. A list that is named is replaced as a whole. Returns all settings | `settings.manage` | | FR-SET-001 |
| API-SET-05 | `GET /lookups` | `businessName`, the four suggestion lists (`suggestions`), today's business date (`today`). Each list is the settings list in its order, then the values in use on active variants that are not in it (compared without regard to letter case; each once; ordered as text). `GET /settings` shows only the settings lists | any | | FR-CAT-007, FR-SAL-009 |
| API-SET-06 | `POST /files` | Upload an image (multipart): the part `file` and the field `purpose` (`logo` or `product_image`). Returns 201 with `fileId`, `mime`, `bytes`, `width`, `height`. Over 2 MB answers `413`; anything that is not a PNG, JPEG or WebP of at most 4,096 pixels a side and one frame answers `422` on `file`. A logo needs `settings.manage`, a product image `catalog.manage` | `settings.manage` or `catalog.manage` | | FR-CAT (model image), FR-SET (logo) |
| API-SET-07 | `GET /files/{id}` | Serve a file. Logo and product images: any signed-in user, with the download check (`Sec-Fetch-Site: same-origin`), the stored content type and a long private cache header. Import source files and error reports: Owner only ⚿, as an attachment with a generated name; until the imports module exists they answer `404` | any (images); owner (import files) | | FR-MIG-012 |
| API-SET-08 | `POST /csp-reports` | Receives browser reports of content-security-policy violations; stored as security events; 8 KB limit, rate limited per address. The body is a list of reports (`application/reports+json`) or one older report (`application/csp-report`); `application/json` is read too. Answers `204` with no body; `413` over 8 KB, `422` for a body that is not a report, `429` over 60 requests a minute from one address | public | | NFR-SEC |

### 2.3 Suppliers (`SUP`)

| ID | Method and path | Purpose | Perm | Idem | Requirements |
|---|---|---|---|---|---|
| API-SUP-01 | `GET /suppliers` | List; filter `status` (`active` or `inactive`); sort `name` or `code`. Fields below | `cost.view` | | FR-SUP-002 |
| API-SUP-02 | `POST /suppliers` | Create; body `name`, `phone`, `address`, optional `contactPerson`, `notes`; answers the supplier | `catalog.manage` | ✔ | FR-SUP-001 |
| API-SUP-03 | `GET /suppliers/{id}` | Profile header and cards | `cost.view` | | FR-SUP-003 |
| API-SUP-04 | `PATCH /suppliers/{id}` | Edit any field of the create body and `isActive`; answers the supplier | `catalog.manage` | | FR-SUP-001 |
| API-SUP-05 | `GET /suppliers/{id}/purchases` | Purchases tab | `cost.view` | | FR-SUP-003 |
| API-SUP-06 | `GET /suppliers/{id}/payments` | Payments tab | `cost.view` | | FR-SUP-003 |
| API-SUP-07 | `GET /suppliers/{id}/devices` | Devices tab | `cost.view` | | FR-SUP-003 |
| API-SUP-08 | `GET /suppliers/lookup` | Active suppliers for the purchase form: id, name, phone, address. A list (§1.1) with `q`, sorted by `name` | `purchase.create` | | FR-PUR-001 |
| API-SUP-09 | `GET /suppliers/export` | CSV ⚿ of the list with the same `q`, `status` and `sort` and no paging: the columns Supplier, Mobile, Address, Status. At most 10 exports in 10 minutes for each user (`429`); more than 100,000 rows answers `422 EXPORT_TOO_LARGE` | `cost.view` | | FR-SUP-002 |

**A supplier** in the list, in `GET /suppliers/{id}` and in the answers to create and edit: `id`, `code` (`SUP-000012`, given by the API and never changed), `name`, `contactPerson`, `phone`, `address`, `notes`, `isActive`, `version`. `GET /suppliers/{id}` and the `PATCH` answer carry `ETag`. After trimming, `name` is 1 to 120 characters, `contactPerson` at most 80, `address` 1 to 250 and `notes` at most 500; `name`, `phone` and `address` are required. `phone` is normalised before it is checked and stored (SRS FR-GEN-007): `+880 1712-345678` is `01712345678`; a number that is not a Bangladesh mobile is `422` with `MOBILE_INVALID` on `phone`. A mobile another supplier has, active or not, is `409 SUPPLIER_MOBILE_EXISTS`; a name another supplier has, in any letter case and with any spaces around it, is `409 SUPPLIER_NAME_EXISTS`. A new supplier is active; `isActive` is changed by `PATCH`.

**The list.** `status` left out gives suppliers of both statuses. `q` searches the name, the mobile and the address; search text that is a mobile typed with a country code, spaces or hyphens also finds the stored form. `sort=code` orders by the number of the code.

**The export.** `GET /suppliers/export` takes the list's `q`, `status` and `sort`; `page` and `pageSize` are `422`, for the file holds every matching supplier, in the list's order. It needs `cost.view`, the password entered again (⚿) and the download check (§1). The file is `suppliers-<today>.csv`, built by the rules of every export (document 08 §7), with the columns of the screen: Supplier, Mobile (as stored, `01712345678`), Address and Status (`Active` or `Inactive`). The code, the contact person and the notes are not in it. Each export writes the audit entry `supplier.export` with the filters given and the number of rows.

**Who gets which fields** (document 09 §3).

| Caller | Route | Fields |
|---|---|---|
| With `cost.view` | List, one supplier | All |
| With `cost.view`, after step-up | Export | `name`, `phone`, `address` and the status of every matching supplier |
| With `purchase.create` | Lookup | `id`, `name`, `phone`, `address`; active suppliers only; no `status` filter, and `sort` by `name` only |
| With `catalog.manage` and `cost.view` (an Owner) | Answer of create and edit | All |
| With `catalog.manage` but not `cost.view` | Answer of create and edit | `id`, `name`, `phone`, `address`, `isActive`, `version` |

**Not built yet:** the cards of API-SUP-03 (Total purchases, Transactions) and API-SUP-05 to 07. They read purchases, payments and devices, which the parties module does not read (document 05 B.3); which module supplies them is decided when those modules are built.

### 2.4 Customers (`CUS`)

| ID | Method and path | Purpose | Perm | Idem | Requirements |
|---|---|---|---|---|---|
| API-CUS-01 | `GET /customers` | List; filter `status` (`active` or `inactive`); sort `name` or `code`. Fields below | `sales.create` | | FR-CUS-002 |
| API-CUS-02 | `POST /customers` | Create; body `name`, `phone`, `address`, optional `email`, `notes`; answers the customer | `sales.create` | ✔ | FR-CUS-001 |
| API-CUS-03 | `GET /customers/{id}` | Profile header and cards (scoped to own sales for staff) | `sales.create` | | FR-CUS-003 |
| API-CUS-04 | `PATCH /customers/{id}` | Edit any field of the create body and `isActive`; answers the customer. A change of `isActive` needs role Owner (role-only action, 09 §3.1) | `sales.create` | | FR-CUS-001 |
| API-CUS-05 | `GET /customers/{id}/sales` | Sales tab (own sales for staff) | `sales.create` | | FR-CUS-003 |
| API-CUS-06 | `GET /customers/{id}/payments` | Payments tab | `cost.view` | | FR-CUS-003 |
| API-CUS-07 | `GET /customers/export` | CSV ⚿ of the list with the same `q`, `status` and `sort` and no paging: the columns Customer, Mobile, Address, Status. At most 10 exports in 10 minutes for each user (`429`); more than 100,000 rows answers `422 EXPORT_TOO_LARGE` | `cost.view` | | FR-CUS-002 |
| API-CUS-08 | `POST /customers/{id}/redact` | Redact a customer ⚿; `If-Match`; body `{ "reason" }` (1 to 300 characters); answers the customer | owner | ✔ | FR-CUS-005 to 007 |

**A customer** in the list, in `GET /customers/{id}` and in the answers to create and edit: `id`, `code` (`CUS-000012`, given by the API and never changed), `name`, `phone`, `email` (or `null`), `address`, `notes`, `isActive`, `redactedAt` (a time, or `null` for a customer that is not redacted), `version`. There is one view: every caller with `sales.create` gets every field (document 09 §3). `GET /customers/{id}` and the `PATCH` answer carry `ETag`. After trimming, `name` is 1 to 120 characters, `address` 1 to 250 and `notes` at most 500; `name`, `phone` and `address` are required. `phone` is normalised before it is checked and stored (SRS FR-GEN-007); a number that is not a Bangladesh mobile is `422` with `MOBILE_INVALID` on `phone`. A mobile another customer has, active, inactive or redacted, is `409 CUSTOMER_MOBILE_EXISTS`; the answer does not say whose it is. Names, emails and addresses may repeat. `email` is at most 254 characters in the basic format of SRS §9 and is kept as typed; a customer without one has `null`, and `"email": null` in a `PATCH` removes it. A new customer is active.

**The switch.** A `PATCH` that would change `isActive` is `403 FORBIDDEN` for anyone but an Owner, whatever permissions they hold, and nothing of that request is written. `isActive` with the value the customer already has is no change, so staff may send it.

**The list.** `status` left out gives customers of both statuses. `q` searches the name, the mobile and the address; search text that is a mobile typed with a country code, spaces or hyphens also finds the stored form. The email, the notes and the code are not searched. `sort=code` orders by the number of the code. A page holds at most 100 customers (§1.1).

**Redacting** (API-CUS-08). Only an Owner, by role (document 09 §3.1), with the password entered again, an `Idempotency-Key` and `If-Match` with the customer's version (`412 STALE_VERSION` otherwise). The address, the email and the notes are cleared, the customer is switched off and `redactedAt` is set; the name, the mobile and the code stay, and the mobile stays taken. The answer is `200` with the customer as it now is. The reason is kept with the record and in the audit entry `customer.redact`, which names the cleared fields and holds none of their former values; no route answers with the reason. Redacting a customer that is redacted already changes nothing and answers the customer.

**Restoring** (SRS FR-CUS-006) is a `PATCH` of a redacted customer by an Owner that gives an `address`. It clears the redaction (`redactedAt` becomes `null`), writes the address and any other field of the body, and switches the customer on, unless the body says `"isActive": false`. It needs no step-up. The audit entry is `customer.restore`. Any other `PATCH` of a redacted customer is refused and writes nothing: `403 FORBIDDEN` for anyone but an Owner, and `422` on `address` for an Owner who gives none.

**The export** (API-CUS-07). `GET /customers/export` takes the list's `q`, `status` and `sort`; `page` and `pageSize` are `422`, for the file holds every matching customer, in the list's order. It needs `cost.view`, not `sales.create`: staff read the list on screen and cannot take it away as a file (SRS FR-CUS-002, C-29). It also needs the password entered again (⚿) and the download check (§1). The file is `customers-<today>.csv`, built by the rules of every export (document 08 §7), with the columns of the screen: Customer, Mobile (as stored, `01712345678`), Address and Status (`Active`, `Inactive`, or `Redacted` for a redacted customer, whose address is empty). The code, the email, the notes and the reason of a redaction are not in it. Each export writes the audit entry `customer.export` with the filters given and the number of rows.

**Not built yet:** the cards of API-CUS-03 (Net sales, Transactions) and API-CUS-05, 06, which read sales and payments and are built with them.

### 2.5 Catalog (`CAT`)

| ID | Method and path | Purpose | Perm | Idem | Requirements |
|---|---|---|---|---|---|
| API-CAT-01 | `GET /brands` | List of brand names (the sale form needs them), sorted by `name`; `includeInactive` needs `purchase.create`. Two views, below | `sales.create` | | FR-CAT-004 |
| API-CAT-02 | `POST /brands` | Create; body `{ name }`; answers the brand | `catalog.manage` | ✔ | FR-CAT-001 |
| API-CAT-03 | `PATCH /brands/{id}` | Edit `name`, `isActive`; answers the brand | `catalog.manage` | | FR-CAT-001 |
| API-CAT-04 | `GET /models` | List with variant and available counts; filters `brandId`, `includeInactive`; sort `name` or `brand`. Fields below | `purchase.create` | | FR-CAT-004 |
| API-CAT-05 | `POST /models` | Create; body `brandId`, `name`, optional `notes`, `imageFileId`; answers the model | `catalog.manage` | ✔ | FR-CAT-002 |
| API-CAT-06 | `GET /models/{id}` | Detail with cards and variants (stock value ◆). The model's fields and `variants`, below | `purchase.create` | | FR-CAT-005 |
| API-CAT-07 | `PATCH /models/{id}` | Edit `brandId`, `name`, `notes`, `imageFileId`, `isActive`; answers the model | `catalog.manage` | | FR-CAT-002 |
| API-CAT-08 | `GET /variants` | List; filters `modelId`, `includeInactive`; sort `model` or `code`. Fields below | `purchase.create` | | FR-CAT-004 |
| API-CAT-09 | `POST /variants` | Create; body `modelId`, `storage`, `ram`, `color`, optional `region`, `code`, `suggestedPriceMinor`; answers the variant | `catalog.manage` | ✔ | FR-CAT-003 |
| API-CAT-10 | `PATCH /variants/{id}` | Edit any field of the create body and `isActive`; answers the variant. Needs step-up when it changes `modelId`, `storage`, `ram`, `color` or `region`, and not otherwise (below) | `catalog.manage` | | FR-CAT-003, 008 |

**The two views of `GET /brands`** (§1.1). `q` searches the name; the only sort key is `name`.

| Caller | Each item | Brands | Parameters besides those of §1.1 |
|---|---|---|---|
| Without `purchase.create` | `id`, `name` | Active only | None: `includeInactive` is answered `422` like any unknown parameter |
| With `purchase.create` (an Owner included) | `id`, `name`, `isActive`, `version`, `modelCount` | Active only, or all with `includeInactive=true` | `includeInactive` (`true` or `false`) |

A brand has no single-record `GET`: the `version` an edit names in `If-Match` comes from the list. `POST /brands` and `PATCH /brands/{id}` answer the brand as the second view shows it, and the `PATCH` answer carries `ETag`. A name is 1 to 60 characters after trimming; a name that exists in any letter case, on an active or an inactive brand, is `409 BRAND_EXISTS`. A new brand is active; `isActive` is changed by `PATCH`.

**A model** in the list, the detail and the answers to create and edit: `id`, `brand` (`id`, `name`), `name`, `notes`, `imageFileId` (or `null`), `isActive`, `version`, `variantCount`. `GET /models/{id}` and the `PATCH` answer carry `ETag`. `q` searches the model's name and its brand's name; `sort=brand` orders by brand and, within a brand, by model name. A name is 1 to 80 characters and notes at most 500, after trimming. `brandId` must be an active brand (on edit, the model's present brand is accepted whatever its state) and `imageFileId` an uploaded file of purpose `product_image`; either is otherwise answered `422` on its field. A name the brand already has, in any letter case, is `409 MODEL_EXISTS`.

**A variant** in the list and in the answers to create and edit: `id`, `model` (`id`, `name`), `brand` (`id`, `name`), `storage` (ROM), `ram`, `color`, `region` (`""` when there is none), `code` (or `null`), `suggestedPriceMinor`, `isActive`, `version`. The `PATCH` answer carries `ETag`; a variant has no single-record `GET`, and the `version` comes from the list or from the model's detail. `GET /models/{id}` adds `variants` to the model's fields: every variant of the model, active or not, each with the same fields except `model` and `brand`, ordered by ROM, RAM, colour and region as text. `GET /models` does not carry `variants`.

After trimming, `storage` and `ram` are 1 to 20 characters, `color` 1 to 30, `region` at most 30 (default `""`) and `code` at most 40 (an empty code is stored as none, `null`). `suggestedPriceMinor` is money (§1.4), default 0. A combination of ROM, RAM, colour and region that the model already has, in any letter case, is `409 VARIANT_EXISTS`; no region is a value like any other. A code that another variant has, in any letter case, is `409 VARIANT_CODE_EXISTS`. `modelId` must be an active model, on create and when an edit moves the variant; otherwise `422` on `modelId`. A variant of a switched-off model can still be edited.

`GET /variants`: `q` searches the brand's name, the model's name, the four attributes and the code. `sort=model` (the default) orders by brand, model and then ROM, RAM, colour and region; `-model` reverses the brands and models only. `sort=code` puts variants without a code last, and `-code` first.

**Step-up on `PATCH /variants/{id}`** (FR-CAT-008). An edit that changes `modelId`, `storage`, `ram`, `color` or `region`, a change of letter case only included, needs the password to have been re-entered in the last 10 minutes (`403 STEP_UP_REQUIRED`, nothing written). An edit of only `code`, `suggestedPriceMinor` or `isActive` does not, nor does one that names the present values. The order of the answers is: `404`, `IF_MATCH_REQUIRED` or `412 STALE_VERSION`, then `STEP_UP_REQUIRED`, then `422` on `modelId`, then `409`.

**Not built yet:** the available count of API-CAT-04, and the cards (available units, stock value ◆, units sold) of API-CAT-06. The figures come from inventory and sales, which the catalog module does not read (document 05 B.3); which module supplies them is decided when those modules are built.

### 2.6 Inventory (`INV`)

| ID | Method and path | Purpose | Perm | Idem | Requirements |
|---|---|---|---|---|---|
| API-INV-01 | `GET /devices` | Device list; filters `status`, `supplierId` ◆, `brandId`, `modelId`, `variantId`, `region`, `storage`, `color`, `receivedFrom`, `receivedTo` | `sales.create` | | FR-INV-006, 008, 009 |
| API-INV-02 | `GET /devices/search?imei=` | Global IMEI search, up to 7 | `sales.create` | | FR-INV-013 |
| API-INV-03 | `GET /devices/{id}` | Details, timeline, linked sales | `sales.create` | | FR-INV-010 |
| API-INV-04 | `GET /devices/export` | CSV of the filtered list ⚿ | `cost.view` | | FR-INV-008 |
| API-INV-05 | `GET /inventory/summary` | Header cards | `sales.create` | | FR-INV-005 |
| API-INV-06 | `GET /inventory/models` | Stock overview rows | `sales.create` | | FR-INV-007, 012 |
| API-INV-07 | `GET /inventory/models/{modelId}` | Supplier ◆ and variant breakdowns | `sales.create` | | FR-INV-009 |
| API-INV-08 | `GET /inventory/sellable` | Options for the sale cascade. Parameters: `brandId`, `modelId`, `storage`, `ram`, `color`, `exclude` (device IDs), or `imei` alone for a scan (returns the one In Stock device with that IMEI in either slot, or `SCAN_NOT_IN_STOCK`). Returns the next level's options, or matching devices at the last level | `sales.create` | | FR-SAL-002, FR-SAL-032 |
| API-INV-09 | `POST /devices/{id}/adjustments` | Stock action ⚿ | `inventory.adjust` | ✔ | FR-INV-014 to 016 |
| API-INV-10 | `GET /adjustments` | Adjustment history | `inventory.adjust` | | FR-INV-017 |
| API-INV-11 | `POST /stock-verifications` | Start a session | `inventory.adjust` | ✔ | FR-INV-019 |
| API-INV-12 | `GET /stock-verifications` | List sessions | `inventory.adjust` | | FR-INV-021 |
| API-INV-13 | `GET /stock-verifications/{id}` | Session with counts, missing and unexpected | `inventory.adjust` | | FR-INV-020 |
| API-INV-14 | `PUT /stock-verifications/{id}/scans` | Replace the scanned IMEI list; returns the comparison | `inventory.adjust` | | FR-INV-019, 020 |
| API-INV-15 | `POST /stock-verifications/{id}/close` | Close and store the result | `inventory.adjust` | ✔ | FR-INV-021 |
| API-INV-16 | `GET /devices/imei-check?imei=` | For the purchase scan field: is this IMEI well-formed and not yet recorded? Returns `{ "valid", "available" }` and nothing else | `purchase.create` | | FR-PUR-017 |
| API-INV-17 | `POST /devices/{id}/corrections` | Correct the IMEI, IMEI 2 or variant of a phone that has never been sold ⚿ | `inventory.adjust` | ✔ | FR-INV-023 to 026 |
| API-INV-18 | `POST /devices/{id}/target-price` | Change the target price of one unsold phone ⚿ | `inventory.adjust` | ✔ | FR-INV-027, 029, 030 |
| API-INV-19 | `POST /inventory/variants/{id}/target-price` | Set one target price for every unsold phone of the variant ⚿; returns the number changed | `inventory.adjust` | ✔ | FR-INV-028 to 030 |
| API-INV-20 | `GET /inventory/variants/{id}/usage` | How many unsold and sold phones a variant has, for the variant-edit and price-change dialogs | `inventory.adjust` | | FR-CAT-008, FR-INV-028 |

### 2.7 Purchases (`PUR`)

| ID | Method and path | Purpose | Perm | Idem | Requirements |
|---|---|---|---|---|---|
| API-PUR-01 | `GET /purchases` | History; filters `supplierId`, `from`, `to`. Without `cost.view`: own purchases only | `purchase.create` | | FR-PUR-011 |
| API-PUR-02 | `POST /purchases` | Record a purchase | `purchase.create` | ✔ | FR-PUR-001 to 009 |
| API-PUR-03 | `GET /purchases/{id}` | Detail (payments ◆). Without `cost.view`: own purchases only, otherwise 404 | `purchase.create` | | FR-PUR-012 |
| API-PUR-04 | `GET /purchases/export` | CSV ⚿ | `cost.view` | | FR-PUR-011 |
| API-PUR-05 | `POST /devices/{id}/supplier-return` | Return to supplier ⚿ | `inventory.adjust` | ✔ | FR-PUR-013 to 015 |
| API-PUR-06 | `POST /purchases/{id}/void` | Void a purchase on the day it was entered ⚿; body `{ "reason" }` | `inventory.adjust` | ✔ | FR-PUR-021 to 023 |
| API-PUR-07 | `POST /supplier-returns/{id}/void` | Void a supplier return on the day it was entered ⚿; body `{ "reason" }` | `inventory.adjust` | ✔ | FR-PUR-024, 025 |

### 2.8 Sales (`SAL`)

| ID | Method and path | Purpose | Perm | Idem | Requirements |
|---|---|---|---|---|---|
| API-SAL-01 | `GET /sales` | History; filters `status`, `from`, `to`. Staff: own sales | `sales.create` | | FR-SAL-024 |
| API-SAL-02 | `POST /sales/preview` | Validate and return the invoice document; saves nothing | `sales.create` | | FR-SAL-011 |
| API-SAL-03 | `POST /sales` | Confirm a sale. An outage sale (`outage`) needs role Owner ⚿. A staff sale below the price limit needs `approvalId` | `sales.create` | ✔ | FR-SAL-001 to 018, FR-SAL-027 to 031, FR-SAL-033 to 036 |
| API-SAL-04 | `GET /sales/{id}` | Detail: cards, lines, returns (profit ◆) | `sales.create` | | FR-SAL-026 |
| API-SAL-05 | `GET /sales/{id}/invoice` | Invoice document JSON | `sales.create` | | FR-SAL-020 to 023 |
| API-SAL-06 | `GET /sales/export` | CSV ⚿ | `cost.view` | | FR-SAL-025 |
| API-SAL-07 | `POST /sales/approvals` | An Owner approves one below-limit sale: body is the Owner's login, password and code, plus the sale request it applies to. Returns `approvalId`, valid 5 minutes, single use. Does not create a session | `sales.create` (caller); the named approver must hold `sales.refund` | | FR-SAL-035 |

### 2.9 Returns and cancellation (`RET`)

| ID | Method and path | Purpose | Perm | Idem | Requirements |
|---|---|---|---|---|---|
| API-RET-01 | `POST /sales/{id}/returns` | Customer return of one line ⚿ | `sales.refund` | ✔ | FR-RET-001 to 005 |
| API-RET-02 | `POST /sales/{id}/cancel` | Cancel the sale ⚿ | `sales.refund` | ✔ | FR-RET-009 to 012 |
| API-RET-03 | `POST /sales/{id}/exchange` | Return one line and sell replacement phones in one transaction; only the difference is paid ⚿ | `sales.refund` | ✔ | FR-RET-006 to 009, FR-RET-013 |
| API-RET-04 | `POST /sales/{id}/exchange/preview` | Validate an exchange and return the settlement and the replacement invoice; saves nothing | `sales.refund` | | FR-RET-008 |
| API-RET-05 | `POST /returns/{id}/void` | Void a return on the day it was entered ⚿; body `{ "reason" }`. Voiding an exchange also cancels its replacement sale | `sales.refund` | ✔ | FR-RET-014 to 019 |

### 2.10 Payments, reports, dashboard, audit, import

| ID | Method and path | Purpose | Perm | Idem | Requirements |
|---|---|---|---|---|---|
| API-PAY-01 | `GET /payments` | Payment history; filters `party` (`supplier`, `customer`), `kind`, `from`, `to` | `cost.view` | | FR-SUP-004, FR-PAY-002 |
| API-RPT-01 | `GET /reports/{report}` | One report page with headline and totals. `report` is `stock-summary`, `stock-aging`, `purchases`, `sales`, `gross-profit`, `payments` | `reports.view` | | FR-RPT-001, 004 to 010 |
| API-RPT-02 | `GET /reports/{report}/export?format=csv\|xlsx` | Full export ⚿; at most 100,000 rows | `reports.view` | | FR-RPT-002, 003 |
| API-DSH-01 | `GET /dashboard?period=today\|7d\|30d` | All dashboard data | `reports.view` | | FR-DSH-001 to 007 |
| API-AUD-01 | `GET /audit` | Audit history, newest first; filters `from`, `to` (days of the shop, both included), `action` (exact), `actorId`; `q` searches the reference, the action and the reason; `sort` by `occurredAt`. Items carry `id`, `occurredAt`, `action`, `entityType`, `entityId`, `reference`, `reason`, `actor` (`id`, `name`, `login`, or null); no values and no address | `settings.manage` | | FR-AUD-004 |
| API-AUD-02 | `GET /audit/{id}` | One entry with before and after, and with `requestId` and `ip` | `settings.manage` | | FR-AUD-004 |
| API-AUD-03 | `GET /audit/export` | CSV ⚿ of the list with the same filters and no paging: the columns Date and time (shop time), Action, Reference, User, Reason. At most 10 exports in 10 minutes for each user (`429`); more than 100,000 rows answers `422 EXPORT_TOO_LARGE` | `settings.manage` | | FR-AUD-004 |
| API-MIG-01 | `POST /imports/{kind}?dryRun=true\|false` | Import a file (multipart) ⚿. `kind` is `suppliers`, `catalog`, `customers`, `opening-stock`. Opening stock also takes the form field `countedOn` | owner | ✔ | FR-MIG-001 to 009 |
| API-MIG-02 | `GET /imports` | Import history with status and counts | owner | | FR-MIG-010 |
| API-MIG-03 | `GET /imports/{id}` | One batch: summary, counts, link to its error report | owner | | FR-MIG-010 |
| API-MIG-04 | `POST /imports/{id}/void` | Undo an imported opening-stock batch ⚿; body `{ "reason" }` | owner | ✔ | FR-MIG-013, 014 |
| API-MIG-05 | `POST /imports/devices/{id}/correction` | Correct the cost or supplier of an opening-stock phone that has never been sold ⚿ | owner | ✔ | FR-MIG-017, FR-INV-025 |

### 2.11 Operations (outside `/api/v1`)

| Path | Purpose |
|---|---|
| `GET /api/health/live` | Process is running. Returns only `ok`: no version, no commit |
| `GET /api/health/ready` | Database reachable within 2 seconds and migrations current (the database holds exactly the migrations the running code was built with). Reachable only from the private network and the uptime monitor's addresses; returns `ok` or `unavailable` and nothing else |
| `GET /api/health/jobs` | Every scheduled job has succeeded within twice its interval. Same access and same two answers |

## 3. Key request and response bodies

Full schemas are in [api/openapi.yaml](api/openapi.yaml). The bodies below are the ones that carry business rules.

### 3.1 `POST /purchases`

```json
{
  "supplier": { "id": "…" },
  "purchasedOn": "2026-11-29",
  "billNo": "BILL-0001",
  "lines": [
    {
      "variant": { "id": "…" },
      "imei1": "356938035643809",
      "imei2": null,
      "rateMinor": 9500000,
      "targetPriceMinor": 11000000
    },
    {
      "variant": {
        "new": { "brand": "Apple", "model": "iPhone 17 Pro", "storage": "256 GB", "ram": "8 GB", "color": "Silver", "region": "" }
      },
      "imei1": "490154203237518",
      "rateMinor": 9600000,
      "targetPriceMinor": 11200000
    }
  ]
}
```

`supplier` is either `{ "id" }` or `{ "new": { "name", "phone", "address" } }`. `variant` is either `{ "id" }` or `{ "new": {…} }`; a `new` variant is matched to an existing one first and created only if none matches. Creating anything new needs `catalog.manage`.

Response `201`: the purchase as returned by `GET /purchases/{id}`.

### 3.2 `POST /sales/preview` and `POST /sales`

```json
{
  "customer": { "id": "…" },
  "lines": [
    { "deviceId": "…", "priceMinor": 11000000 },
    { "deviceId": "…", "priceMinor": 4500000 }
  ],
  "discountMinor": 50000
}
```

`customer` is either `{ "id" }` or `{ "new": { "name", "phone", "address" } }`. There is no date field: the API uses today's business date.

There is no payment object either. Every sale is paid in full in Cash (C-23), and the API records the payment itself. Request schemas are strict: a body that carries `payment`, `refund`, a method or account details is rejected with `VALIDATION_FAILED`.

An outage sale (Owner only, FR-SAL-027) adds one object; this is the only way a sale gets another date. `paperDate` is the date written in the paper book. The response and the preview return both `paperDate` and the `soldOn` the system used, which differ only in the cases of FR-SAL-028:

```json
"outage": { "paperDate": "2026-11-28", "paperInvoiceNo": "P-0042", "reason": "Internet down 14:00 to 19:30" }
```

Preview response `200`:

```json
{
  "invoice": { "…": "invoice document, invoiceNo null, preview true" },
  "totals": { "subtotalMinor": 15500000, "discountMinor": 50000, "totalMinor": 15450000 }
}
```

Confirm response `201`: `{ "id", "invoiceNo", "invoice": {…} }`.

### 3.3 Invoice document

Returned by preview, confirm and `GET /sales/{id}/invoice`. Built only from the sale's snapshots.

```json
{
  "preview": false,
  "invoiceNo": "BT-01001",
  "date": "2026-11-29",
  "paperInvoiceNo": null,
  "paperDate": null,
  "status": "completed",
  "business": { "name": "Brother Telecom", "address": "…", "phone": "…", "logoUrl": "/api/v1/files/…" },
  "billTo": { "name": "…", "phone": "…", "address": "…", "email": null },
  "payment": { "method": "cash", "deviceCount": 2, "cashPaidMinor": 15450000, "exchangeCreditMinor": 0, "exchangeOfReturnNo": null },
  "lines": [
    { "description": "iPhone 17 Pro · 256 GB / Silver / Global / 8 GB", "imei": "356938035643809", "warranty": "…", "quantity": 1, "priceMinor": 11000000, "discountMinor": 35484, "amountMinor": 10964516 }
  ],
  "totals": { "subtotalMinor": 15500000, "discountMinor": 50000, "grandTotalMinor": 15450000, "paidMinor": 15450000, "refundedMinor": 0 },
  "history": [],
  "cancellation": null,
  "warrantyText": "…",
  "termsText": "…"
}
```

Fields that depend on the kind of sale (SRS FR-SAL-020):

| Field | When it is set |
|---|---|
| `paperInvoiceNo`, `paperDate` | An outage sale. `date` is the date printed as the invoice date: the paper date |
| `payment.exchangeCreditMinor`, `payment.exchangeOfReturnNo` | A replacement sale: the credit set against it and the return it came from. `payment.cashPaidMinor` is then the Cash actually paid, and `cashPaidMinor + exchangeCreditMinor = grandTotalMinor` |
| `history[]` | Present when there has been a return, an exchange or a cancellation. Each entry: `on`, `type` (`receipt`, `refund`, `exchange_credit_to`, `voided`), `amountMinor`, `reference` (a `PAY-`, `RET-` or invoice number). `exchange_credit_to` appears on the original sale of an exchange and names the replacement invoice |
| `cancellation` | `{ on, reason, exchangeVoided }`; `exchangeVoided` is true for a replacement sale withdrawn by the void of its exchange |

### 3.4 `POST /sales/{id}/returns`

```json
{
  "saleLineId": "…",
  "verifyImei": "356938035643809",
  "valueMinor": 10964516,
  "returnedOn": "2026-11-29",
  "condition": "faulty",
  "restock": false,
  "reason": "Display fault"
}
```

Response `201`: `{ "id", "returnNo", "sale": { "id", "status" }, "refundPaymentNo" }`.

### 3.4a `POST /sales/{id}/exchange` and `/exchange/preview`

```json
{
  "return": {
    "saleLineId": "…",
    "verifyImei": "356938035643809",
    "valueMinor": 900000,
    "condition": "good",
    "restock": true,
    "reason": "Customer wants a larger model"
  },
  "replacement": {
    "lines": [{ "deviceId": "…", "priceMinor": 1200000 }],
    "discountMinor": 0
  }
}
```

There is no date (an exchange is always today) and no customer (it is the customer of the original sale).

Preview response `200`, and the `settlement` part of the confirm response `201`:

```json
{
  "settlement": {
    "returnValueMinor": 900000,
    "replacementTotalMinor": 1200000,
    "exchangeCreditMinor": 900000,
    "customerPaysMinor": 300000,
    "shopPaysMinor": 0
  },
  "invoice": { "…": "replacement invoice document" }
}
```

Confirm adds `return: { id, returnNo }` and `sale: { id, invoiceNo }`. Exactly one of `customerPaysMinor` and `shopPaysMinor` is above zero, or both are zero.

### 3.5 `POST /sales/{id}/cancel`

```json
{ "reason": "Entered against the wrong customer" }
```

### 3.6 `POST /devices/{id}/adjustments`

```json
{ "action": "write_off", "adjustedOn": "2026-11-29", "reason": "Water damage, not repairable" }
```

### 3.7 `POST /devices/{id}/supplier-return`

```json
{ "amountMinor": 9500000, "returnedOn": "2026-11-29", "reason": "Dead on arrival" }
```

### 3.8 `GET /devices/{id}` (two shapes)

Without `cost.view`:

```json
{ "id": "…", "code": "DEV-000412", "status": "in_stock", "imei1": "…", "imei2": null,
  "brand": "Apple", "model": "iPhone 17 Pro", "storage": "256 GB", "ram": "8 GB", "color": "Silver", "region": "Global",
  "condition": "new", "targetPriceMinor": 11000000, "acquiredOn": "2026-11-20", "ageDays": 9,
  "events": [ { "on": "2026-11-20", "type": "purchased", "toStatus": "in_stock" } ],
  "sales": [] }
```

With `cost.view`, these are added: `supplier { id, name }`, `purchase { id, purchaseNo }`, `costMinor`, `notes`, each event's `reference`, and on each linked sale `grossProfitMinor`.

### 3.9 Void state and the responses of the correction commands

Nothing voided disappears; it is marked.

| Record | Fields |
|---|---|
| Customer return, purchase, supplier return | `voidedAt`, `voidedBy { id, name }`, `voidReason`: null unless voided |
| Payment | `voided`: true for a payment whose document was voided and for the reversal that cancels it; `reverses { id, paymentNo }` on a reversal. Lists and totals follow SRS FR-RPT-011 |
| Import batch | `status` may be `voided`, with the same three void fields |
| Device | `status` may be `voided`; such a device is returned only to a user with `cost.view` |

| Command | Response `200` or `201` |
|---|---|
| Void a return (API-RET-05) | `{ return: { id, returnNo, voidedAt }, sale: { id, status }, replacementSale: { id, invoiceNo, status } \| null, reversalPaymentNo \| null }` |
| Void a purchase (API-PUR-06) | `{ purchase: { id, purchaseNo, voidedAt }, deviceCount, reversalPaymentNo }` |
| Void a supplier return (API-PUR-07) | `{ supplierReturn: { id, returnNo, voidedAt }, device: { id, status }, reversalPaymentNo }` |
| Undo an import (API-MIG-04) | `{ batch: { id, batchNo, status }, deviceCount }` |
| Corrections (API-INV-17, API-MIG-05) | The device, as `GET /devices/{id}` returns it |
| One target price (API-INV-18) | The device |
| Variant target price (API-INV-19) | `{ variantId, targetPriceMinor, changed }` |
| Variant usage (API-INV-20) | `{ unsold, sold }` |

## 4. Mapping from demo commands

| Demo command (`types.ts`) | Endpoint |
|---|---|
| `purchaseEntry`, `purchase` | API-PUR-02 |
| `saleEntry`, `sale` | API-SAL-02 (preview), API-SAL-03 |
| `customer` | API-CUS-02, API-CUS-04 |
| `customerReturn` | API-RET-01 |
| `cancelSale` | API-RET-02 |
| `supplierReturn` | API-PUR-05 |
| `adjust` | API-INV-09 |
| `supplier` | API-SUP-02, API-SUP-04 |
| `brand`, `model`, `variant` | API-CAT-02, 03, 05, 07, 09, 10 |
| `settings` | API-SET-02, 03, 04 |
| `user` | API-AUTH-06, 07 |
| `pay`, `collectCustomer`, `amendPurchase` | None (deferred) |

## 5. Versioning and change control

- The path carries the major version (`v1`). Adding fields or endpoints is not a breaking change.
- Removing or renaming a field, or changing a rule's outcome, needs a new major version or a coordinated release of web and API (they deploy together, so a coordinated release is the normal route).
- Every change to an endpoint updates the schema in `packages/contracts`, this document and the requirement it serves in the same pull request.
