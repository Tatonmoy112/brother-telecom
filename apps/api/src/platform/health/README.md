# platform/health

The health endpoints, outside `/api/v1` (docs/07-api-specification.md §2.11, docs/11-deployment-operations.md §7). `live`: the process runs. `ready`: the database answers and holds exactly the migrations this build contains. Each answers `ok` or `unavailable` and nothing else.
