# Repository tools

| Script                   | Command             | Purpose                                                                                                                                                              |
| ------------------------ | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check-docs.mjs`         | `pnpm docs:check`   | Every ID referenced in `docs/` is defined, links resolve, code fences balance                                                                                        |
| `gen-openapi.mjs`        | `pnpm docs:openapi` | Regenerates `docs/api/openapi.yaml` from the endpoint table in `docs/07-api-specification.md` (until schemas in `@bt/contracts` take over)                           |
| `gen-sign-off-sheet.mjs` | `pnpm docs:signoff` | Regenerates `docs/14a-client-sign-off-sheet.md` from the decision log (`docs/14`). `pnpm check` fails when the committed sheet is out of date                        |
| `check-test-floor.mjs`   | `pnpm test:floor`   | Fails when the number of unit, integration or end-to-end test files is below the floor in `test-floor.json`. The floor is raised at each milestone and never lowered |
