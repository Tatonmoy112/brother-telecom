# payments module

Records payments and allocations for sales and purchasing; payment history. No write endpoints of its own in v1.

- **Owns tables:** payments, payment_allocations
- **Design:** docs/08-lld.md (§1.4)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
