# files module

Image upload, re-encoding, storage and serving.

- **Owns tables:** files
- **Design:** docs/adr (ADR-0014)
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

Layers: `controllers/`, `services/`, `repositories/`, `presenters/`, `dto/`.
