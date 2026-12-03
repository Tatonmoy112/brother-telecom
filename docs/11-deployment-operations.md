# 11. Deployment and operations

This document describes where the system runs, how a change reaches production, and how the system is kept healthy. Targets come from [04-nfr.md](04-nfr.md); the architecture is in [05-architecture.md](05-architecture.md).

Hosting ownership and budget are open `[ASSUMED Q-21]`: the client owns the hosting, domain and storage accounts, and the baseline is one small server plus a managed database.

## 1. Environments

| Environment | Purpose | Data | Where |
|---|---|---|---|
| Local | Development | Seed data from the test builders | Developer machine: Docker Compose with PostgreSQL and a local S3-compatible store; web and API run with hot reload |
| CI | Automated checks | Created and destroyed per run | GitHub Actions with a PostgreSQL service container |
| Staging | Client review, UAT, release rehearsal | Generated dataset only. Never real customer, supplier or cost data, and never production password hashes | Same shape as production, smaller server |
| Rehearsal (temporary) | The import rehearsal with the client's real files, and restore drills | Real data, for the length of the exercise | A separate instance reachable only by the operator; created for the exercise and destroyed when it is signed off (document 09 §8) |
| Production | The shop | Real | Section 2 |

Staging and production use separate databases, storage buckets, secrets and domains (for example `staging.<domain>` and `app.<domain>`).

## 2. Production topology

```mermaid
flowchart TB
  user[Shop browsers and phones] -->|HTTPS 443| proxy
  subgraph vm[Application server: one VM, Docker]
    proxy[Reverse proxy: TLS, compression, security headers]
    web[web container: Next.js, apps/web]
    api[api container: NestJS, apps/api]
    jobs[api container in worker mode: scheduled jobs]
    proxy -->|/| web
    proxy -->|/api| api
  end
  api --> db[(Managed PostgreSQL cluster: primary + 2 standbys, point-in-time recovery)]
  jobs --> db
  api --> s3[(S3-compatible storage: files bucket)]
  jobs -->|nightly dump| backup[(Backup bucket in a separate account)]
  api --> obs[Logs, error tracking, uptime monitor]
  web --> obs
```

| Component | Baseline | Notes |
|---|---|---|
| Application server | 1 VM, 2 vCPU, 4 GB RAM, 40 GB disk, Singapore region | Runs the proxy, `web`, `api` and the worker as containers |
| Reverse proxy | Caddy | Automatic TLS certificates; serves web and API under one origin, so no cross-origin setup is needed |
| `web` | Next.js image built from `apps/web` | Stateless |
| `api` | NestJS image built from `apps/api` | Stateless; the same image runs as the worker with `APP_MODE=worker` |
| Database | Managed PostgreSQL 17 high-availability cluster: one primary and two standbys, each 2 vCPU and 4 GB RAM, in separate zones, private network only. One standby is synchronous | Automatic switch-over by the provider. Point-in-time recovery, 7-day window at minimum. About three times the cost of a single database |
| File storage | S3-compatible bucket, private | Shop logo and product images; served through the API |
| Backup storage | Second bucket in a separate account. Production holds credentials that can add objects and nothing else: no read, no list, no delete | Nightly dumps. 30-day retention is enforced by a lifecycle rule configured in the backup account, with object versioning on, so neither the application nor an attacker who takes over production can remove or overwrite backups |

The VM holds no data that cannot be rebuilt: it can be replaced from images and configuration.

## 3. Configuration and secrets

Configuration is by environment variable. Values are stored in the hosting provider's secret store or an encrypted env file on the server; never in the repository (NFR-SEC-10). The API validates all variables at start-up and refuses to start if one is missing or malformed.

| Variable | Used by | Secret | Purpose |
|---|---|---|---|
| `NODE_ENV` | web, api | No | `production` |
| `APP_MODE` | api | No | `api` or `worker` |
| `APP_BASE_URL` | web, api | No | Public URL, used for the origin check and links |
| `API_INTERNAL_URL` | web | No | Address of the API inside the Docker network |
| `PORT` | web, api | No | Listening port |
| `TZ` | web, api | No | `Asia/Dhaka` |
| `DATABASE_URL` | api, worker | Yes | Application database account (no rights to change or delete audit rows) |
| `DATABASE_MIGRATION_URL` | release step | Yes | Schema-owner account, used only by migrations |
| `DATABASE_POOL_MAX` | api, worker | No | Connection pool size: 10 for the API, 3 for the worker. Together they must stay under half the cluster's connection limit (document 06 §7.1) |
| `SESSION_TOKEN_PEPPER` | api | Yes | Key for the stored session-token HMAC (at least 32 random bytes). Changing it signs every user out |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | api, worker | No | File storage location |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | api, worker | Yes | File storage credentials |
| `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET` | worker | No | Backup location |
| `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` | worker | Yes | Backup credentials limited to adding objects (no read, list or delete) |
| `BACKUP_PUBLIC_KEY` | worker | No | Public key the dumps are encrypted to. The private key is **never on the server**: the client and the developer each hold a copy offline |
| `TOTP_ENCRYPTION_KEY` | api | Yes | Encrypts the Owners' authenticator secrets (32 random bytes) |
| `IDEMPOTENCY_RETENTION_DAYS` | worker | No | Default 30 |
| `LOG_LEVEL` | web, api | No | Default `info` |
| `ERROR_TRACKING_DSN` | web, api | Yes | Error-tracking project address |
| `ALERT_WEBHOOK_URL` | worker | Yes | Where job failures are posted |
| `RELEASE_VERSION` | web, api | No | Git commit of the image, shown in logs only. The health endpoints return no version |
| `INITIAL_OWNER_LOGIN`, `INITIAL_OWNER_PASSWORD` | release step, first deploy only | Yes | Read by `node dist/bootstrap-owner.js`, which creates the first Owner account on a database with no user (document 09 §2.1). Run once after the first migration, with the application's own environment; then remove both variables. The password is temporary: the Owner changes it at first sign-in, within 72 hours |

**What the start-up check requires** (`platform/config`; the worker runs the same check):

| Variables | Required |
|---|---|
| `NODE_ENV` (`development`, `test` or `production`), `APP_MODE`, `APP_BASE_URL`, `PORT`, `DATABASE_URL`, the five `S3_*` | Always. The worker needs file storage for the import-file removal job |
| `SESSION_TOKEN_PEPPER`, `TOTP_ENCRYPTION_KEY` | When `APP_MODE` is `api` |
| The five `BACKUP_*`, `ALERT_WEBHOOK_URL` | For the worker in production. Elsewhere the backup variables are either all set or all absent |
| `DATABASE_POOL_MAX`, `LOG_LEVEL`, `RELEASE_VERSION`, `IDEMPOTENCY_RETENTION_DAYS`, `ERROR_TRACKING_DSN` | Never; the defaults are 10 for the API and 3 for the worker, `info`, `unknown`, 30, and none |

`APP_BASE_URL` is an origin with no path, and must be `https` in production. A variable left empty counts as absent. Every fault is reported in one message that names the variables and never prints a value.

**Building and starting the API.** `pnpm --filter @bt/api build` (`tools/build-api.mjs`, esbuild) writes one file, `apps/api/dist/main.js`, holding the application and the workspace's own packages; third-party packages are loaded from `node_modules`. `node dist/main.js` starts it. It reads the environment, refuses to start when the configuration is unusable (exit code 1, the variables named, no value printed), listens on `PORT`, writes JSON log lines to standard output, and on `SIGTERM` stops accepting requests, finishes those in progress, closes its database connections and exits with code 0; if that takes more than 25 seconds it exits with code 1. With `APP_MODE=worker` the same file runs the scheduled jobs and listens on no port (document 08 §9); it stops the same way, letting the job in progress finish.

### 3.1 Database set-up

Done once per database (production, staging, and every restored or rehearsal instance) by the operator with the provider's administrator account, before the first migration. The local equivalent is the two files in `infra/compose/postgres-init/`: `01-roles-and-extensions.sql` (step 2 and the role defaults of step 5, once per server) and `02-database.sql` (steps 2 to 3 inside one database; it names no database, and the integration tests run the same file for the throwaway database they create). Both were run against PostgreSQL 17.12 for the first time on 2026-12-01 and behave as described.

| Step | Detail |
|---|---|
| 1. Create the database | `ENCODING 'UTF8' LOCALE_PROVIDER builtin LOCALE 'C.UTF-8'` (document 06 §1). If the provider does not offer the built-in provider, record the locale it does use and the decision in document 14 before go-live |
| 2. Create the roles | `bt_migrator`, `bt_app`, `bt_readonly`, each with its own generated password; none is a superuser. `bt_migrator` owns schema `public`; `PUBLIC` loses all rights on the database and the schema |
| 3. Create the extensions | `citext` and `pg_trgm`. Both are trusted extensions, so the database owner can create them without a superuser |
| 4. Cluster commit setting | Confirm that a commit waits for at least one standby (`synchronous_commit = on` with a synchronous standby). Record what the provider does when no standby is reachable |
| 5. Role defaults | As the administrator: `ALTER ROLE bt_app SET` the five session settings of document 06 §7.1 (timeouts, UTC). A migration cannot do this, because `bt_migrator` may not change another role. The application sets the same values on its own connections; this step covers connections opened outside it |
| 6. First migration | Creates the tables and the grants. After it, connect as `bt_app` and confirm `SHOW lock_timeout` returns `5s` |

The worker image contains the PostgreSQL 17 client tools, because `pg_dump` must not be older than the server.

## 4. CI/CD pipeline

GitHub Actions. Every pull request runs the checks; a merge to `main` deploys to staging; production is a manual, approved promotion of the same images.

```mermaid
flowchart LR
  pr[Pull request] --> lint[Lint and format]
  lint --> types[Typecheck]
  types --> unit[Unit tests: packages/domain, contracts]
  unit --> integ[API integration tests with PostgreSQL]
  integ --> e2e[End-to-end tests: Playwright against built web and api]
  e2e --> audit[Dependency and secret scan]
  audit --> build[Build Docker images, tag with commit]
  build -->|merge to main| stg[Deploy to staging: migrate, then start]
  stg --> smoke1[Smoke tests]
  smoke1 -->|manual approval| snap[Pre-release database snapshot]
  snap --> prod[Deploy to production: migrate, then start]
  prod --> smoke2[Smoke tests and health check]
```

| Stage | What runs | Fails the build when |
|---|---|---|
| Lint and format | ESLint, Prettier, module dependency-rule check | Any error (NFR-MNT-01, NFR-MNT-05) |
| Typecheck | `tsc --noEmit` across the workspace | Any error |
| Unit | Vitest in `packages/domain` and `packages/contracts` | A test fails or domain coverage is under 90% (NFR-MNT-02) |
| Integration | API tests against a real PostgreSQL service, migrations applied from empty, including the concurrency tests | A test fails |
| End-to-end | Playwright workflow specs and layout baselines | A test fails or a screenshot differs |
| Scan | Dependency audit, secret scan | A high or critical finding (NFR-SEC-10, NFR-SEC-11) |
| Build | `web` and `api` images, tagged with the commit hash, pushed to the registry | Build fails |
| Deploy | Section 6 | Migration or smoke test fails |

Migrations run as a separate release step with `DATABASE_MIGRATION_URL`, before the new containers start. The application never changes the schema at start-up. The step is `node dist/migrate.js` from the API image (`pnpm --filter @bt/api migrate` in the repository), with the committed `drizzle/` folder beside `dist/`. It reads only `DATABASE_MIGRATION_URL` and never falls back to the application's address. All pending migrations run in one transaction: either all are applied or the database is left as it was. It prints one JSON line with the number applied and exits with code 0, or with code 1 on any failure, without printing the address or the password. Running it again applies nothing. The tests' own database is built by the same function.

### 4.1 How a release reaches the server (SEC-19)

| Rule | Detail |
|---|---|
| Pull, not push | The server fetches the signed-off image by its digest on the operator's command or a timer. GitHub holds no key that can sign in to the server |
| GitHub environment | `production`, limited to branch `v2`, with its own secrets (registry write only). Pull-request jobs receive no secrets |
| Migration credential | `DATABASE_MIGRATION_URL` is read from the secret store by the release step and exists only for that step. It is not in the environment of the running API or worker |
| Who can release | The developer. A release is recorded with the image digest, the commit and who ran it |
| The database is private | Migrations run from the server, never from CI |

Timeouts, throttling thresholds and cookie attributes are constants in code (document 09 §2), not configuration, so a deployment cannot weaken them.

## 5. Backup and restore

### 5.1 What is backed up

| Data | Method | Frequency | Kept |
|---|---|---|---|
| Database | Managed point-in-time recovery | Continuous | 7 days |
| Database | Encrypted `pg_dump`, uploaded to the backup bucket | Nightly at 03:00 Asia/Dhaka | 30 days |
| Database | Provider snapshot | Before every production release | 7 days |
| Files bucket | Bucket versioning plus nightly sync to the backup bucket | Nightly | 30 days |
| Configuration and secrets | Encrypted copy held by the client and the developer | On change | Current and previous |

The worker reports success or failure of each nightly backup. A failure, or no report by 04:00, raises an alert (NFR-OPS-03). The dump runs with the session timeouts switched off for itself (document 06 §7.1); the restore drill confirms a dump that takes longer than a minute completes.

### 5.2 Restore runbook

Use point-in-time recovery when the fault time is known and within 7 days. Otherwise use the latest good nightly dump.

1. Declare the incident and tell the Owner the system is unavailable. Put the proxy into maintenance mode.
2. Record the last time data is known to be good.
3. **Point-in-time:** create a new database instance restored to that time. **From dump:** create an empty instance, carry out steps 1 to 3 of §3.1 (database, roles, extensions), download and decrypt the dump, restore it with `pg_restore --no-owner --role=bt_migrator`, then re-apply the grants and role settings by running the migrations' grant step.
4. Run the integrity check (the nightly reconciliation job) against the restored database: `node dist/reconcile.js` in the API image, with the application's environment pointing at that database. It must pass (exit code 0); on a failure the output names the failing checks.
5. Compare with the Owner: last invoice number, count of devices In Stock, and available stock value.
6. Point `DATABASE_URL` at the restored instance and restart `api` and the worker.
7. Run the smoke tests. Remove maintenance mode.
8. List what was entered after the recovery point. After a point-in-time restore the list comes from the faulty instance, which still holds those entries: export its sales, purchases, returns, stock actions, corrections and price changes dated after the recovery point. (The paper outage book covers only sales made on paper. After a restore from the nightly dump there is no such list: see RISK-21.) Re-enter them in this order, because each depends on the one before: purchases with their real dates; then sales as outage sales, each with its printed invoice number as the paper invoice number so the customer's invoice still finds it; then returns and exchanges; then stock actions, corrections and price changes. If a customer was redacted after the recovery point, redact them again. **Invoice numbers:** invoices printed after the recovery point exist on paper but not in the database, and the restored counter would issue the same numbers again. Before the first new sale the Owner sets the next invoice number, in Settings, above the highest number ever printed; each lost sale is re-entered as an outage sale with its printed number as the paper invoice number. Write a restore marker (date and time of the recovery point and of the restore) to the backup bucket, so the audit digest check (§5.4) skips the days in between.
9. Keep the faulty instance for 14 days for investigation, then delete it.
10. Write the incident record: cause, time lost, data re-entered, follow-up actions.

### 5.2a Database switch-over (one database server fails)

Nobody has to act. The provider promotes a standby, usually within 2 minutes, and the API reconnects to the same address.

| What staff see | A save may show "connection lost, retrying" for up to 2 minutes, then succeeds. Nothing is entered twice, because retries are idempotent |
|---|---|
| What the developer does afterwards | Confirm the alert, confirm the cluster again has two healthy standbys (the provider rebuilds the failed one), run the reconciliation job by hand, and write a short incident note |
| When this does **not** help | Wrong data (a mistaken import, a bug, a deliberate change) is copied to all three databases at once. That is a restore (§5.2), not a switch-over. Loss of the whole provider account is also a restore, from the off-site dump |

Standby databases are not backups. Both exist, for different failures.

### 5.3 Restore drill

Run before go-live and once every quarter (NFR-OPS-07), in staging.

| Step | Pass condition |
|---|---|
| Restore last night's production dump into a fresh database in the temporary rehearsal instance (never shared staging), decrypting with the offline private key | Restore completes without error |
| Run the reconciliation job | Zero mismatches |
| Compare row counts for `devices`, `sales`, `payments`, `audit_log` with production at dump time | Equal |
| Log in and open the last invoice | Invoice renders with logo and correct totals |
| Record elapsed time from start to usable system | ≤ 4 hours (NFR-AVL-03) |

Destroy the rehearsal instance when the drill is signed off. Real data is never left in a non-production environment.

### 5.4 Audit digest check

The worker writes one digest of the audit history per day to the backup bucket (document 06 §4.9) but cannot read the bucket, so it cannot check its own work, and a check kept in the database could be rewritten by whoever rewrote the audit rows. The comparison is therefore done away from the server.

| Topic | Rule |
|---|---|
| Who and when | The developer, monthly, and during every restore drill. From a workstation, with the backup account's read access (multi-factor sign-in) and a read-only database connection opened for the purpose |
| What | For each day since the last check: download the **first stored version** of that day's digest object, `audit-digests/<YYYY-MM-DD>.json` (the add-only key can write a newer version but cannot remove the first), run the digest query of document 06 §4.9 for that day, compare count and hash |
| Skipped days | Days between a recovery point and its restore, as recorded by a restore marker (§5.2 step 8) |
| A day without an object | The job writes each missed day when the worker comes back, up to the latest 35. A day still without an object after that is treated as a difference |
| A difference | Is a security incident (§14) until explained |
| Record | Date, days covered and result, in the operations notebook |

## 6. Release and rollback

## 6. Release and rollback

### 6.1 Release procedure

1. All checks are green on `main` and the release has run in staging for at least one working day.
2. Agree a time outside shop hours (NFR-AVL-04) and tell the Owner.
3. Approve the production deployment in GitHub Actions.
4. The pipeline takes a database snapshot, runs migrations, pulls the new images, restarts `api`, the worker and `web`, and waits for the readiness check.
5. Smoke tests run: log in, open inventory, open the last invoice, preview (not confirm) a sale.
6. Record the release: version, time, migrations applied.

### 6.2 Migration rules

- Migrations move forward only. A fault is fixed with a new migration.
- Every migration must work with the previous release still running (add first, remove one release later), so the application can be rolled back without touching the schema.
- A destructive change (dropping a column or table) is a separate migration released at least one release after the code stopped using it.
- Every migration sets `lock_timeout = '5s'` and runs in a transaction; concurrent index builds are not used. Triggers and grants are hand-written migrations, checked by the schema test (document 06 §8). Session settings are not a migration (document 06 §7.1).

### 6.3 Rollback

| Situation | Action | Target |
|---|---|---|
| New release is faulty, data is sound | Redeploy the previous image tags. The schema stays as it is | ≤ 15 minutes (NFR-OPS-09) |
| A migration failed part-way | Migrations run in a transaction, so nothing was applied. Fix and release again | — |
| A migration damaged data | Restore from the pre-release snapshot using the runbook in 5.2, then redeploy the previous images | ≤ 4 hours |

## 7. Monitoring and alerting

| Signal | Source | Alert when | Sent to |
|---|---|---|---|
| Site reachable | External uptime monitor on `/` and `/api/health/ready`, every minute | Two failed checks in a row | Owner and developer |
| API errors | Error tracking and request logs | 5xx rate above 2% for 5 minutes | Developer |
| Slow requests | Request logs | 95th percentile above 2 s for 10 minutes | Developer |
| Database | Provider metrics | CPU, storage or connections above 80% | Developer |
| Server | Host metrics | Disk or memory above 80% | Developer |
| Nightly backup | Worker job result | Failure or no result by 04:00 | Owner and developer |
| Nightly reconciliation | Worker job result | Any mismatch | Owner and developer |
| TLS certificate | Uptime monitor | Under 14 days to expiry | Developer |
| Sign-in abuse | `security_events` | More than 200 failed sign-ins in an hour, or any Owner account delayed by throttling | Developer; shown to Owners in the security notice |
| Audit digest or reconciliation mismatch | Nightly job | Any mismatch | Developer; shown to Owners in the security notice |

Health endpoints:

| Endpoint | Returns healthy when |
|---|---|
| `GET /api/health/live` | The process is running |
| `GET /api/health/ready` | The database answers within 2 seconds and holds exactly the migrations the running image was built with (their number and the newest one's time, compared with the journal compiled into the image). It is `unavailable` both when the database is behind the code and when an old image meets a newer database. Reachable only from the private network and the uptime monitor, which the reverse proxy enforces, not the API; returns no detail. The reason is written to the log |
| `GET /api/health/jobs` | Every scheduled job's last successful run (table `job_runs`) is newer than twice its interval. Same access; returns `ok` or `unavailable` and nothing else. The uptime monitor alerts on it, so a worker that has stopped is noticed even though it cannot report its own failure. Kept apart from the readiness check so a late job never blocks a release |

Logs are JSON, one line per request, with request ID, user ID, route, status, duration and release version (NFR-OPS-01). They are kept 90 days at the log service. On the application server itself, container logs are capped (50 MB per container, 5 files, rotated), and disk use above 80% raises an alert, as it does for the database: a full disk on the one application server stops the shop.

## 8. Scheduled jobs

Run by the worker container. **What each job does is defined once, in document 08 §9**, and the reconciliation assertions in document 06 §6; this table adds only the production times (Asia/Dhaka) and the operational notes.

| Job | When | Operational note |
|---|---|---|
| Reconciliation | 02:00 daily | Alerts on any failing assertion |
| Database dump | 03:00 daily | The job does not delete anything: retention is the backup account's lifecycle rule. Because the job cannot list the bucket, it confirms success from the upload response and reports the object name and size |
| Files sync | 03:30 daily | Copies new files to the backup bucket |
| Idempotency purge | 04:00 daily | Keys older than `IDEMPOTENCY_RETENTION_DAYS` |
| Security event purge, import file removal | 04:10 daily | The security event purge also deletes job runs older than a year |
| Audit digest | 07:00 daily (01:00 UTC) | Covers the previous UTC day, and each day missed while the worker was down, at most 35. Fails and alerts when the backup bucket cannot be written |
| Session and attempt purge | Every hour | Reports how many sessions, challenges and attempts it deleted |
| Clock check | Every hour | Fails and alerts when the application server's clock and the database's are more than 10 seconds apart, and writes the event the Owners see in their notice (§9, "Server clock alert") |

Every run is recorded in `job_runs`. No job ever deletes business records or `audit_log` rows.

## 9. Routine operations

| Task | Who | How |
|---|---|---|
| Release a staff account paused by throttling | Owner | Settings → Users → Release, or wait 15 minutes. Recorded in the audit history |
| Reset a staff password | Owner | Settings → Users → Reset password; the user must change it at next login |
| No Owner can sign in (password or authenticator lost and no second Owner) | Developer | The recovery tool, `owner:recover` (`node dist/recover-owner.js --login <name> --operator <your name>` in the API image, with the application's environment), on the server, **only after** calling back the Owner's number on file and hearing the recovery phrase (document 09 §2.1). It sets a 72-hour temporary password, clears the authenticator and is shown to every Owner at next sign-in |
| Deactivate a leaver | Owner | Settings → Users → Active off. Takes effect on their next request |
| Change the invoice prefix or next number | Owner | Settings → Invoice & payments. The system rejects a number that would collide with an existing invoice. Stored in `document_counters` |
| Invoice counter looks wrong | Developer | Compare `document_counters` with the highest `sales.invoice_seq` for the prefix; the nightly reconciliation reports the same check (R-14). Correct only through the settings screen so the change is audited |
| Check a nightly job | Developer | Table `job_runs` (last run, status, failing assertions); job log in the worker container |
| Reconciliation reports a real inconsistency | Developer | **Data repair.** The application cannot change posted records, by design, so a repair is never typed into a console. (1) Reproduce and diagnose on a restored copy. (2) Write the repair as a numbered migration that changes only the named rows and inserts an audit entry `data.repair` with the reason and the affected references. (3) Review it as SQL in a pull request and release it like any migration. (4) Run reconciliation by hand; it must pass. (5) Note the date in the operations notebook, so the monthly audit digest check (§5.4) expects nothing unusual: a repair adds audit rows, it never alters old ones. The bug that caused it gets its own fix and test |
| Rotate secrets | Developer | Everything in the table of document 09 §9, once a year, when anyone with access leaves, and after any suspected leak. Rotating the pepper signs every user out |
| Server clock alert | Developer | Authenticator codes fail when the server clock is wrong. Restore time synchronisation on the server. Until then Owners sign in with a backup code, which does not depend on the clock |
| Operating system and image updates | Developer | Monthly, outside shop hours, staging first |
| Storage and growth review | Developer | Monthly check against NFR-CAP-04 |
| Restore drill | Developer | Quarterly (section 5.3) |

## 10. Go-live readiness checklist

- [ ] Production and staging environments built from the same configuration
- [ ] TLS certificate valid; HTTP redirects to HTTPS
- [ ] All variables in section 3 set; first-owner variables removed after first login
- [ ] Application database account cannot update or delete `audit_log`
- [ ] Point-in-time recovery enabled; first nightly dump present in the backup bucket
- [ ] Restore drill passed and timed
- [ ] Uptime monitor and every alert in section 7 tested with a deliberate failure
- [ ] Load test passed on production-sized data
- [ ] Rollback rehearsed in staging
- [ ] Time synchronisation is running on the application server, and the clock alert has been seen to fire in staging
- [ ] The backup private key is held offline by the client and by the developer, and is on no server; a restore has been done with the client's copy
- [ ] Two Owner accounts exist, each with an authenticator enrolled and backup codes printed; the recovery phrase is on paper with the Owner
- [ ] Every account in §13 has a named holder and multi-factor sign-in switched on
- [ ] Database connections verify certificates; storage and backups are encrypted at rest; no database node has a public address
- [ ] GitHub push protection and branch protection are on; the repository contains no real data, hostnames or account names
- [ ] The external security test (TC-X-28) is done and its findings closed or accepted in writing
- [ ] Lifecycle rule and versioning verified on the backup bucket; production credentials verified unable to list or delete
- [ ] Paper outage book printed and at the counter; Owner and staff walked through §11
- [ ] Database cluster shows one primary and two healthy standbys; a switch-over has been forced once on staging while sales were being entered (TC-X-24)
- [ ] The shop's own printer prints an A4 invoice from the system, and the shop's own scanner has been tried on New purchase, New sale, top-bar search and a return (§12)
- [ ] Cutover steps in [12-data-migration-cutover.md](12-data-migration-cutover.md) scheduled

## 11. Trading during an outage

The system needs an internet connection. This is the procedure when the system or the connection is down. It is written so staff can follow it without deciding anything on the spot.

### 11.1 Before it happens

| Preparation | Detail |
|---|---|
| Paper outage book | A bound, pre-numbered duplicate book kept at the counter. Its numbers start with `P-` (`P-0001`, `P-0002`, …) so they can never be confused with system invoice numbers |
| Second connection | A mobile hotspot on a different network from the shop's main line, tested monthly. Most outages are the internet line, not the system, and the hotspot removes them |
| Who decides | Only the Owner, or a person the Owner has named in writing, may start paper trading |

### 11.2 During the outage

1. Try the hotspot. If the system works over it, carry on normally and stop here.
2. The Owner authorises paper trading and writes the start time on the first free page.
3. For each sale, write in the book: date and time, customer name, mobile and address, each phone's model and **IMEI (copied from the box or `*#06#`, not from memory)**, price of each phone, discount and total. Payment is Cash. The customer gets the top copy.
4. Put every sold phone's empty slot or box label in the **outage tray**. A phone written in the book is not available to anyone else.
5. No returns, exchanges, cancellations or purchases are processed on paper. They wait until the system is back, unless the Owner decides otherwise and writes it in the book.

### 11.3 After the system is back

1. The Owner writes the end time in the book. Purchases received during the outage are entered first, with the date they arrived: a phone must be in stock in the system before its paper sale can be entered.
2. Before any new sale, the Owner enters every paper sale as an **outage sale** (SRS FR-SAL-027): the real date, the paper number and the reason. The system gives each one a normal invoice number. Write that number beside the paper entry.
3. If a paper sale cannot be entered because the phone shows as not In Stock, stop and resolve it with the paper book and the physical stock before continuing. If the phone is In Stock but something was recorded on it after the paper sale (for example it was written off as missing and then recovered), the sale is still accepted: the system dates it with that later event and keeps the paper date on the record and the invoice.
4. Check: number of paper entries = number of outage sales entered; paper total = Daily Payment Summary for the outage date; the outage tray is empty.
5. The Owner signs the page. Outage sales are marked in the Sales Report and the audit history.

### 11.4 Limits

| Rule | Reason |
|---|---|
| An outage sale is dated at most 7 days back. An older paper sale is still entered: the system dates it 7 days back and keeps the paper date beside it | Nobody, the developer included, can write a sale into the database by hand, so every paper sale must have a way in |
| An outage sale records the Owner who entered it as the seller | The paper book keeps who really sold it. Staff do not see these sales in their own list |
| Only the Owner can enter outage sales | They are backdated financial records |
| If the outage runs past midnight, each sale keeps the date it was written | That is why outage sales carry their own date instead of today's |
| The system invoice number follows entry order, not sale date | Invoice numbers stay gapless; the paper number and real date are on the record |

## 12. Shop hardware

The system runs in a web browser and needs nothing installed on the shop's computers.

| Device | Requirement | How it connects to the system |
|---|---|---|
| Computer | Current Chrome, Edge, Firefox or Safari; screen 1024 px wide or more for the counter | — |
| Barcode scanner | Any model that can work as a keyboard (often called HID or keyboard-wedge mode), by USB cable or Bluetooth. Set it to add **Enter** after each code; this is a one-time setting done with the scanner's own configuration barcodes | It types the IMEI into whichever field has the cursor. The system has no scanner driver and no pairing screen; Bluetooth pairing is done in the computer's own settings |
| Printer | Any A4 printer installed on the computer, by USB cable, network or Bluetooth | The browser's print dialog. The system does not talk to the printer directly and has no thermal receipt layout |
| Internet | Main line plus a mobile hotspot as a second connection (§11.1) | — |

Before go-live, with the shop's real devices: scan a phone's box on New purchase and see a phone box open with the IMEI; scan it on New sale and see it added; scan it in the top-bar search and see the phone open; print an invoice on A4 and compare it with the PDF. If the scanner types the code but nothing happens, it is not sending Enter.

## 13. Accounts and access (SEC-05)

Whoever controls these accounts controls the system and its data, whatever the application enforces. The names are kept in the private operations notebook, not in this public repository.

| Account | Can do | Holder | Second holder (break-glass) | Rules |
|---|---|---|---|---|
| Hosting provider console | Destroy or replace the server; read its secrets | Client (owner of the account), developer as a member | Client | Multi-factor sign-in on every login; provider audit log on |
| Database provider console | Read and change all data; delete the cluster and its recovery window | Same | Client | Same. Deletion protection on |
| Storage (files) | Read images and import files | Same | Client | Same |
| Backup storage account | Holds every backup. Separate from all the above | Client | Developer | Different email and password from the hosting account; lifecycle rule and versioning set here |
| Backup private key | Decrypt any backup | Client (offline copy) | Developer (offline copy) | Never on a server, in the repository, in email or in a chat |
| Domain and DNS | Redirect the shop's traffic | Client | Developer | Multi-factor; registrar lock on |
| GitHub repository | Change the code that runs | Developer | Client as an owner of the repository | Multi-factor; branch and push protection on |
| Error tracking, uptime monitor | Read error details; change alerting | Developer | Client | Multi-factor |
| Server shell | Everything on the server | Developer | — | Key-based only; no shared keys; no password sign-in |

- Access is reviewed every quarter and whenever a person's involvement ends: remove them, then rotate the secrets of document 09 §9.
- The client can reach every account without the developer. This is checked once before go-live.
- **No production secret and no real client file is ever placed in the repository working tree or given to an AI assistant.** The developer uses AI tooling on code and documents only. Production data is looked at through the application or the provider console.
- The developer can read and change production data directly. That is a property of being the operator, it is not logged by the application, and it is stated to the client. The nightly audit digest (document 09 §7) is what makes a change to history detectable.

## 14. Security incident procedure

For a suspected break-in, a leaked secret, a lost or stolen shop computer or phone, or an account behaving oddly. Availability incidents use §5.

| Step | Action |
|---|---|
| 1. Contain | Deactivate the affected user (ends their sessions). If a secret may have leaked, replace `SESSION_TOKEN_PEPPER` at once: everyone is signed out |
| 2. Preserve | Take a database snapshot and copy the logs and `security_events` before changing anything else. Do not restore over the evidence |
| 3. Rotate | Every secret that the affected person or machine could reach (document 09 §9), then the passwords and authenticators of affected accounts |
| 4. Assess | From the audit history, the audit digests and the provider's logs: what was read, what was changed, from when |
| 5. Tell the client | The same day, in plain words: what happened, what is known and not known, what was done. If customer data may have been taken, the client decides whom else to inform |
| 6. Recover | If data was changed: restore to a time before it (§5.2) into a new instance, compare, and re-enter what is legitimate |
| 7. Record | Cause, timeline, data affected, fixes, and what changes so it cannot recur. Kept in the private operations notebook |

A lost shop computer: end that user's sessions from another device ("sign out everywhere"), change their password, and check the audit history from the time it went missing. Business data is not stored on shop computers.
