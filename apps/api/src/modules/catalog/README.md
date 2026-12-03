# catalog module

Brands, models, variants; find-or-create used by purchasing.

- **Owns tables:** brands, models, variants
- **Design:** docs/08-lld.md §5 ("Brands as built", "Models as built", "Variants as built")
- **Gives other modules:** `VariantsService.usedAttributeValues` to `settings`, for the suggestion lists of `GET /lookups`.
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

| Folder          | What it holds                                                                         |
| --------------- | ------------------------------------------------------------------------------------- |
| `controllers/`  | `brands.controller.ts`: the list in its two views, create and edit (API-CAT-01 to 03) |
| `services/`     | `brands.service.ts`: the rules of a brand and its audit entries                       |
| `repositories/` | `brand.repository.ts`: a page of brands, one brand, the insert, the versioned update  |

Each of `brands`, `models` and `variants` has its controller, service and repository file in these folders.
