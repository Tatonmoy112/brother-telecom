# parties module

Suppliers and customers; find-or-create used by purchasing and sales.

- **Owns tables:** suppliers, customers
- **Design:** docs/08-lld.md §5 ("Suppliers as built", "Customers as built")
- **Allowed dependencies:** see the module graph in docs/05-architecture.md B.3; enforced by ESLint.

| Folder          | What it holds                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| `controllers/`  | `suppliers.controller.ts`: list, lookup, one supplier, create, edit and the CSV export (API-SUP-01 to 04, 08, 09) |
| `services/`     | `suppliers.service.ts`: the rules of a supplier, its views and its audit entries                                  |
| `repositories/` | `supplier.repository.ts`: pages and export batches of suppliers, one supplier, the insert, the versioned update   |

Customers have the same three files: `customers.controller.ts` (list, one customer, create,
edit, redact and the CSV export; API-CUS-01 to 04, 07, 08), `customers.service.ts` and
`customer.repository.ts`.
Restoring a redacted customer is an edit that gives the address again.
`repositories/party-search.ts` is the search by name, mobile and address that both lists use.

`services/described-filters.ts` is what the audit entry of either export keeps of its filters.

The cards and tabs of the two profiles read purchases, sales and payments; they are built with
those modules (milestones M3 and M4).
