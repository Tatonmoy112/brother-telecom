# settings module

Business settings, payment methods, suggestion lists.

- **Owns tables:** business_settings, payment_methods, attribute_values
- **Design:** docs/08-lld.md (§5)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
