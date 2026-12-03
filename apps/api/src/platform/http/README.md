# http

Small rules about HTTP requests that more than one module needs.

- `assertSameOriginFetch`: the download check of docs/09-security.md §4. Files, exports and
  invoice data are given only to a request that carries `Sec-Fetch-Site: same-origin`.
