# Security review of the design, 2026-11-30

**Scope.** The specification and the repository configuration on branch `docs/review-improvements`. No application code exists, so nothing here was tested against a running system: a finding is a weakness in what the documents tell the developer to build, and "Fixed" means the documents and configuration now specify the right thing, with a named test, not that the control exists.

**How it was done.** Two passes: the author's read of document 09 against the rest of the design, and an independent review of documents 03, 06, 07, 08, 09, 11, 16, six ADRs and the real configuration files. Their findings are merged.

**Result.** No Critical finding. 7 High, 17 Medium, 7 Low. The core of the security design held up (section B).

Types: **HOLE** the design as written permitted the bad outcome; **GAP** not specified; **CONTRA** documents disagreed; **CONFIG** the repository was weaker than the documents claimed.

Status: **Fixed** in the documents or configuration; **Accepted** by a recorded owner decision; **Owner** needs an action only the owner can take; **Backlog** deferred with a trigger (section C).

## A. Findings

### High

| ID | Type | Finding | How it goes wrong | Fix | Where | Status |
|---|---|---|---|---|---|---|
| SEC-00 | CONFIG | The GitHub repository is public | The client's name and business rules, the whole security design, this list of weaknesses and later the source code are readable by anyone looking for a way in | Owner decided to keep it public. Rules for what may never be committed; ignore rules for data and key files; push protection requested | 09 §10; 14 D-23; 16 §7; `CLAUDE.md`; `SECURITY.md`; `.gitignore` | Accepted (D-23); Owner (O-11) |
| SEC-01 | HOLE, CONTRA | Anyone who knows the Owner's login name could keep the only Owner locked out | Five wrong passwords locked the account for 15 minutes; the per-address limit (20) was higher, so the lock came first; the correct password was refused while locked; only an Owner could unlock. The threat table claimed the opposite | No account lockout. Throttling per account and address, per address, and per account; an Owner is slowed, never refused. Two Owners at go-live. Counters in a table | 09 §2.5; SRS FR-AUTH-012, 021; 06 `login_attempts`; 08 §6.1; TC-AUTH-02, 15 | Fixed |
| SEC-02 | HOLE | Staff with purchase entry could work out device costs | Purchase history, detail and export were not limited to the user's own purchases; total ÷ units gives cost | Row rule: without `cost.view`, own purchases only; no purchase export for staff | 09 §3.3, §3.4; SRS FR-PUR-020; 07 API-PUR-01, 03, 04; TC-PUR-22 | Fixed |
| SEC-03 | HOLE, CONTRA | Any signed-in user could fetch any stored file, and import files were to be stored in the same table | A staff member who learned a file ID could download the opening-stock file (every cost and supplier) or the customer file. The table's type check also made storing those files impossible | `files.purpose`; import files Owner only with step-up, never cached, generated download name, deleted after 30 days | 09 §3.2, §5; 06 `files`; 07 API-SET-07; ADR-0014; TC-MIG-09 | Fixed |
| SEC-04 | GAP | One password guarded the Owner, and a session left at the counter stayed usable for 12 hours | Anyone at that computer could refund, write off, export and create users in the Owner's name; remotely, one guessed password gave everything | Second factor for Owners; 30-minute idle timeout; password re-entry for sensitive actions | 09 §2.3, §2.4, §2.6; ADR-0019; SRS FR-AUTH-014 to 018, FR-GEN-020; TC-AUTH-16, 17, 21 | Fixed |
| SEC-05 | GAP | Nobody was named as holder of the hosting, database, backup, DNS, GitHub and monitoring accounts | One compromised console login deletes the database and its recovery window. Nothing forbade putting production secrets or client files into an AI session | Accounts-and-access table with holders, break-glass, multi-factor and review; explicit rule on secrets and AI tooling | 11 §13; 09 §9; 16 §7; `CLAUDE.md` | Fixed in the documents; Owner (O-10) to name the holders |
| SEC-06 | GAP | Rate limiting had no mechanism, no storage and no rule for the client's address; password hashing could exhaust memory | Taking the proxy's address makes 20 attempts a global outage; trusting a client header lets it be forged; each sign-in uses 19 MiB on a 4 GB server | Counters in PostgreSQL; one trusted proxy hop; at most 4 hashes at once; password length cap; stated limits per endpoint group | 09 §2.2, §2.5, §4; 08 §6.1; TC-AUTH-20 | Fixed |

### Medium

| ID | Type | Finding | Fix | Where | Status |
|---|---|---|---|---|---|
| SEC-07 | GAP | Staff could sort or filter a list by a hidden field and learn it from the order; list totals were not tied to visible columns | One sort and filter allow-list per permission view; hidden keys rejected like unknown ones; totals from the same view | 09 §3.5; SRS FR-GEN-019; 07 §1.1; TC-AUTH-19 | Fixed |
| SEC-08 | CONFIG | CI connected to PostgreSQL as the superuser, so a test of what the application role may not do could never fail | CI creates the three roles and runs as the application role; explicit grant table; start-up check | `ci.yml`; `postgres-init`; 06 §8.1; TC-AUD-06 | Fixed in configuration; first real run is on the pull request |
| SEC-09 | HOLE | Audit immutability was overstated | Database-set timestamp; insert-only grants on posted documents; nightly audit digest off the server; the threat table now says the developer can alter history and that this is detectable, not prevented | 09 §7; 06 §8.1, R-12; ADR-0010; TC-AUD-06, 07 | Fixed |
| SEC-10 | CONTRA | Document 09 said one review before merge; document 16 said zero approvals | 09 corrected; a recorded second pass for security-critical changes; external security test before go-live | 09 §10; 16 §7; PR template; TC-X-28 | Fixed; Owner (O-12) to arrange the test |
| SEC-11 | CONTRA, GAP | The Owner-recovery route was contradicted and unspecified | Recovery tool specified: call-back and phrase, temporary password, authenticator cleared, sessions ended, operator audited, notice to every Owner | 09 §2.1; 08 §6.2c; 11 §9; TC-AUTH-23 | Fixed |
| SEC-12 | CONTRA | Some actions were checked by permission and others by role; three documents disagreed; several endpoints had no matrix row | One role-only list; complete matrix; disagreements fixed | 09 §3.1, §3.2; 07 | Fixed |
| SEC-13 | CONTRA, HOLE | Staging was "never real data", yet the rehearsal and the restore drill put real data and password hashes there | Temporary isolated instance for both, destroyed afterwards; one masking list | 09 §8; 11 §1, §5.3; 12 | Fixed |
| SEC-14 | HOLE | Staff could record any price; the preview could be handed over as an invoice; staff purchases could be invented | Staff price limit with per-sale Owner approval; preview watermark, no print; Owner review list | 09 §3.6; SRS FR-SAL-033 to 036, FR-SAL-011, FR-DSH-008; 06 `sale_approvals`; TC-SAL-26 to 28 | Fixed |
| SEC-15 | HOLE | Any staff member could export the whole customer list | No exports for staff | 09 §3.2, §3.3; SRS FR-CUS-002; TC-CUS-08 | Fixed |
| SEC-16 | HOLE, CONTRA | Search text (names, mobiles) reached logs and the error tracker; browser error tracking contradicted the content-security policy | Route pattern only in logs; query strings stripped; error tracking on the API only, scrubbed, named as a recipient | 09 §8 | Fixed |
| SEC-17 | HOLE | Failed sign-ins stored whatever was typed as the login, for ever; anyone could add permanent audit rows | Typed login stored only when it matches a user; such events go to a table kept 90 days | 09 §7; 06 `security_events`; TC-AUD-08 | Fixed |
| SEC-18 | GAP | Redaction and retention did not cover import files, stored responses, logs, snapshots | Retention table extended; import files deleted after 30 days | 09 §8; 08 §9 | Fixed |
| SEC-19 | GAP | The deploy path and its credentials were unspecified | Pull-based deploy; restricted GitHub environment; migration credential only during release | 11 §4.1; 09 §10 | Fixed |
| SEC-20 | GAP | The content-security policy could not be issued by the proxy as written; a link on another site could trigger an export in the Owner's name | Policy from the web app's middleware; `SameSite=Strict`; same-origin header on downloads; a reporting endpoint | 09 §4; 07 §1, API-SET-08; TC-AUTH-18 | Fixed |
| SEC-21 | GAP | The backup encryption key sat on the server | Backups encrypted to a public key; private key offline with the client and the developer; dump streamed | 09 §9; 11 §3; ADR-0015 | Fixed |
| SEC-22 | GAP | The Owner was never told of security events; no security-incident procedure; no session list | Security notice at sign-in; own-session list and sign-out-everywhere; incident procedure; data handover clause | 09 §2.7; 11 §14; 13 §8.1; TC-AUTH-22 | Fixed |
| SEC-30 | GAP | Whether hosting customer data abroad and keeping it permanently meets Bangladesh requirements was unchecked | Recorded as an owner decision to check. This review does not assert what the law requires | 14 O-09; 09 §8 | Owner (O-09) |

### Low

| ID | Type | Finding | Fix | Status |
|---|---|---|---|---|
| SEC-23 | CONTRA | Session storage and purge described three ways (deleted row, `revoked_at`, three purge intervals); timeouts tunable by environment with no bounds | A session is a row or it is not; hourly purge; timeouts are constants in code | Fixed (09 §2.4; 06; 08 §9; 11 §3; `.env.example`) |
| SEC-24 | CONTRA | Secrets list out of date: "no signing secret" beside a pepper; three different storage statements | One secrets table with rotation rules | Fixed (09 §9) |
| SEC-25 | GAP | No upper bounds on money per field, search length, page depth, prefix length | Bounds stated | Fixed (09 §5; SRS FR-GEN-018; 07) |
| SEC-26 | GAP | No pixel or frame limit for images; no CSV limits; uploaded file name could reach a header | Limits stated; generated download names | Fixed (09 §5; TC-SET-08) |
| SEC-27 | CONFIG | No ignore rules for data and key files; no lint ban on raw HTML; raw-SQL ban covered one spelling; two version ranges were not exact | Ignore rules; lint bans proven on temporary files; exact versions | Fixed (`.gitignore`, `packages/config/eslint`, `package.json`) |
| SEC-28 | GAP | Idempotency hash covered the body only, so the same key and body on another record ID could replay the wrong response | Hash covers method, resolved path, query and body; limit on waiters | Fixed (09 §6; 08 §1.2) |
| SEC-29 | GAP | Temporary passwords never expired; the public health endpoint showed the release commit | 72-hour expiry; health returns `ok` only | Fixed (09 §2.2; 07 §2.11) |

## B. Checked and found sound

These looked risky and are fine as designed. Listed so they are not raised again.

- **Session fixation and theft:** opaque server-side token, fresh at sign-in, `__Host-` cookie, ended on deactivation, reset and permission change.
- **Login enumeration:** identical response and timing on every failure path.
- **Cross-site request forgery on mutations:** Origin equality on every non-GET, JSON-only bodies.
- **Reading another seller's sale:** scoped in SQL, 404 not 403, including the customer's Sales tab and a device's linked sales.
- **Mass assignment and self-promotion:** strict schemas; staff limited to two permissions on the server; last-Owner check under a row lock.
- **Double sale, replay, cross-user keys:** row lock plus partial unique index; key reserved inside the transaction; key scoped to the user.
- **Refund and exchange limits:** value ≤ line amount and ≤ collected, in the service and as database checks; reconciliation R-10 and R-11.
- **Outage sales, "back to stock", write-offs, supplier returns:** Owner only, reason required, audited, bounded, now behind step-up and listed in the Owner review.
- **Invoice number through Settings:** collision check under the counter lock, audited.
- **Redaction as a way to destroy evidence:** invoices, audit history and the customer's name and mobile stay.
- **Server-side request forgery:** no user-supplied URL is ever fetched.
- **Stored script injection, baseline:** React escaping, plain text, PDF drawn as text, no SVG.
- **Spreadsheet bombs:** streaming parser with row, column, cell and decompressed-size limits.
- **The IMEI check endpoint:** returns two booleans; inherent to preventing duplicates.
- **Clock tampering:** the server sets sale dates; the client sends none.
- **Workflows:** pinned actions, read-only token, `pull_request` not `pull_request_target`, no secrets in pull-request jobs, no automatic merging of dependency updates, frozen lockfile, release-age delay, install-script allow-list.

## C. Backlog

Acceptable after version 1. Each has the condition that should trigger doing it.

| Item | Do it when |
|---|---|
| Audit history chained by hash and shipped off the server continuously | A second person gets database access, or a dispute relies on the log |
| Period lock on Owner backdating | An accountant or a filing relies on closed-month figures |
| Check new passwords against known breached passwords | The bundled common-password list proves too small |
| Container image scanning and a software bill of materials | The first production image is built |
| A content-delivery or firewall service in front of the server | Flooding is observed |
| Re-run of the field matrix and the sort and filter tests | Any staff account is granted a third permission |
| Export watermark with user and time | A leaked export has to be traced |
| Database access logging; a narrower read-only role without password hashes or sessions | Anyone besides the developer gets database access |
| Second application server | The 4-hour rebuild risk is no longer accepted |
| Passkeys for Owners | The Owner asks for sign-in without typing codes |
| Second factor for staff | Staff gain any Owner-level permission |

## D. Claims in document 09 that had nothing behind them

Each was either given a mechanism and a test, or reworded.

| Claim | Resolution |
|---|---|
| Password blocklist | Size and source stated; error code and test added |
| "IP rate limit triggers first"; "bootstrap command can reset an Owner" | Both were false; replaced (SEC-01, SEC-11) |
| "Proxy rate limits", "export row caps" | Values and storage stated (09 §4) |
| "Sort and filter columns come from allow-lists" | Defined per view (SEC-07) |
| Audit of exports and refusals | Specified, with refusals moved to `security_events` |
| "A separate tool that cannot connect to production" | Reworded: it is a guard in a script, not a separate tool |
| "Encrypted disk" | Added to the go-live checklist |
| "Restores must mask" | Replaced by: real data never goes to shared staging |
| "One review before merge" | False; corrected (SEC-10) |
| "Deploy credential is scoped" | Deploy path specified (SEC-19) |
| "CSP reports no violations" | Reporting endpoint added |
| Threat-table tests that did not exist | Test cases added in document 10 and cited by ID |

## E. What still needs the owner

| # | Action | Reference |
|---|---|---|
| 1 | Switch on GitHub push protection and branch protection | O-11 |
| 2 | Name the holder and break-glass holder of every account, with multi-factor sign-in | O-10 |
| 3 | Check the legal position on data location and retention with the client | O-09 |
| 4 | Arrange the external security test before go-live | O-12 |
| 5 | Open the pull request, so the changed CI (database roles) runs for the first time | — |
