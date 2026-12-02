# platform/context

What is known about the request being served: its ID and the client's address, and from milestone M1 the signed-in user and permissions (docs/08-lld.md §1.2). Held in an `AsyncLocalStorage`, set by the first middleware.
