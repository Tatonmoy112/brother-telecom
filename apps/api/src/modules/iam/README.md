# iam module

Sign-in, sessions, users, permission guard.

- **Owns tables:** users, user_permissions, sessions, login_attempts, login_challenges, user_totp, user_backup_codes, security_events
- **Design:** docs/08-lld.md §6, docs/09-security.md §2 and §3; the receiver of browsers' policy-violation reports (docs/08-lld.md §6.2e) is here too, because it writes `security_events`
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

| Folder             | What it holds                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| `controllers/`     | `auth.controller.ts`: sign-in, sign-out, the current user                                             |
| `services/`        | Sign-in with its throttling, sessions, password hashing, session tokens, the list of common passwords |
| `guards/`          | The session guard every request passes, the origin check, `@CurrentUser()`                            |
| `repositories/`    | What sign-in and the guard read and write                                                             |
| `data/`            | The list of common passwords, with its source and licence                                             |
| `iam.constants.ts` | The cookie's name and attributes and the throttling numbers: constants, not settings                  |

The route markings (`@Public()` and the two "allowed before" markings) are in `platform/access`, so that platform routes can carry them.
