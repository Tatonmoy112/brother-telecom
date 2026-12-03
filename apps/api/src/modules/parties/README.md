# parties module

Suppliers and customers; find-or-create used by purchasing and sales.

- **Owns tables:** suppliers, customers
- **Design:** docs/08-lld.md §5 ("Suppliers as built")
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

| Folder          | What it holds                                                                                 |
| --------------- | --------------------------------------------------------------------------------------------- |
| `controllers/`  | `suppliers.controller.ts`: list, lookup, one supplier, create and edit (API-SUP-01 to 04, 08) |
| `services/`     | `suppliers.service.ts`: the rules of a supplier, its views and its audit entries              |
| `repositories/` | `supplier.repository.ts`: pages of suppliers, one supplier, the insert, the versioned update  |

Customers are added with the next parts of milestone M2.
