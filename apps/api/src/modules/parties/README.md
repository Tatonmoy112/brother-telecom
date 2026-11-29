# parties module

Suppliers and customers; find-or-create used by purchasing and sales.

- **Owns tables:** suppliers, customers
- **Design:** docs/08-lld.md (§5)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
