# versioning

Optimistic concurrency for master data (docs/07-api-specification.md §1.3, SRS FR-GEN-011).

`readIfMatch` turns the `If-Match` header of an edit into the version number the user loaded. The
service puts that number in the `WHERE` of its `UPDATE`; when no row is updated the record has
changed since, and the answer is `412 STALE_VERSION`.
