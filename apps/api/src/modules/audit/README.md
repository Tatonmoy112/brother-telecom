# audit module

Append-only audit log and audit history.

- **Owns tables:** audit_log
- **Design:** docs/adr (ADR-0010)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
