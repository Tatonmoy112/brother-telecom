# settings module

Business settings, payment methods, suggestion lists.

- **Owns tables:** business_settings, payment_methods, attribute_values
- **Design:** docs/08-lld.md (§5)
- **Asks other modules:** `files` (is this ID a logo?) and `catalog` (the values used on variants, for `GET /lookups`).
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
