# catalog module

Brands, models, variants; find-or-create used by purchasing.

- **Owns tables:** brands, models, variants
- **Design:** docs/08-lld.md (§5)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
