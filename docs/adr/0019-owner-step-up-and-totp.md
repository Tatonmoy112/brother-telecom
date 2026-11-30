# ADR-0019: Protecting the Owner account: second factor, step-up and short sessions

**Status:** Accepted, 2026-11-30

## Context

The Owner account can refund, write off stock, read every cost, export everything and create users. The security review of 2026-11-30 found it protected by one password, with a session that stayed valid for 12 idle hours on a counter computer that staff share (SEC-04), and found that the account lockout could be used by anyone to shut the Owner out (SEC-01). The system has no email or SMS, the shop has one or two Owners, and one developer operates it.

## Decision

1. **Second factor for Owners.** A time-based code from an authenticator app (RFC 6238), with ten single-use backup codes. Staff accounts do not use it in v1.
2. **Short Owner sessions.** 30 minutes idle, 12 hours absolute. Staff: 2 hours idle, 7 days absolute. Constants in code.
3. **Step-up.** Sensitive actions require the password again unless it was entered in the last 10 minutes. The list is in document 09 §2.6.
4. **Throttling instead of lockout.** Failures are counted per account and address, per address, and per account. An Owner account is slowed, never refused. Counters live in PostgreSQL.
5. **Two Owners at go-live**, and a server-side recovery tool with a call-back identity check for the case where neither can sign in.
6. **Security notices at sign-in**, since there is no other channel to tell an Owner that something changed.
7. **Owner approval of a single below-limit staff sale** reuses the same authentication (password and code) without creating a session.

## Consequences

Good:

- A stolen or guessed Owner password is not enough to sign in.
- An Owner session left open at the counter expires quickly and cannot move money or stock without the password.
- Nobody can shut the Owner out by typing wrong passwords.

Costs:

- The Owner needs a smartphone, must keep backup codes on paper, and types a password more often.
- Milestone M1 grows: enrolment, verification, backup codes, reset, step-up, throttling tables and their tests.
- A new secret, `TOTP_ENCRYPTION_KEY`. If it leaks together with the database, the second factor is defeated and Owners must re-enrol.
- The recovery tool is a standing route to Owner access for whoever controls the server. It is audited and announced to every Owner, which makes its use visible, not impossible.

## Alternatives considered

| Alternative | Why not |
|---|---|
| Password only, shorter timeout | Does nothing against a guessed or reused password |
| SMS codes | Needs an SMS provider (cost, an outside dependency, SIM-swap risk); the system deliberately has no SMS |
| Passkeys (WebAuthn) | Stronger, but tied to a device or a synced account, and harder to explain and recover for a small shop today. Reasonable later |
| Second factor for staff too | Staff cannot refund, adjust stock or see cost; the friction at the counter is not justified in v1 |
| Keep the lockout and add an unlock link | There is no channel to send a link through |

## Related

ADR-0011 (sessions and permissions); document 09 §2 and §3.6; findings SEC-01, SEC-04, SEC-06, SEC-11, SEC-14, SEC-22; decisions D-24, D-26.

## Amendment, 2026-11-30: edge cases found before development

From stage 3 of the edge-case review ([reviews/2026-11-30-edge-case-review.md](../reviews/2026-11-30-edge-case-review.md)).

- **Approvals must not be a way to shut the Owner out.** A failed approval is counted against the seller who sent it, not as a failed sign-in of the named Owner; three failures block that seller for 15 minutes.
- **The per-address limit counts failures only**, because the whole shop shares one address.
- **Backup codes are hashed under a key derived from the authenticator key**, not the session secret, whose yearly rotation would have cancelled them unnoticed.
- **Password re-entry has its own failure count** (five end the session) and is asked on every user-management request, not once per 10 minutes.
- **Replacing one's own authenticator needs a current code or a backup code** as well as the password.
- **The server clock is checked hourly**: authenticator codes depend on it.
