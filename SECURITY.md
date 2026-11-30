# Security

## Reporting a vulnerability

Do not open a public issue. Report privately through GitHub: **Security → Report a vulnerability** on this repository, or contact the repository owner directly.

Include what you found, how to reproduce it, and what an attacker could do with it. Do not include real customer data, passwords or session tokens.

You will get an acknowledgement within 2 working days. Fixes for confirmed issues that expose data or money are released as soon as they are ready; others go into the next release.

## What the system protects

- Customer personal data: name, mobile, address, email.
- Commercial data that staff must not see: device cost, supplier, profit.
- The integrity of stock and money records, and of the audit history.
- User credentials and sessions.

The security design, threat model and test checklist are in [docs/09-security.md](docs/09-security.md). The secure-coding rules are in [docs/16-engineering-standards.md](docs/16-engineering-standards.md), section 7.

## This repository is public

The design, the security reviews under `docs/reviews/` and the source are open by the owner's decision. No security control relies on any of it being secret. Because it is public, the following are never committed: real client data of any kind, production or staging hostnames and addresses, account names, provider console details, and incident details.

## Secrets

- Never commit secrets. Only `.env.example` is tracked, and it contains no real values.
- If a secret is committed by mistake, treat it as leaked: rotate it first, then remove it from history.
- Production secrets are held only in the hosting provider's secret store (see [docs/11-deployment-operations.md](docs/11-deployment-operations.md)).

## Automated checks

The design was reviewed for security on 2026-11-30; findings and their status are in [docs/reviews/2026-11-30-security-review.md](docs/reviews/2026-11-30-security-review.md). An external security test is planned before go-live.

Every pull request runs CodeQL, a secret scan and a dependency audit (`.github/workflows/security.yml`). Dependencies update weekly through Dependabot.
