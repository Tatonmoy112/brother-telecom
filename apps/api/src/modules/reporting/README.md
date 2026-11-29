# reporting module

Dashboard, the six reports and their exports. Read-only; may read any table or view.

- **Owns tables:** views only
- **Design:** docs/08-lld.md (§7)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
