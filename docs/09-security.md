# 09. Security

This document is the single home of the permission model, the visibility rules and the security controls of the production system. Other documents link here instead of restating them.

The demo has no security: accounts are picked from a list, every rule runs in the browser, and all data sits in `localStorage` where anyone can edit it. Its role behaviour is still the confirmed specification of *who may see and do what*. Production keeps that behaviour and enforces it on the server.

This version incorporates the security review of 2026-11-30 ([reviews/2026-11-30-security-review.md](reviews/2026-11-30-security-review.md)). Findings are cited as SEC-nn.

Related: [05-architecture.md](05-architecture.md), [06-database-design.md](06-database-design.md), [07-api-specification.md](07-api-specification.md), requirement groups `FR-AUTH` and `FR-AUD` in [03-srs.md](03-srs.md), category `NFR-SEC` in [04-nfr.md](04-nfr.md), [ADR-0019](adr/0019-owner-step-up-and-totp.md).

## 1. Security objectives

| # | Objective | Why it matters for this shop |
|---|---|---|
| SO-1 | Only named, active accounts can use the system | The demo lets anyone "continue as Owner" |
| SO-2 | Staff never receive cost, supplier, profit or other staff's sales or purchases | Contractual behaviour confirmed in the demo; hiding in the browser alone is not enough |
| SO-3 | Stock and money records cannot be altered outside the defined workflows | Every device and taka must reconcile |
| SO-4 | Every change is attributable to a person and a time, and tampering with that record is detectable | The demo's audit log has no time and is wiped by reset |
| SO-5 | A retried or replayed request never creates a second sale, purchase or refund | Shop internet is unreliable |
| SO-6 | Customer personal data is protected in transit, at rest and in backups | Names, mobiles and addresses of every buyer |
| SO-7 | The shop can recover from loss of the server or the database | See `NFR-AVL` and [11-deployment-operations.md](11-deployment-operations.md) |
| SO-8 | The Owner account, which can do everything, is harder to take over or misuse than a password alone allows | One account holds every power in the business |

### What this design does not protect against

Stated so nobody assumes otherwise:

- **The developer.** Whoever holds the schema-owner database credential or the hosting console can read and change anything, including the audit log. The controls in §7 make such a change *detectable afterwards* (off-server audit digest), not impossible.
- **A dishonest Owner.** The Owner is the trusted party. The system records what the Owner does; it does not stop them.
- **A public repository.** The repository is public by the owner's decision (D-23). Everything in it, including this document and the list of known weaknesses, is readable by anyone. §10 lists what must therefore never be committed.

## 2. Authentication

### 2.1 Accounts

- One account per person. No shared logins.
- Each account has a unique login name (case-insensitive), a display name, a role (`owner` or `staff`), an active flag and a set of permissions (section 3).
- There is no self-signup and no public registration page.
- **Owner-managed accounts:** only a user with `users.manage` creates accounts, deactivates them and resets passwords.
- **Two Owners.** At least one active Owner must always exist; the server rejects any change that would remove the last one. The go-live checklist additionally requires **two** Owner accounts held by two people (or the Owner and a sealed second account), so one lost password or lost phone does not need the recovery tool.
- **First Owner bootstrap:** a one-time command-line step during the first deployment creates the first Owner from a login name and a temporary password in environment variables. It refuses to run if any user exists. The variables are removed afterwards.
  - As built: `node dist/bootstrap-owner.js` (`pnpm --filter @bt/api bootstrap-owner`). It takes a database lock, so two runs at the same moment create one Owner. The password must pass the password rules below; it is stored hashed and is temporary: it must be changed at first sign-in and expires after 72 hours, because it has been in an environment variable. The display name starts as the login name. The command writes an audit entry (`user.bootstrap`, no actor) and prints neither the password nor the hash.
- **Owner recovery tool (SEC-11).** A separate server command, `owner:recover`, for when no Owner can sign in. It is not the bootstrap command. It:
  1. is run only by the operator on the server, after confirming identity by **calling back the Owner's mobile number on file** and a recovery phrase agreed at go-live and kept on paper by the Owner;
  2. sets a temporary password that expires in 72 hours and must be changed at sign-in, clears the account's authenticator enrolment and backup codes, and ends all of that account's sessions;
  3. writes an audit entry naming the operator, and a security notice shown to every Owner at their next sign-in (§2.7).
  - **Built and tested (2026-12-02):** the command (`node dist/recover-owner.js --login <name> --operator <name>`, document 08 §6.2c). It makes the temporary password itself (20 random characters) and shows it once on the operator's terminal. Its use is shown to every Owner in the security notice (§2.7), with the operator's name.

### 2.2 Passwords

| Rule | Value |
|---|---|
| Hash | argon2id, 19 MiB memory, 2 iterations, parallelism 1, per-password salt, stored in `users.password_hash`. The parameters are constants in code, raised only by a code change that also re-hashes at next sign-in |
| Length | 10 to 128 characters; no composition rules |
| Blocklist | Reject the login name, the display name, the shop name, and any entry in a bundled list of the 10,000 most common passwords (`PASSWORD_TOO_COMMON`) |
| Blocklist, as built | The list is the SecLists `10k-most-common` file (MIT licence), unchanged, in `apps/api/src/modules/iam/data/`. It is matched exactly, ignoring letter case. **Finding (2026-12-02): only 51 of its 10,001 entries are 10 characters or longer.** The rest are shorter than the minimum length and are refused by the length rule anyway, so with a 10-character minimum this list blocks 51 passwords. A longer list filtered to entries of 10 characters and more would do what this rule intends; that is a decision for the owner (document 14) |
| Length, as built | Counted in Unicode code points: a Bengali letter or an emoji counts once, a joined sign (a vowel sign, a skin tone) once more. A password of spaces only is refused |
| Change | A user changes their own password by giving the current one. The current one is checked like a re-entry (§2.6): five wrong ones end the session. The new one may not be the same as the current one. The user stays signed in on that device with a new session token |
| Reset | An Owner sets a temporary password for another user. It expires after 72 hours and must be changed at first use (`must_change_password`). The first password of a new account is temporary in the same way. An Owner cannot reset their own password this way: they change it by giving the current one. There is no email or SMS reset |
| After change or reset | All other sessions of that user are ended |
| Hashing load (SEC-06) | At most 4 password verifications run at once; up to 20 more wait; beyond that the request gets `429`. This bounds memory to about 80 MiB however many sign-ins arrive |
| Hashing, as built | Hashing a new password takes a place in the same limit as verifying one. A password over 128 characters is refused before any hashing. When no user matches a login, a verification is still carried out against a hash no password can match, so the time a sign-in takes does not show whether the login exists. A stored hash made with other parameters than the current ones is reported by `needsRehash`, and sign-in then hashes the password again |
| Storage and logs | Passwords and hashes never appear in logs, audit entries, API responses or error messages |

### 2.3 Second factor for Owners (SEC-04)

| Property | Value |
|---|---|
| Who | Every account with role `owner`. Staff accounts do not use it in v1 |
| What | A 6-digit time-based code (RFC 6238, 30-second step, one step of tolerance either side) from any authenticator app |
| Enrolment | Forced at the Owner's first sign-in after the password change: the server shows a QR code and the secret once, and enrolment completes only when a valid code is entered |
| Backup codes | 10 single-use codes shown once at enrolment, to be printed and kept by the Owner. Stored only as keyed hashes, under a key derived from `TOTP_ENCRYPTION_KEY` and not the session secret, so the yearly rotation of the session secret does not cancel them. Regenerating them invalidates the old set. They are for sign-in only; an approval takes the authenticator code |
| Sign-in | Password first, then the code. A wrong code counts as a failed attempt (§2.5). A code cannot be used twice: the last accepted time step is stored |
| Secret at rest | Encrypted with AES-256-GCM under `TOTP_ENCRYPTION_KEY`, which lives only in the API's environment. A database copy alone does not yield working secrets |
| Reset | By another Owner (Settings → Users, step-up required) or by the recovery tool. Both end the account's sessions and raise a security notice |
| If the phone is lost | A backup code, then re-enrol. If those are lost too: the second Owner, or the recovery tool |
| A new phone | The Owner replaces their own authenticator from their profile with the password **and** a current code or a backup code. The password alone is never enough, so an open session plus a known password cannot take the account over. The new authenticator comes with a new set of backup codes |
| If the server clock is wrong | Every authenticator code fails. Backup codes still work, because they do not depend on time. The server must run time synchronisation, and a clock more than 10 seconds off raises an alert (document 11) |

- **Built and tested (2026-12-02):** enrolment, backup codes, the second sign-in step, single use of a code, a backup code and a pending token (also when two requests arrive at the same moment), a backup code after a change of the session secret, and a server clock two minutes fast. Regenerating backup codes and reset by another Owner are built too (document 08 §6.2b). Replacing one's own authenticator and reset by the recovery tool are built too: a wrong code at the start of a replacement is counted in the session like a wrong password (five end the session), the proving code or backup code is used up, and confirming the new authenticator ends the Owner's other sessions.
- **A code is used once across both uses:** the code that completes enrolment cannot also sign in.
- **If `TOTP_ENCRYPTION_KEY` is changed without re-encryption,** no stored secret opens and no backup code matches: every Owner's second step is refused (recorded as `secret_unreadable` or `wrong_code`) until the authenticator is reset. This is why §9 allows that change only as a planned re-encryption or after a leak.

### 2.4 Sessions

Sessions are held on the server, not in a JWT, so deactivating a user or changing their permissions takes effect on their very next request (ADR-0011).

| Property | Value |
|---|---|
| Token | 256 bits from a cryptographic random source, opaque |
| Server storage | `sessions` row holding `HMAC-SHA-256(pepper, token)`, where the pepper is the secret `SESSION_TOKEN_PEPPER` held only in the API's environment, plus `user_id`, `created_at`, `last_seen_at`, `expires_at`, `stepped_up_at`, IP and user agent. The raw token is never stored |
| Cookie | `__Host-bt_session`; `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, no `Domain`. The name and attributes are constants in code and cannot be changed by configuration |
| Idle timeout | **Owner: 30 minutes. Staff: 2 hours.** Constants in code |
| Absolute lifetime | **Owner: 12 hours. Staff: 7 days.** Then sign-in is required again |
| Rotation | A new token is issued at sign-in, after the second factor, and after a password change |
| Logout | Deletes the session row and clears the cookie |
| Revocation | Deactivating a user, resetting their password or authenticator, or changing their role or permissions deletes all their sessions. There is no "revoked" flag: a session exists or it does not. Built: all of these but the recovery tool; a change of name alone ends no session |
| Own sessions (SEC-22) | A user can list their sessions (when created, last used, address, browser) and end all others ("sign out everywhere") |
| Housekeeping | Every hour the worker deletes the sessions that can no longer be used (past their end, or idle too long for the user's role) and the sign-in challenges past their five minutes (document 08 §9; built) |
| Pepper rotation | Replacing `SESSION_TOKEN_PEPPER` makes every stored session unreadable, which signs every user out. Done yearly, when anyone with access leaves, and after any suspected leak of the environment |

Each request loads the session, the user and the user's permissions from the database. Nothing about identity or permission is trusted from the browser.

### 2.5 Sign-in throttling (SEC-01, SEC-06)

There is **no account lockout**. A lock that anyone can trigger by typing a login name five times is a way to shut the Owner out of their own shop.

| Control | Rule | Result when exceeded |
|---|---|---|
| Per account and address | 5 failures for one account from one address within 15 minutes | Further attempts for that account **from that address** are refused for 15 minutes. Other addresses are unaffected |
| Per address | 20 **failed** attempts (any account) within 15 minutes. Successful sign-ins are not counted, so a shop whose ten users share one address is not refused when everyone signs in at opening time | `429 RATE_LIMITED` |
| Per account, all addresses | 30 failures within 15 minutes | **Staff:** the account is paused for 15 minutes (an Owner can release it). **Owner:** never paused; each attempt is delayed by 3 seconds, and a correct password with a valid code still signs in |
| Hashing concurrency | §2.2 | `429` |
| Approvals sent by one seller (§3.6) | 3 failed approvals within 15 minutes | That seller's approval requests are refused for 15 minutes (`APPROVAL_BLOCKED`) and the Owner sees it in the notice. A failed approval is never counted toward the approver's per-account-and-address refusal: otherwise any staff member could shut the Owner out by typing wrong passwords into the approval dialog |
| Password re-entry (§2.6) | 5 wrong passwords in one session | The session is ended. Not counted toward any sign-in refusal |

- **Built and tested (2026-12-02):** every row of the table above except the hashing limit's interplay with approvals, which comes with sales. The numbers are constants in `modules/iam/iam.constants.ts`; no environment variable changes them.
- **Storage:** counters are rows in `login_attempts` (account if known, address, time, outcome), so they survive a restart and work with more than one API instance. Failed attempts older than 24 hours are deleted hourly; successful sign-ins are kept 90 days, because they are how a sign-in from a new address is recognised (§2.7).
- **Client address:** the API is reachable only through the reverse proxy and takes the client address from the single `X-Forwarded-For` value the proxy sets, overwriting anything the client sent. It trusts exactly one hop.
- **Shared address:** everyone in the shop has the same public address. A person inside the shop can therefore trigger the per-account-and-address refusal for the Owner on the shop's line. The Owner signs in over the mobile hotspot, and the event appears in the security notice.
- **Response:** the same `401 AUTH_INVALID` and message ("Login or password is incorrect.") for unknown user, wrong password, wrong code, inactive account, paused account and refused attempt. Response time does not reveal which: a dummy hash is verified when there is nothing real to verify.
- **Audit:** see §7.

### 2.6 Step-up: confirming it is still the Owner (SEC-04)

Some actions need the password again even inside a valid session, because a session left open at the counter must not be enough to move money or stock.

| Property | Value |
|---|---|
| How | `POST /auth/step-up` with the current password sets `sessions.stepped_up_at` |
| Valid for | 10 minutes |
| Required for | Customer return, exchange, sale cancellation, void of a return; stock action, supplier return, void of a purchase or supplier return, device correction, target-price change, changing the model, ROM, RAM, colour or region of a variant (asked whether or not it has phones: the catalog does not count them); outage sale; user create, edit, password or authenticator reset; any settings change; every export; every import and the undoing of one; customer redaction; ending other sessions; regenerating backup codes |
| A wrong password | `422` on the password field; counted in the session. The fifth ends the session, and the user signs in again (§2.5, last row) |
| When missing | `403 STEP_UP_REQUIRED`; the web app asks for the password and repeats the request with the same idempotency key |
| Not required for | Sales, purchases, customer edits, reading anything |
| Asked every time | Creating or editing a user, resetting a password or an authenticator, releasing a paused account. The request itself carries the password; the 10-minute window does not cover these, so an Owner who re-entered the password for a refund and stepped away has not left user management open |

- **Built and tested (2026-12-02):** the re-entry, its ten minutes per session, the failure count, and the routes that exist so far and need it (ending other sessions, regenerating backup codes). Each later ⚿ route gets the marking `@StepUp()` and its own test when it is built.
- **Asked every time, built and tested (2026-12-02):** the six user-management routes take the password in the request body (`currentPassword`) and are not opened by the ten-minute window; a missing one answers `422`. Wrong ones are counted in the session with every other re-entry, across these routes.
- **Order of checks:** permission first, then the re-entry, so a person who may not do something is never asked for a password for it.

### 2.7 Security notices to the Owner (SEC-22)

The system has no email or SMS. Instead, when an Owner signs in, a notice lists what happened since their last sign-in, and stays until acknowledged:

- a new Owner account, or a role or permission change;
- a password or authenticator reset, for any account;
- use of the recovery tool;
- a sign-in to an Owner account from an address not seen before (one line per day, because many connections change address daily);
- failed approvals sent by a seller, and a server clock that is wrong;
- an account paused by throttling, or the Owner account delayed by it;
- a failed nightly reconciliation or audit-digest check.

The notice is built from `audit_log`, `security_events` and the failed runs in `job_runs`. Acknowledging it is itself audited.

- **Built and tested (2026-12-02):** `GET /auth/notices` and `POST /auth/notices/acknowledge` (document 08 §6.2d). The notice shows what happened since the Owner's last acknowledgement, not since their last sign-in: it stays until acknowledged. Every Owner sees every line, their own actions included, and each has their own mark.
- **Acknowledging cannot hide anything.** The mark is set to the newest line that exists up to the time the Owner was shown, never to a time the request names. What happened afterwards stays in the notice.
- **Security events are shown as one line for each kind, account and shop day**, with a count: not only new addresses, but also a delayed Owner account and failed approvals, which can be many in a day.
- **A line carries no network address.**
- **Not yet raised by anything:** `approval_failed` (comes with sales). The notice already shows it when it exists. `clock_drift` is written by the hourly clock check when the clocks are more than 10 seconds apart (document 08 §9).
- **How far back "an address not seen before" looks: 90 days.** That is how long successful sign-ins are kept. An Owner who has not signed in for more than 90 days is treated like one signing in for the first time: no new-address line.

### 2.8 Sign-in sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Web app (browser)
    participant P as Reverse proxy
    participant A as API (iam module)
    participant D as PostgreSQL

    U->>W: Enter login name and password
    W->>P: POST /api/v1/auth/login
    P->>A: Forward with the client address (TLS ends at proxy)
    A->>D: Check throttling counters
    A->>D: Load user by login name
    A->>A: Verify argon2id hash (or a dummy)
    alt Wrong, inactive, paused or refused
        A->>D: Record the attempt
        A-->>W: 401 generic message
    else Staff, password valid
        A->>D: Insert session
        A-->>W: 200 + Set-Cookie
    else Owner, password valid
        A-->>W: 200 "code required" + short-lived pending token
        U->>W: Enter authenticator or backup code
        W->>A: POST /api/v1/auth/login/verify
        A->>D: Check code, store used step, insert session
        A-->>W: 200 + Set-Cookie
        W->>A: GET /api/v1/auth/notices (the security notice, if any)
    end

    Note over W,A: Every later request
    W->>P: Request with cookie
    A->>D: Look up session by token hash
    alt Missing, expired, idle too long, or user inactive
        A-->>W: 401, web app shows sign-in
    else Valid
        A->>A: Permission guard, step-up check, then handler
        A-->>W: Response shaped for this user
    end
```

## 3. Authorization

### 3.1 Permission model

Permissions are a fixed list defined in code and stored per user in `user_permissions`. A role is a starting set, not a second mechanism.

| Permission | Allows |
|---|---|
| `sales.create` | Create a sale; create and edit customers; view inventory with the staff view; view own sales and invoices; read the brand, model and variant names needed by the sale form |
| `purchase.create` | Enter a purchase using existing suppliers and existing variants; view **own** purchase history; view the product catalog |
| `catalog.manage` | Create and edit brands, models and variants; create and edit suppliers, including inline during a purchase; upload product images |
| `inventory.adjust` | Quarantine, release, write off, recover; stock verification; adjustment history; supplier returns; same-day void of a purchase or supplier return; correcting a phone's details; changing target prices |
| `sales.refund` | Customer return, exchange, sale cancellation, same-day void of a return; approve a below-limit sale |
| `cost.view` | See acquisition cost, supplier, purchase link, internal notes, profit, stock value, payments; see all sales and all purchases, not only own; see every device status; export sales, customers, suppliers and purchases |
| `reports.view` | Dashboard, the Owner review list and all reports with their exports |
| `settings.manage` | Business settings, invoice numbering, inventory thresholds, staff price limit, audit history; upload the logo |
| `users.manage` | Create and edit users, reset passwords and authenticators, release paused accounts |

Rules:

- **Owner implies every permission.** The check is "role is Owner, or the permission is present".
- **V1 staff** always have `sales.create` and may additionally have `purchase.create`. The v1 user form exposes exactly one switch, "Allow purchase entry", as the demo does. The v1 API rejects any attempt to grant staff anything else.
- The other permissions exist so that a future "manager" account needs data, not code. Before any staff account is given a third permission, the field matrix (§3.3) and the sort and filter rules (§3.5) are re-tested for that combination.

**Role-only actions (SEC-12).** These are checked by `role = owner`, not by a permission, and can never be delegated: changing a customer's active status; customer redaction; imports, the undoing of an import and the correction of an opening-stock phone's cost or supplier; outage sales; backdating a purchase, return, supplier return or stock action; reading import files; managing one's own second factor. Everything else is checked by permission. No other document may say "Owner only" for an action that is not on this list.

### 3.2 Role × action matrix

Y = allowed, — = not allowed (the API answers 403; the web app hides the control). "Staff+P" is staff with `purchase.create`. ⚿ = step-up required (§2.6).

| Module | Action | Owner | Staff | Staff+P | Checked by |
|---|---|---|---|---|---|
| Account | Sign in, sign out, change own password, list and end own sessions | Y | Y | Y | signed in |
| Account | Enrol, verify and regenerate own second factor | Y | — | — | role |
| Lookups | Business name, suggestion lists, today's business date | Y | Y | Y | signed in |
| Files | View logo and product images | Y | Y | Y | signed in |
| Files | Download import source files and error reports ⚿ | Y | — | — | role |
| Files | Upload logo / product image | Y | — | — | `settings.manage` / `catalog.manage` |
| Dashboard | Cards, chart, lists, Owner review list | Y | — | — | `reports.view` |
| Suppliers | List, profile, payment history | Y | — | — | `cost.view` |
| Suppliers | Export ⚿ | Y | — | — | `cost.view` |
| Suppliers | Create, edit, deactivate | Y | — | — | `catalog.manage` |
| Suppliers | Pick an existing active supplier in purchase entry (name, mobile, address only) | Y | — | Y | `purchase.create` |
| Products | View brand, model and variant names (sale form) | Y | Y | Y | `sales.create` |
| Products | Products screen: models, brands, variants, model detail | Y | — | Y | `purchase.create` |
| Products | Create, edit, deactivate brand, model, variant | Y | — | — | `catalog.manage` |
| Products | Available stock value on a model | Y | — | — | `cost.view` |
| Inventory | Stock overview, All devices, device page, IMEI search, sellable lookup | Y | Y | Y | `sales.create` |
| Inventory | Export device list ⚿ | Y | — | — | `cost.view` |
| Inventory | IMEI check for the purchase scan field | Y | — | Y | `purchase.create` |
| Inventory | Stock verification, adjustment history | Y | — | — | `inventory.adjust` |
| Inventory | Quarantine, release, write off, recover ⚿ | Y | — | — | `inventory.adjust` |
| Inventory | Return device to supplier ⚿ | Y | — | — | `inventory.adjust` |
| Inventory | Void a purchase or a supplier return the same day; correct a phone's IMEI or variant; change target prices ⚿ | Y | — | — | `inventory.adjust` |
| Purchases | History and detail | All | — | **Own only**, no per-device cost of others, no payments list | `purchase.create`; row rule 3.4; fields by `cost.view` |
| Purchases | New purchase with existing supplier and variants | Y | — | Y | `purchase.create` |
| Purchases | New purchase creating supplier, brand, model or variant inline | Y | — | — | `catalog.manage` |
| Purchases | Export ⚿ | Y | — | — | `cost.view` |
| Customers | List, overview, create, edit | Y | Y | Y | `sales.create` |
| Customers | Export list ⚿ (SEC-15) | Y | — | — | `cost.view` |
| Customers | Change active status | Y | — | — | role |
| Customers | Redact ⚿ | Y | — | — | role |
| Customers | Sales tab | All sales | Own sales | Own sales | row rule 3.4 |
| Customers | Payments tab, net sales across all staff | Y | — | — | `cost.view` |
| Sales | New sale within the staff price limit | Y | Y | Y | `sales.create` |
| Sales | New sale below the staff price limit | Y | With an Owner's approval | With an Owner's approval | `sales.refund` on the approver |
| Sales | Outage sale ⚿ | Y | — | — | role |
| Sales | History, detail, invoice, PDF, print | All | Own only | Own only | row rule 3.4 |
| Sales | Export sales list ⚿ | Y | — | — | `cost.view` |
| Sales | Customer return, exchange, cancellation, void of a return ⚿ | Y | — | — | `sales.refund` |
| Payments | Payment history | Y | — | — | `cost.view` |
| Reports | All six reports | Y | — | — | `reports.view` |
| Reports | Print, Excel, CSV ⚿ | Y | — | — | `reports.view` |
| Imports | Dry run, import, history ⚿ | Y | — | — | role |
| Settings | Business, invoicing, inventory, staff price limit ⚿ | Y | — | — | `settings.manage` |
| Settings | Users: create, edit, reset password or authenticator, release ⚿ | Y | — | — | `users.manage` |
| Settings | Audit history; export ⚿ | Y | — | — | `settings.manage` |

The demo's "Reset workspace" and "Switch account" do not exist in production.

This matrix is the source for the generated test "every route × every role" (T-21). Every endpoint in document 07 §2 maps to exactly one row; a route with no row fails the build.

### 3.3 Field-level visibility matrix

Fields marked "hidden" are **absent from the API response**, not merely unrendered.

| Data | Owner (`cost.view`) | Staff | Staff+P |
|---|---|---|---|
| Device acquisition cost | Shown | Hidden | Hidden on device and inventory views (see note 1) |
| Device supplier, purchase link, opening-stock batch | Shown | Hidden | Hidden on device and inventory views |
| Device internal notes | Shown | Hidden | Hidden |
| Device target price | Shown | Shown | Shown |
| Device timeline events | All | Events without supplier or purchase references | Same as staff |
| Device linked sales | All, with gross profit | Own sales only, no profit | Same as staff |
| Device statuses In Stock, Sold, Quarantined | Shown | Shown | Shown |
| Device statuses Returned to Supplier, Written Off, Voided | Shown | Never listed; direct lookup and scan return "not found" (see note 2) | Same as staff |
| Inventory stock value, supplier breakdown, supplier filter | Shown | Hidden | Hidden |
| Purchases entered by the user: totals, bill number, supplier name, rates | Shown | No access | Shown (note 1) |
| Purchases entered by others | Shown | No access | **Hidden entirely** (SEC-02) |
| Purchase payments | Shown | No access | Hidden |
| Sale line cost snapshot, adjusted gross profit | Shown | Hidden | Hidden |
| Sale refunds and return records on own sales | Shown | Shown (amount and date) | Same |
| Other staff's sales | Shown | Hidden | Hidden |
| Customer name, mobile, address, email, notes | Shown | Shown, all customers, on screen only | Shown, on screen only |
| Customer payments, net sales across all staff | Shown | Hidden | Hidden |
| Reports, dashboard figures, Owner review list | Shown | No access | No access |
| Exports of any kind | All | **None** | **None** |
| Import files and error reports | Shown | No access | No access |
| Audit history, security notices | Shown | No access | No access |
| Users, permissions, settings | Shown | No access (business name and suggestion lists are readable because forms need them) | Same |

Notes:

1. **Purchase-entry exception (BR-AUTH-04).** Staff with `purchase.create` choose a supplier from a lookup that returns the name, mobile and address of active suppliers, type the purchase rates themselves and see the totals of the purchases **they entered**. So they know who supplies the shop and what the phones on their own purchases cost. This is inherent in letting someone enter purchases, and the Owner accepts it for each person by ticking "Allow purchase entry". They see nothing of purchases entered by anyone else.
2. The demo only removes these two statuses from the staff filter list; a staff user can still open such a device through the IMEI search. Production closes that gap.

### 3.4 Row-level rules

- **Sales.** A user without `cost.view` sees only sales where `sales.sold_by` is their own user ID. This applies to the sales list, sale detail, invoice, invoice PDF data, a customer's Sales tab and a device's linked sales.
- **Purchases (SEC-02).** A user without `cost.view` sees only purchases where `purchases.created_by` is their own user ID. This applies to purchase history, purchase detail and the purchase reference on a device.
- Requesting another person's sale or purchase returns **404**, not 403, so numbers cannot be probed.
- Customers and In Stock devices are visible to all signed-in users.

### 3.5 Server enforcement

The browser is treated as untrusted. Hiding a menu item is a convenience; the layers below are the control.

| Layer | What it does | Where |
|---|---|---|
| 1. Session guard | Global. Rejects any request without a valid session (401). Only sign-in and the liveness check are exempt | `iam` module |
| 2. Permission guard | Every controller method declares the permission or role it needs with a decorator (`@RequiresAny(…)` for the one route two permissions share, the image upload; the service then asks for the one that fits the purpose). A method with no declaration is denied by default and fails a start-up check (built: document 08 §6.3) | `iam` module, all controllers |
| 3. Step-up guard | Methods marked ⚿ require a recent step-up | `iam` module |
| 4. Query scoping | Repositories take the current user as a required argument and add `sold_by = :me`, `created_by = :me` and status restrictions in SQL. There is no "fetch then filter" | `sales`, `purchasing`, `inventory`, `parties` |
| 5. Response shaping | Each resource has one response schema per permission view (for example `DeviceOwnerView`, `DeviceStaffView`). Restricted columns are not selected from the database at all | all modules, schemas in `packages/contracts` |
| 6. Sorting, filtering and totals (SEC-07) | Each view has its own allow-list of sort and filter keys. A key that exists only in a wider view is rejected with the same error as an unknown key, so its existence is not revealed. The `summary` block of a list is computed from the same view | all list endpoints |
| 7. Command checks | Service methods re-check conditional rules that a route guard cannot express: inline creation needs `catalog.manage`; backdating needs Owner; a below-limit price needs a valid approval | `purchasing`, `parties`, `sales`, `inventory` |
| 8. Exports | CSV and Excel are generated on the server through the same scoped queries and views, so an export can never contain more than the screen | `reporting` |

Consequences for the web app: it receives the user's permissions from `GET /api/v1/auth/me` and uses them only to decide what to render. Removing a check in the browser reveals an empty control, never data.

### 3.6 Staff price limit and Owner approval (SEC-14)

Staff type the selling price. Without a limit, a staff member can record a sale far below what the customer paid and keep the difference.

| Rule | Detail |
|---|---|
| Setting | "Staff may sell up to N% below target price", 0 to 100, set by the Owner. Default 0: staff may not go below target without approval |
| Check | For each phone on a staff sale: price after its share of the discount must be at least target price × (1 − N/100). Owners are exempt |
| Below the limit | The API answers `PRICE_BELOW_LIMIT` naming the phones. Nothing is saved |
| Approval | An Owner comes to the screen and enters their login, password and authenticator code in an approval dialog. The API issues an approval bound to that exact sale (hash of customer, phones, prices and discount), valid 5 minutes, usable once. Only the authenticator code is accepted, not a backup code. The staff member confirms again with the approval attached, and the approver must still be active and hold `sales.refund` at that moment |
| Record | The sale stores who approved it. The approval and the sale are audited, and the sale appears in the Owner review list |
| What an approval is not | It does not sign the Owner in on that computer and grants nothing but that one sale |

Related controls against misrecording:

- The **invoice preview** carries a full-page "NOT SAVED · NOT A RECEIPT" watermark and cannot be printed or saved as PDF, so it cannot be handed to a customer in place of a real invoice.
- The **Owner review list** on the Dashboard shows, for the chosen period: sales below target price, every discount, every approval, purchases entered by staff, outage sales, returns with a retained fee, write-offs, and returns restocked without inspection.

## 4. Transport and deployment boundary

- The web app and the API are served from **one origin**. The reverse proxy routes `/api/*` to the API and everything else to the web app. There is no CORS configuration because no cross-origin access is permitted.
- HTTPS only. HTTP redirects to HTTPS. TLS 1.2 or later with an automatically renewed certificate. HSTS enabled.
- The API container and PostgreSQL are not reachable from the internet; only the proxy is. Database connections use TLS with certificate verification (`sslmode=verify-full`).
- **Cross-site requests (SEC-20):**
  - The session cookie is `SameSite=Strict`, so it is not sent on any request that starts from another site, including a followed link.
  - Every non-GET request must carry an `Origin` header equal to the site origin, otherwise 403. This includes sign-in.
  - Every download (exports, files, invoice data) must carry `Sec-Fetch-Site: same-origin`, otherwise 403. GET requests never change business data; the only thing a GET writes is an export's audit entry.
  - JSON is the only accepted request content type, plus multipart on the upload and import endpoints, and the two content types browsers use for policy-violation reports (`application/reports+json`, `application/csp-report`) on the report endpoint only.
- **Headers:**

| Header | Value | Set by |
|---|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; report-to csp` | The web app's middleware, because the nonce is per request. Pages are therefore rendered per request, not served from a static cache |
| `Reporting-Endpoints` | `csp="/api/v1/csp-reports"` | Web app |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | Proxy |
| `X-Content-Type-Options` | `nosniff` | Proxy |
| `Referrer-Policy` | `same-origin` | Proxy |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | Proxy |
| `Cache-Control` on `/api/*` | `no-store`. One exception: logo and product images are `private, max-age=31536000, immutable`, because they are named by content hash and hold no confidential data | API |
| `Content-Security-Policy` on `/api/*` | `default-src 'none'; frame-ancestors 'none'`, with `X-Frame-Options: DENY` and `X-Content-Type-Options: nosniff`: the API sends data, never a page | API (`helmet`), as a second line behind the proxy |

- **Rate limits beyond sign-in (SEC-06).** Counted per user in the API process and answered with `429`. There is one API instance, so nothing is shared; a restart resets these counts, which is acceptable for limits of this kind. Only sign-in throttling (§2.5) is stored in the database, because it must survive a restart:

| Endpoint group | Limit per user |
|---|---|
| IMEI search, sellable lookup, IMEI check | 120 per minute |
| List and detail reads | 600 per minute |
| Exports | 10 per 10 minutes; 100,000 rows per export. Built (document 08 §7): one count for each user across every export |
| Imports | Dry runs 60 per hour; real imports 10 per hour (a stock file is usually corrected through many dry runs on cutover night) |
| Approvals requested | 10 per 10 minutes |
| Policy-violation reports (unauthenticated) | 60 per minute per address; body at most 8 KB. Built (document 08 §6.2e): an address over the limit is refused for the next minute; at most 10 violations are stored from one request; of a report only the directive, the blocked address and the source without their query, the page's path, the line and the disposition are kept |

### Trust boundaries

```mermaid
flowchart LR
    subgraph Untrusted["Untrusted: shop devices and internet"]
        B["Browser<br/>Next.js web app"]
        X["Anyone on the internet"]
    end
    subgraph Edge["Boundary 1: TLS, headers, one trusted hop"]
        P["Reverse proxy"]
    end
    subgraph Private["Private network"]
        W["Web container<br/>serves pages, holds no data"]
        A["API container<br/>session, permission and step-up guards,<br/>query scoping, response shaping, throttling"]
        subgraph Data["Boundary 2: data"]
            D[("PostgreSQL cluster<br/>app role: least privilege")]
            S[("Object storage<br/>images, import files")]
        end
    end
    subgraph Offsite["Boundary 3: separate account"]
        K[("Backups encrypted to a public key<br/>+ daily audit digest")]
    end
    X -.->|throttled| P
    B -->|HTTPS, session cookie| P
    P -->|pages| W
    P -->|"/api"| A
    A -->|"SQL over TLS"| D
    A -->|signed requests| S
    D -->|nightly dump + PITR| K
```

## 5. Input validation and output encoding

| Area | Control |
|---|---|
| Request validation | Every body, query and path parameter is parsed by a Zod schema from `packages/contracts` at the controller boundary. Unknown fields are rejected. The same schemas drive the web forms |
| Bounds (SEC-25) | Money: at most ৳1,00,00,000 (1 crore) per field, so no total can exceed what a JSON number holds exactly. Search text: 100 characters, with `%` and `_` treated as literal characters. Page: at most 1,000. Invoice prefix: 10 characters. Free text: the lengths in the SRS field tables |
| Business validation | Mobile number format, IMEI Luhn check, money, dates: all re-validated on the server by `packages/domain`, whatever the browser did |
| SQL | Parameterised queries only, through Drizzle. No string-built SQL (lint-enforced). Sort and filter keys come from the per-view allow-lists of §3.5 and are mapped to column names in code, never passed through |
| HTML | React escapes output. `dangerouslySetInnerHTML` is banned by a lint rule. Warranty and terms text are plain text |
| CSV and Excel output | Cells beginning with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with `'`, and quotes are doubled. Applied on the server |
| PDF | The invoice PDF is drawn from the invoice JSON as text, never from HTML |
| Image uploads (SEC-26) | Logo and product images only. PNG, JPEG or WebP, 2 MB maximum, at most 4,096 × 4,096 pixels, single frame. Type is detected from content. Every image is decoded and re-encoded on the server, stored under a content-hash name, and served with a fixed content type and `nosniff`. SVG is not accepted. Built (document 08 §5, "Files as built"): a logo is also scaled down to at most 1,024 pixels on a side, and the name of the uploaded file is used nowhere |
| Import files (SEC-03, SEC-26) | CSV or XLSX, 5 MB, 5,000 rows, 20 columns, 1,000 characters per cell, 50 MB decompressed, first sheet only, external entities and document type definitions disabled. Stored with purpose `import_source`, readable by Owners only, deleted 30 days after a successful import. The uploaded file name is recorded for display but never used in a path or a response header; downloads use a generated name |
| Errors | Problem responses carry a stable code and a user-facing message. Stack traces, SQL and internal IDs of other users' records are never returned |

## 6. Idempotency and replay

- Every state-changing POST requires an `Idempotency-Key` header: a UUID the web app generates when the form (or the invoice preview) opens.
- The key is reserved in `idempotency_keys` as the **first statement of the transaction** that makes the change, and the response is stored on it at the end of that transaction (ADR-0007).
- The stored request hash covers the method, the resolved path including IDs, the query string and the body (for uploads, the hash of the file) (SEC-28). Same key and same hash: the stored response is returned. Same key, different hash: 422. Keys belong to the user who sent them.
- At most 3 requests per user may wait on the same key at once; more get `429`.
- Keys are kept 30 days. Stored responses contain what that user was allowed to see, including customer details on invoices; they are covered by the retention table in §8.
- Edits to master data require `If-Match` with the record's `version`; a stale version returns 412.
- Double sale of a device is prevented in the database (row lock plus unique constraints), not by idempotency alone.
- A captured session cookie cannot be replayed after logout, timeout or deactivation because the session row is gone.

## 7. Audit and security events

There are two stores, because they have different lifetimes.

**`audit_log`: permanent, for things a signed-in person did.** Written in the same transaction as the change it describes. If the audit row cannot be written, the change is rolled back.

| Event group | Events | Before / after stored |
|---|---|---|
| Authentication | Sign-in success, sign-out, step-up, second-factor enrolment, backup codes regenerated | No |
| Accounts | User created, edited, deactivated, role or permission changed, password changed, password or authenticator reset, account released, recovery tool used | Yes, never including a password, hash, secret or code |
| Master data | Customer, supplier, brand, model, variant created or edited; customer redacted (field names only) | Yes |
| Settings | Any settings change | Yes |
| Transactions | Purchase, sale, approval of a below-limit sale, outage sale, customer return, exchange, cancellation, supplier return, stock adjustment, import | After only (documents are immutable), with the reason where the workflow requires one |
| Exports and downloads | Each export and each import-file download: which one, filters, row count | No |
| Notices | Security notice acknowledged | No |

**`security_events`: kept 90 days, for things that may come from anyone (SEC-17).** Failed sign-ins, refused attempts, paused accounts, `403` refusals on mutations, policy-violation reports. A failed sign-in stores the login name **only when it matches an existing account**; otherwise it stores only the address and the time, because people sometimes type their password into the login box. Nothing an unauthenticated caller does creates a permanent row.

**What an entry may never hold.** A service leaves passwords, hashes, secrets, tokens and codes out of `before` and `after`. Behind that rule the audit writer refuses any entry in which a key, at any depth, names one (`password`, `passwordHash`, `totp_secret`, `sessionToken`, `backupCodes` and the like): the command fails and nothing is written, so a mistake is found in testing instead of being stored for ever in a table that cannot be edited.

Each audit entry records: timestamp (set by the database, UTC, displayed in Asia/Dhaka), actor, action, entity type and ID, human reference (for example the invoice number), reason, before and after JSON, request ID and IP address.

### How far immutability goes (SEC-09)

| Claim | Mechanism | Limit |
|---|---|---|
| The application cannot change or remove audit entries | Role `bt_app` has `INSERT` and `SELECT` on `audit_log` and nothing else. A trigger rejects `UPDATE`, `DELETE` and `TRUNCATE`. The API refuses to start if it is connected as a superuser or as the table owner, or if it holds `UPDATE` on `audit_log` | — |
| The application cannot backdate an entry | A trigger sets `occurred_at` to the database clock, whatever was sent | The application chooses `actor_id`; a bug could misattribute. Every command test asserts the actor |
| Posted documents cannot be altered by the application | `bt_app` has no `UPDATE` or `DELETE` on payments, allocations, device events, purchases and their lines, returns, cancellations, adjustments and IMEIs. Where a status must change (`sales`, `sale_lines`, `devices`), the grant is for those columns only | See document 06 §8 for the full grant table |
| Tampering by someone with the schema-owner credential is detectable | Every day the worker writes a digest of the previous day's audit entries (count and SHA-256 over the rows in a fixed form, document 06 §4.9) to the add-only backup bucket. A monthly comparison made away from the server, against the first stored version of each digest (document 11 §5.4), shows whether any day's entries changed | It detects; it does not prevent. The developer holds that credential at every release |

There is no API to edit or delete audit entries and no "Reset workspace" in production. Non-production data resets are a script that refuses to run when `NODE_ENV` is `production` and when the database name is the production one; this is a guard, not a separate tool. Audit entries are retained for the life of the system and are included in backups. Only `settings.manage` can read and export the audit history.

## 8. Personal data and data protection

| Data | Where | Protection |
|---|---|---|
| Customer name, mobile, address, email, notes | `customers`, snapshot on `sales` | Signed-in users on screen; export by the Owner only; TLS in transit; encrypted storage and backups |
| Supplier name, contact person, mobile, address | `suppliers`, snapshot on `purchases` | `cost.view`, or name, mobile and address only for `purchase.create` |
| User login names, password hashes, second-factor secrets, session metadata | `users`, `user_totp`, `sessions` | Never leave the database; secrets encrypted |
| IP addresses | `sessions`, `audit_log`, `security_events`, `login_attempts` | `settings.manage` only |

Rules:

- **Minimisation:** only the fields in the confirmed forms are collected. No national ID, date of birth or card numbers. Every payment is Cash (C-23): the system stores no bank, wallet or card details and never talks to a payment provider.
- **Who else receives data (SEC-16):** the hosting provider, the database provider, the storage providers, and the error-tracking service. Error tracking runs on the API only, never in the browser, and is configured to send no request bodies, cookies, headers or query strings.
- **Logs:** application and proxy logs record the route pattern (for example `GET /api/v1/customers`), IDs and codes. Query strings are stripped at the proxy, because search text contains names and mobile numbers. No request bodies.
- **Where data is stored:** on servers outside Bangladesh if the chosen provider's region is abroad. Whether that, and keeping invoices permanently, meets the client's legal obligations **has not been checked** and is an open owner decision (document 14, O-09).
- **Staff devices:** `/api` responses are `no-store`. The web app keeps no business data in `localStorage`; only per-user tab preferences.

### Retention and redaction

The Owner can redact a customer (SRS FR-CUS-005 to 007). What that does and does not reach must be stated honestly:

| Place | Normal retention | After a redaction |
|---|---|---|
| Customer record | Permanent | Address, email and notes cleared; name and mobile kept; inactive |
| Issued invoices (`sales` snapshots) | Permanent | Unchanged: an invoice is a financial record that must stay reprintable |
| Audit history | Permanent | Earlier entries keep the old values. The redaction entry holds field names only |
| Stored idempotent responses | 30 days | Age out |
| Import source files and error reports | 30 days after a successful import; failed attempts 30 days | Age out |
| `security_events`, `login_attempts` | 90 days; failed attempts 24 hours, successful sign-ins 90 days | Hold no customer data. Deleted by the worker's purge jobs (document 08 §9) |
| Application and proxy logs | 90 days | Hold no customer data by design |
| Error-tracking service | 30 days | Holds no customer data by configuration |
| Point-in-time recovery window | 7 days | Ages out. A restore after a redaction must repeat it (document 11) |
| Nightly backups | 30 days | Age out |
| Pre-release snapshots, a failed instance kept for investigation | 7 days; 14 days | Age out |
| CSV and Excel files already exported | Outside the system | The shop must delete its own copies |

The system therefore does not claim to erase a person's data.

### Non-production environments (SEC-13)

- **Staging never holds real customer, supplier or cost data, and never holds production password hashes.** It runs on generated data.
- The import rehearsal with the client's real files and the restore drill run in an **isolated instance** created for that purpose: not reachable from the internet except by the operator, no shared accounts, destroyed when the rehearsal or drill is signed off.
- If real data must ever be copied to a non-production database, it is masked **before** anyone else can reach it. One masking list: customer and supplier names, mobiles, addresses, emails and notes replaced; every password hash replaced with an unusable value; second-factor secrets, sessions, security events and audit `before`/`after` values removed.

## 9. Secrets

| Secret | Used by | Rotation |
|---|---|---|
| `DATABASE_URL` (application role) | API, worker | Yearly; when anyone with access leaves; after any suspected leak |
| `DATABASE_MIGRATION_URL` (schema owner) | Release step only. Not present in the running API or worker | Same |
| `SESSION_TOKEN_PEPPER` | API | Same. Signs everyone out and cancels sign-ins waiting for a code. It does not affect passwords, authenticators or backup codes |
| `TOTP_ENCRYPTION_KEY` | API | Only with a planned re-encryption of stored secrets, or after a leak (Owners then re-enrol and receive new backup codes, which are hashed under a key derived from this one) |
| Object-storage keys | API, worker | Same as database |
| Backup bucket key (add-only) | Worker | Same |
| `BACKUP_PUBLIC_KEY` | Worker | Not secret. The matching **private key is never on the server**: the client and the developer each hold a copy offline (SEC-21) |
| Error-tracking key, alert address | API, worker | When the service account changes |
| Bootstrap Owner password | First deploy only | Single use, then removed |

- Supplied from the hosting provider's secret store. Never committed; `.env*` stays ignored, a secret scanner runs in CI, and GitHub push protection is on.
- Separate credentials per environment.
- Secrets are never logged and never sent to the browser. Nothing secret is placed in a `NEXT_PUBLIC_` variable.
- **Production secrets and real client files never enter the repository working tree or an AI assistant session** (SEC-05). The developer's AI tooling works on code and documents only.

## 10. Repository, dependencies and supply chain

**The repository is public (decision D-23).** Therefore, never commit:

- real client data of any kind (stock files, customer lists, invoices, screenshots with real data);
- production or staging hostnames, addresses, account names or console details;
- incident details, or the contents of the private operations notebook;
- anything from the hosting, database or storage providers' consoles.

Those live in a private operations notebook kept outside the repository by the developer, with a copy for the client.

| Control | State |
|---|---|
| Lockfile committed; CI installs with a frozen lockfile | In place |
| Exact dependency versions; a release must be 7 days old before it can be installed; dependency install scripts allowed only by name | In place (`pnpm-workspace.yaml`) |
| Dependency audit, secret scan and static analysis on every pull request and weekly | In place (`security.yml`) |
| GitHub Actions pinned by commit hash | In place |
| Weekly update pull requests, never merged automatically | In place (Dependabot) |
| A new runtime dependency needs a stated reason | Pull request template |
| Branch protection on `v2`: pull request and passing checks; **zero** required approvals while there is one developer | To be switched on by the owner (document 16 §12.1) |
| Second look at security-critical changes (SEC-10) | Any pull request that touches sign-in, guards, response views, grants or migrations records a pass against §12 in its description, done as a separate sitting from writing the code. This is weaker than a second person and is not described as a review by one |
| External security test | Before go-live (milestone M7), by someone other than the developer |
| Container images | Pinned, minimal base, non-root user, rebuilt monthly; image scanning from the first production image |
| Deploy (SEC-19) | The server pulls the release; GitHub holds no credential that can log in to it. See document 11 §4 |

## 11. Threat model

STRIDE categories: **S**poofing, **T**ampering, **R**epudiation, **I**nformation disclosure, **D**enial of service, **E**levation of privilege.

| # | Type | Threat | Asset | Mitigation | Verified by |
|---|---|---|---|---|---|
| T-01 | S | Password guessing or reuse of leaked passwords | Accounts | argon2id, throttling, generic error, blocklist; second factor for Owners | TC-AUTH-02, 13, 15 |
| T-02 | S | Stolen session cookie | Session | `HttpOnly`, `Secure`, `SameSite=Strict`, `__Host-`, short Owner timeouts, step-up for sensitive actions, revocation, CSP | TC-AUTH-14, 16, 17 |
| T-03 | S | Former staff member keeps using the system | Accounts | Deactivation deletes sessions and blocks sign-in at once | TC-AUTH-03 |
| T-04 | T | Editing prices, costs or stock from browser tools | Stock and money records | All rules on the server; totals recomputed server-side; documents immutable at the database | TC-SAL-03, TC-AUD-06 |
| T-05 | T | Cross-site request forgery, including forced downloads | Any mutation; exports | `SameSite=Strict`, Origin check on every non-GET, `Sec-Fetch-Site` on downloads | TC-AUTH-12, 18 |
| T-06 | T | SQL injection through search, sort or filters | Database | Parameterised queries, per-view allow-lists, bounded and escaped search text | TC-X-25 |
| T-07 | T | Same phone sold twice by two tills | Stock integrity | Row lock, unique IMEI table, partial unique index | TC-SAL-10 |
| T-08 | T | Duplicate sale or refund from a retry or double click | Money records | Idempotency key reserved first in the transaction | TC-X-18 to 23 |
| T-09 | R | A user denies making a sale, refund or write-off | Accountability | Named accounts, step-up before sensitive actions, audit with actor, database time, IP and reason | TC-AUD-01 |
| T-10 | R | History is altered | Audit trail | By the application: impossible (grants, trigger, start-up check). By the developer or anyone with the schema-owner credential: **possible**, and detectable through the off-server daily digest | TC-AUD-03, 06, 07 |
| T-11 | I | Staff read cost, supplier or profit from responses, ordering or totals | Commercial data | Separate views, columns not selected, per-view sort and filter lists | TC-AUTH-08, 19 |
| T-12 | I | Staff open another person's invoice or purchase | Sales and purchase data | Query scoping, 404 on foreign records | TC-AUTH-09, TC-PUR-22 |
| T-13 | I | Staff reach Owner-only screens by typing the URL | All Owner data | Server guards; the page shell alone holds no data | TC-AUTH-10 |
| T-14 | I | Customer list taken by staff | Customer data | No exports for staff; lists are paged and rate limited | TC-CUS-08 |
| T-15 | I | Malicious spreadsheet formula in a name | Whoever opens the export | Formula-prefix escaping on every text cell | TC-RPT-06 |
| T-16 | I | Backup, database copy or server stolen | All data | Backups encrypted to a key that is not on the server; encrypted storage; no real data outside production | TC-X-10, go-live checklist |
| T-17 | I | Stored script injection through names, notes or terms | Other users' sessions | React escaping, lint ban, CSP with reporting, PDF drawn as text | TC-X-26 |
| T-18 | I | Malicious upload (image or import file) | Server and viewers | Content detection, re-encoding, pixel and size limits, parser limits, purpose-based access | TC-MIG-08, TC-SET-08 |
| T-19 | I | Import files or error reports fetched by staff | Costs, suppliers, customers | `files.purpose`; Owner only; deleted after 30 days | TC-MIG-09 |
| T-20 | D | Sign-in abused to shut the Owner out | Owner access | No account lockout; per-address refusal only; Owner account delayed, never refused; two Owners; recovery tool | TC-AUTH-15 |
| T-21 | D | Request flooding, very large payloads, hashing exhaustion | Availability | Per-user and per-address limits in the database, body and row caps, hashing concurrency cap | TC-AUTH-20, TC-X-09 |
| T-22 | E | Staff call an Owner-only endpoint directly | Every restricted action | Deny-by-default guard, start-up check, complete matrix | TC-AUTH-07 |
| T-23 | E | Staff grant themselves permissions or create an Owner | Accounts | `users.manage` and step-up required; staff limited to two permissions; last-Owner rule | TC-AUTH-05, 11 |
| T-24 | E | Staff with purchase entry create fake suppliers or products | Catalog and supplier records | Inline creation needs `catalog.manage`; staff purchases listed in the Owner review | TC-PUR-11 |
| T-25 | T | Staff record a lower price than the customer paid | Cash | Staff price limit, Owner approval bound to the sale, watermark on preview, Owner review list | TC-SAL-26 to 28 |
| T-26 | S | An open Owner session at the counter is used by someone else | Everything | 30-minute idle timeout, step-up for sensitive actions | TC-AUTH-16, 17 |
| T-27 | E | Compromised dependency, CI action or deploy path | Server | Lockfile, release-age delay, audit, pinned actions, pull-based deploy, non-root containers | CI configuration; TC-X-27 |
| T-28 | I | Hosting, database or GitHub account taken over | Everything | Named holders, multi-factor sign-in on every account, provider audit logs, quarterly access review (document 11 §13) | Go-live checklist |
| T-29 | D | A staff member types wrong passwords into the approval dialog to shut the Owner out | The Owner's access | Failed approvals are counted against the seller, never toward the Owner's refusal; the seller is blocked after three and the Owner is told | TC-AUTH-25 |

## 12. Security test checklist

Run before first release and at every release that touches `iam`, guards, views, grants or migrations. Results are recorded with the release.

Authentication and sessions
- [ ] Unknown user, wrong password, wrong code, inactive, paused and refused attempts return byte-identical responses.
- [ ] Five failures from one address refuse that address only; the Owner still signs in from another address with the right password and code.
- [ ] Thirty failures across addresses pause a staff account and only delay the Owner.
- [ ] An Owner cannot finish sign-in without a valid code; a code cannot be used twice; a backup code works once.
- [ ] Cookie has `HttpOnly`, `Secure`, `SameSite=Strict`, `__Host-` prefix and no `Domain`, whatever the environment variables say.
- [ ] Owner session ends after 30 idle minutes and after 12 hours; staff after 2 idle hours and 7 days.
- [ ] Every ⚿ action returns `STEP_UP_REQUIRED` without a step-up in the last 10 minutes.
- [ ] Deactivation, password or authenticator reset and permission change end existing sessions immediately.
- [ ] The bootstrap command refuses to run when any user exists; the recovery tool audits its operator and raises a notice.
- [ ] The last active Owner cannot be deactivated or demoted.

Authorization
- [ ] Every route called with no session returns 401.
- [ ] Every route × every role matches the matrix in 3.2 (generated; a route without a row fails).
- [ ] Staff responses contain none of: cost, supplier, purchase reference, internal notes, profit, payments; and sorting or filtering by any of them is rejected like an unknown key.
- [ ] Staff cannot fetch another user's sale, invoice or purchase (404), a device in a hidden status, any export, or any import file.
- [ ] Staff+P cannot create a supplier, brand, model or variant inline in a purchase.
- [ ] A staff sale below the limit is refused; an approval works once, only for the exact sale, and only for 5 minutes.

Integrity
- [ ] Tampered totals, amounts above the bound, a discount at or above the subtotal, future dates and invalid IMEIs are rejected.
- [ ] Parallel sale of one device: exactly one succeeds.
- [ ] Idempotency: the six scenarios of document 10 pass.
- [ ] Stale `If-Match` on master data: 412.

Web
- [ ] A mutation with a foreign or missing `Origin` returns 403; a download without `Sec-Fetch-Site: same-origin` returns 403.
- [ ] All headers in section 4 are present; the reporting endpoint receives no violations on any screen.
- [ ] Script payloads in every free-text field render as text on screens, invoices and PDFs.
- [ ] Formula payloads are neutralised in every export.
- [ ] Oversized, over-dimension, mistyped and SVG uploads are rejected; malformed and oversized import files are rejected without exhausting memory.

Audit and data
- [ ] Every command writes an audit entry with the right actor and (where required) reason, in the same transaction.
- [ ] Connected as `bt_app`: `UPDATE`, `DELETE` and `TRUNCATE` on `audit_log` fail; `UPDATE` and `DELETE` on posted documents fail; a supplied `occurred_at` is overwritten.
- [ ] The API refuses to start as a superuser or table owner.
- [ ] The nightly audit digest is written, and a changed audit row is detected by the comparison.
- [ ] Logs and the error tracker contain no passwords, tokens, codes, names, mobiles, addresses or query strings.
- [ ] A backup restores successfully and cannot be decrypted with anything present on the server.
- [ ] No secrets in the repository (scanner clean, push protection on) and none in browser bundles.
- [ ] Staging holds no real data and no production password hash.
