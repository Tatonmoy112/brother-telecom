# platform/access

How a route is marked for the session guard: `@Public()`, `@AllowedBeforePasswordChange()`, `@AllowedBeforeSecondFactor()`. The markings are here, in the platform, so that platform routes (the health endpoints) can carry them; the guard that reads them is in `modules/iam`. A route with no marking needs a signed-in user: deny by default (docs/09-security.md §3.5).
