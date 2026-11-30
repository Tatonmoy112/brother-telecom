# ADR-0015: Hosting and backups

**Status:** Accepted (2026-11-29). Sizing, targets and account ownership are assumptions pending Q-20 and Q-21.

## Context

The demo has no server: data lives in one browser's `localStorage`, and the README states there is no shared database and no backup. Clearing the browser loses the business.

Production holds the shop's stock, sales and refund records. The old spec required daily encrypted backups and a tested restore, and listed "backup restore" as an acceptance scenario. The system is used by one shop in Dhaka with at most about ten users, online only. The budget and who owns the accounts are not yet known `[ASSUMED Q-21]`, so the baseline should be cheap, simple to operate by a small team, and easy to move.

## Decision

**Runtime**

- Two Docker images, `web` (Next.js) and `api` (NestJS), built in CI from the monorepo (ADR-0001).
- One virtual machine runs both containers with Docker Compose behind a reverse proxy (Caddy) that terminates TLS with automatic certificates and routes `/api` to the API and everything else to the web app, giving one origin (ADR-0011).
- Region: Singapore, the nearest major region to Dhaka. `[ASSUMED Q-21]`
- **Managed PostgreSQL** with automated backups and point-in-time recovery, in the same region, reachable only from the VM.
- S3-compatible object storage for files (ADR-0014).
- Environments: `production` and `staging` (same shape, smaller size, never holds production data unmasked). Local development uses Docker Compose with PostgreSQL and a local S3-compatible store.
- Configuration and secrets come from environment variables injected at deploy time; nothing secret is in the repository or the images.

**Release**

- GitHub Actions: lint, typecheck, unit tests, integration tests against a Postgres service, end-to-end tests, then build and push images.
- Deploy: run migrations as a separate step with the migration role (ADR-0004), then replace containers. Migrations are backward compatible with the previous release so a failed deploy can roll back the containers alone.
- Scheduled jobs (nightly reconciliation, idempotency-key purge, orphan-file clean-up) run from the API container's scheduler.

**Backups**

| Item | Mechanism | Target |
|---|---|---|
| Database, continuous | Provider point-in-time recovery | Lose at most 15 minutes of data (RPO) |
| Database, off-site | Nightly `pg_dump`, encrypted, to object storage in a **different account or provider**. Production holds credentials that can only add objects. Old copies are removed by that account's lifecycle rule, not by the application | 30 daily copies kept |
| Files | Bucket versioning plus nightly sync to the off-site location | Same retention |
| Restore | Written runbook; full restore into staging rehearsed every quarter | Service restored within 4 hours (RTO) |

**Monitoring.** External uptime check on a health endpoint; error tracking in web and API; alerts for failed backups, failed reconciliation, disk and database thresholds, sent to the Owner and the developer.

## Consequences

**Good**
- Low monthly cost and few moving parts; one person can operate it.
- The database, the part that must not be lost, is on a managed service with tested recovery, and a second copy exists outside that provider.
- Everything is containers plus standard Postgres and S3, so moving provider is a configuration exercise.

**Bad**
- The single VM is a single point of failure: if it dies the shop cannot sell until it is rebuilt. Rebuilding from images takes minutes, and data is not on the VM, but there is no automatic failover. This is the main risk accepted here. NFR-AVL-01 is therefore set at 99.0% of shop hours, which one 4-hour recovery in a month still meets; 99.5% was withdrawn on 2026-11-30 because a single failure would have broken it.
- Shop internet outages stop all work, since there is no offline mode.
- Latency from Dhaka to Singapore adds tens of milliseconds per request; acceptable against NFR-PERF.
- Brief downtime during deploys unless a rolling restart is configured.

## Alternatives considered

- **Platform-as-a-service** (Vercel for web, a managed container host for the API). Less to operate. Rejected as the baseline: two vendors, higher cost at steady load, and a cross-origin setup that complicates cookies. Remains a valid choice if the client prefers it.
- **Kubernetes or a multi-node cluster.** Rejected: operational weight far beyond one shop.
- **Self-managed PostgreSQL on the VM.** Cheapest. Rejected: backup and recovery of the one irreplaceable asset would depend on home-made scripts.
- **A server in the shop.** Rejected: power, theft and hardware-failure risk, and no remote access for the Owner.
- **A Bangladesh-hosted provider.** Lower latency; to be reconsidered if the client requires local hosting. `[ASSUMED Q-21]`

## Related

- ADR-0001, ADR-0004, ADR-0011, ADR-0012, ADR-0014
- Documents 04 (availability, RPO, RTO), 11 (runbooks), 12 (cutover)
- NFR-AVL, NFR-OPS and NFR-SEC categories; Q-19, Q-20, Q-21

## Amendment, 2026-11-30: database with two standbys

The owner requires the system to keep running if a database fails (decision D-20). The managed PostgreSQL service is therefore a high-availability cluster: one primary and two standbys in separate zones, one of them synchronous, with automatic switch-over by the provider. The API connects to the cluster's single read-write address and retries once across a switch-over.

| | |
|---|---|
| Gains | A database server or zone can fail without losing committed data, and service returns in about 2 minutes without anyone acting (NFR-AVL-09) |
| Costs | About three times the database cost. The provider must offer two standbys with a synchronous one, which narrows the choice (owner decisions O-02, O-05) |
| Unchanged | Point-in-time recovery and the nightly encrypted off-site dump. Replication copies mistakes as faithfully as it copies good data, so it is not a backup |
| Still a single point of failure | The one application server. NFR-AVL-01 stays at 99.0% of shop hours for that reason. A second application server was offered and not chosen |
| Alternatives not chosen | One standby (cheaper, survives one failure, but no spare while the failed node is rebuilt); self-managed replication on virtual machines (more to operate than one developer should carry) |

## Amendment, 2026-11-30: backup key, account holders, deploy path

- Backups are encrypted to a public key. The private key is held offline by the client and the developer and is never on a server, so taking over the server does not expose past backups (SEC-21).
- Every provider account has a named holder and a break-glass holder, with multi-factor sign-in (document 11 §13; SEC-05).
- Releases are pulled by the server; GitHub holds no credential that can sign in to it (SEC-19).
- Real data is never placed in shared staging; rehearsals and restore drills use a temporary instance that is destroyed afterwards (SEC-13).

## Amendment, 2026-11-30: database settings and set-up

From the database review (D-28). The application role carries lock, statement, idle-transaction and transaction timeouts, set by migration (document 06 §7.1). The cluster must confirm a commit only after a standby has it; what the provider does when no standby is reachable is recorded when the provider is chosen (O-02). Every database is created with the built-in `C.UTF-8` locale so ordering is the same in development, CI and production. Creating the database, roles and extensions is an operator step before the first migration and part of the restore runbook (document 11 §3.1, §5.2).

## Amendment, 2026-11-30: failure behaviour found before development

From stage 5 of the edge-case review ([reviews/2026-11-30-edge-case-review.md](../reviews/2026-11-30-edge-case-review.md)).

- The session timeouts are set by the application on its own connections and, as defaults, by the operator. The earlier amendment said "by migration"; the migration role has no right to do that.
- The nightly dump and the audit digest query switch the timeouts off for their own session, or the 60-second transaction limit would end every backup once the database had grown.
- A separate health endpoint reports overdue scheduled jobs, so a stopped worker is noticed.
- Reports and exports may hold at most 3 of the API's 10 database connections.
- Data found inconsistent is repaired only by a reviewed migration that writes its own audit entry.
