# purchasing module

Purchase entry and supplier returns.

- **Owns tables:** purchases, purchase_lines, supplier_returns
- **Design:** docs/08-lld.md (§2)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
