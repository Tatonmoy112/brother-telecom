# sales module

Sale preview and confirm, invoice document, customer returns, exchange, cancellation.

- **Owns tables:** sales, sale_lines, customer_returns, sale_cancellations
- **Design:** docs/08-lld.md (§3)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
