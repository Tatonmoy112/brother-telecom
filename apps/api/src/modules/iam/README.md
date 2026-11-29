# iam module

Sign-in, sessions, users, permission guard.

- **Owns tables:** users, user_permissions, sessions
- **Design:** docs/08-lld.md (§6, 09)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
