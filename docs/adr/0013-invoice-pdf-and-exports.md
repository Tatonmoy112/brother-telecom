# ADR-0013: Invoice PDF and exports

**Status:** Accepted (2026-11-29)

## Context

The demo produces three kinds of output, all in the browser:

- **Invoice.** `src/lib/invoice-document.ts` builds a document model from the sale's snapshot (business details, customer, lines, totals, payment history). `src/components/invoice.tsx` renders it on screen and for browser print; `src/lib/invoice-pdf.ts` renders the same model to an A4 PDF with jsPDF and embedded Outfit fonts. Browser tests check that the PDF text is selectable and matches the screen.
- **CSV.** `src/lib/export.ts` writes UTF-8 with a BOM and escapes cells that could be read as formulas. Staff exports omit cost and supplier columns; staff cannot export sales at all.
- **Excel.** Reports only, via exceljs.

The client confirmed the invoice layout as rendered by this code. In production the invoice must never expose cost, supplier or profit, and exports must not be a way around permission filtering (ADR-0011).

## Decision

**Invoice**

- `GET /sales/:id/invoice` returns the **invoice document JSON**, built on the server by the builder ported to `packages/domain` from `invoice-document.ts`. It is built only from the sale's stored snapshot and its payments, so an old invoice never changes when settings or the customer are edited. It contains no cost, supplier or profit fields for any caller.
- The browser renders that JSON three ways with ported demo code: on screen, for print (print CSS), and as a PDF with jsPDF.
- `POST /sales/preview` returns the same document shape, marked "not yet saved", so the preview and the final invoice share one renderer.
- The logo is referenced by file ID and fetched from file storage (ADR-0014), not embedded in the sale row as the demo does.
- Layout is A4 only.

**CSV and Excel**

- Generated **on the server**, by the same query and the same field filtering as the matching list or report endpoint, selected with `?format=csv` or `?format=xlsx` (or an `Accept` header).
- CSV keeps the demo's conventions: UTF-8 BOM, formula-injection escaping, money as taka with two decimals under "… BDT" headers.
- Excel uses exceljs with streaming output.
- Exports apply the current filters and include all matching rows, not just the visible page. A row cap protects the server; exceeding it returns an error asking for a narrower date range.
- Each export is permission-checked like its screen: the sales export needs `reports.view`; cost and supplier columns need `cost.view`.

**Print.** Reports and the purchase summary print from the browser with print CSS, as in the demo, printing all rows.

## Consequences

**Good**
- The confirmed invoice layout and its tests carry over almost unchanged.
- The server needs no headless browser or PDF toolchain, keeping the image small and the single VM lightly loaded.
- A staff member cannot obtain hidden columns by requesting an export.
- Print, PDF and screen cannot drift apart, because they render one document model.

**Bad**
- The server cannot produce a PDF by itself, so it cannot email or message an invoice without a browser in the loop.
- PDF output depends on the user's browser running jsPDF; old or locked-down browsers are a support risk (browser support is fixed in NFR-USE).
- The jsPDF bundle and fonts are downloaded on first use (loaded on demand, as in the demo).
- PDFs are regenerated on each download and are not archived as files; the stored snapshot is the record.

## Alternatives considered

- **Server-side PDF with a headless browser.** Rejected for v1: heavy memory use on a small VM and a second rendering path to keep identical to the screen. Recorded as the route to take if invoices must be sent by WhatsApp or email.
- **Server-side PDF with a PDF library (pdfkit, pdfmake).** Rejected for v1: the layout would be rewritten and re-approved.
- **Client-side CSV and Excel, as the demo.** Rejected: the browser would need the unfiltered data, and large exports would load every row into memory.
- **Store generated PDFs.** Rejected: storage and versioning cost with no requirement behind it.

## Related

- ADR-0001, ADR-0011, ADR-0012, ADR-0014, ADR-0016
- Documents 03 (invoice content, export columns), 07 (format negotiation), 10 (invoice PDF tests)
- FR-SAL and FR-RPT requirements; Q-01 (tax on invoices), Q-18 (printers)

## Amendment, 2026-11-30: who may export

Every export requires `cost.view` (reports: `reports.view`) and a recent step-up. Staff have no exports (decision D-25). Exports are capped at 100,000 rows and 10 per 10 minutes per user, and must be requested from the application itself (`Sec-Fetch-Site: same-origin`). The invoice **preview** cannot be printed or saved as PDF and carries a watermark.
