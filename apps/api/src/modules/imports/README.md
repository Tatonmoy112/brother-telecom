# imports module

Dry run and import of suppliers, catalog, customers and opening stock.

- **Owns tables:** import_batches
- **Design:** docs/08-lld.md (§8)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
