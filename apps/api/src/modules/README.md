# API modules

One folder per business module. Boundaries and allowed dependencies are defined in docs/adr/0002-nestjs-module-boundaries.md and docs/05-architecture.md B.3.

| Layer folder    | Holds                                                                                           |
| --------------- | ----------------------------------------------------------------------------------------------- |
| `controllers/`  | Routes, request parsing with `@bt/contracts` schemas, permission decorators. No business logic. |
| `services/`     | One method per command. The only place a transaction starts.                                    |
| `repositories/` | SQL through Drizzle. Takes the transaction handle. No business rules.                           |
| `presenters/`   | Builds responses for the caller's permissions. Restricted fields are never selected.            |
| `dto/`          | Module-internal types that are not part of the public contract.                                 |
