# http

Small rules about HTTP requests that more than one module needs.

- `assertSameOriginFetch`: the download check of docs/09-security.md §4. Files, exports and
  invoice data are given only to a request that carries `Sec-Fetch-Site: same-origin`.
- `HttpLimitsModule`: the limits counted in this process (docs/09-security.md §4), and
  `EXPORT_MAX_ROWS`, the most rows one export may hold.
- `@ExportLimit()`: ten exports in ten minutes for each user, one count across all exports.
- `beginAttachment`, `writeChunk`: sending a download piece by piece (docs/08-lld.md §7).
- `CsvExporter`, `csvSinkOf`, `ExportSink`: the steps of every CSV export in their one order
  (count, limit, audit entry, then the file in batches). A list gives a plan; it does not repeat
  the steps.
