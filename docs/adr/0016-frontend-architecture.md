# ADR-0016: Frontend architecture

**Status:** Accepted (2026-11-29)

## Context

The demo's front end is the part the client looked at and confirmed. Its shape:

- Next.js 16 App Router, React 19, every page a client component. One catch-all route, `src/app/[...slug]/page.tsx`, dispatches by hand to feature components in `src/features/*.tsx`.
- State is one Redux slice holding the entire dataset (`src/store/provider.tsx`), loaded from and saved to `localStorage`. Screens compute lists, totals and reports from that in-memory dataset.
- A hand-built UI kit (`src/components/ui.tsx`: Table, Modal, FormDialog, Combo, MoneyInput, DatePicker and others) and about 3,800 lines of hand-written CSS (`src/app/globals.css`, `workspace-density.css`) implementing the compact laptop layout the client approved in the last commit.
- Role checks, cost hiding and the sidebar are decided in the browser (`src/components/shell.tsx`).
- No form library; `clsx` and `tailwind-merge` are installed but unused.

Production keeps the look and the flows but replaces where data comes from: an authenticated API with server-side paging, filtering and permission filtering.

## Decision

- **Framework.** Next.js App Router in `apps/web`, used as an **authenticated client application**. Pages under an authenticated layout are client components that fetch from the API. No business data is fetched in server components and there are no server actions; the Next.js server serves the shell and static assets.
- **Routing.** Real file-based routes replace the catch-all dispatcher, keeping the demo's URLs (`/inventory/purchases/new`, `/sales/:id/invoice`, …) so tests and habits carry over.
- **Server state.** **TanStack Query** replaces the Redux workspace store. Each list, detail and report is a query keyed by its filters; each write is a mutation that invalidates the affected queries. Redux is removed.
- **API client.** One typed client in `apps/web` built on `packages/contracts`: it validates responses in development, attaches the `Idempotency-Key` and `If-Match` headers (ADR-0007) and maps error codes to messages.
- **Forms.** React Hook Form with the Zod schemas from `packages/contracts` as resolvers, so the browser and the API validate with the same rules. The demo's `FormDialog`, `Combo`, `MoneyInput` and `DatePicker` are kept as the field components.
- **UI.** The demo's components and CSS are **ported as they are**. No redesign and no component-library swap in v1. Unused dependencies are dropped.
- **Lists.** Paging, sorting, search and filters move to the server; the `Table` component keeps its look but takes page data and callbacks.
- **Session and permissions.** A `GET /auth/me` query provides the user and permission list. The sidebar, route guards and hidden columns use it for presentation only; the API is the authority (ADR-0011). A 401 anywhere redirects to the login page.
- **Preview-then-confirm sale.** The preview calls `POST /sales/preview`; confirm calls `POST /sales` with the key generated at preview time.
- **Client-only preferences** (hidden tabs, collapsed sidebar) stay in `localStorage`, as in the demo.
- **Connection loss.** Mutations are not auto-retried silently; the user sees a "connection lost" state and retries with the same idempotency key `[ASSUMED Q-19]`.

## Consequences

**Good**
- What the client approved is what ships: same screens, same layout CSS, same URLs.
- The existing Playwright layout and wording specs remain valid as a regression gate (ADR-0017).
- The browser holds only the page of data it is showing, already filtered for the user's permissions.
- Form rules cannot drift between browser and server.

**Bad**
- Every screen that computed from the in-memory dataset (dashboard, reports, cascading stock picker, IMEI search) must be reworked to query endpoints; this is the bulk of the front-end effort.
- The hand-written CSS is large and global; it is carried over with its existing complexity instead of being modernised.
- Client-rendered pages show loading states the demo never had; skeletons must be designed.
- Little use is made of React Server Components, so some Next.js benefits are left on the table.

## Alternatives considered

- **Keep Redux with RTK Query.** Viable. Rejected: once the workspace slice is gone nothing else needs Redux, and TanStack Query is the smaller dependency.
- **Server components and server actions for data.** Rejected: the Next.js server would become a second backend in front of NestJS, duplicating auth and blurring the API boundary.
- **Vite single-page app instead of Next.js.** Reasonable for a client-only app. Rejected: the stack decision (D-09) names Next.js and the demo code ports with least change.
- **Adopt a component library (shadcn/ui, MUI) and redesign.** Rejected for v1: it would reopen a design the client has already signed off.

## Related

- ADR-0001, ADR-0007, ADR-0011, ADR-0013, ADR-0017
- Documents 02 (screens), 05 (front-end architecture), 07
- NFR-USE and NFR-PERF categories; Q-19, Q-22
