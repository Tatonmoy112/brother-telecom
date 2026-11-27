# Brother Telecom — interactive frontend demo

A browser-local mobile shop management demo built from the functional specification in `docs/` and the design language of `s1/`. The reference project is preserved and excluded from application checks.

## Run locally

Use Node.js 22.12 or newer and npm. From this directory:

```sh
npm install
npm run dev
```

Open **http://localhost:3000**. On Windows PowerShell, use `npm.cmd` if your execution policy blocks `npm.ps1`.

For a production build:

```sh
npm run build
npm start
```

There are no environment variables, backend credentials or database setup steps. The Outfit fonts are bundled locally. Runtime transactions, reports, Excel exports and PDFs do not call a business backend.

## Accounts and reset

- **Owner — Arif Rahman:** all eight modules, costs, supplier balances, profit, corrections, returns and settings.
- **Sales Staff — Nadia Akter:** inventory, checkout, their sales and customer invoices. Costs, supplier dues, profit reports and sensitive actions are restricted.
- Switch accounts using the role selector in the topbar. Additional users and purchase access can be configured in Settings.
- **Settings → Workspace data → Reset workspace** restores the starting records, settings and relative dates.
- Changes persist in this browser under `brother-telecom-demo-v1`. A different browser or device has an independent dataset. Clearing site data removes demo changes.

## Client walkthrough

1. Choose **Continue as Owner**. Show the six dashboard cards and four daily shortcuts. Date filters change activity metrics; stock and supplier balances show the current position.
2. Open **Inventory → iPhone 17 Pro**. The 256 GB Silver Global variant has ten available devices from five suppliers, two each. Filter a supplier and open an IMEI timeline.
3. Open **New purchase**. Choose Dhaka Mobile House and the 256 GB iPhone variant. Enter quantity **2**, purchase rate **100,000**, and paid amount **120,000**. Use **Fill IMEI fields** to fill valid fictional identifiers. Save. The invoice total is **BDT 200,000** and this purchase's due is **BDT 80,000**.
4. Open **Suppliers → Payment history**. Choose that supplier, enter **BDT 30,000**, and explicitly allocate it to the new purchase. Open the receipt, then the purchase: its due is **BDT 50,000**. The default allocation otherwise pays the oldest unpaid balance first.
5. Open **New sale**. Add one of the original ten iPhones using its IMEI and sell it for **BDT 110,000**. Its cost is **BDT 100,000**, giving **BDT 10,000 gross profit**. Full-payment checkout blocks underpayment; the Owner can instead use Credit sale for a registered customer. Save & Print opens the A4 customer invoice; download its PDF. Reprinting does not post another sale.
6. Check stock: the original ten-device group becomes nine; the selling supplier's group becomes one. Use the **256 GB Silver Global** variant filter if you added other iPhone variants during the presentation.
7. Open the sale detail (remove `/invoice` from its URL), then **Return / exchange**. Verify the physical IMEI and authorize the refund. The device becomes Quarantined. From its device page, choose **Stock action → Release after inspection** with a reason. It becomes saleable again. For an exchange, select the replacement-sale checkbox during the return; the replacement invoice links to that return.
8. Show all eight Reports. Use date/product/supplier/method filters where relevant and download CSV or Excel. Gross profit includes return and cancellation movements on their event dates.
9. Switch to Sales Staff. Show stock and checkout, then demonstrate denied access to `/reports/gross-profit`, `/suppliers` and `/settings`.
10. Return to Owner and use **Settings → Workspace data → Reset workspace** to restore the starting records for the next presentation.

The established-shop seed contains **12 suppliers, 7 brands, 18 models, 40 variants, 250 devices, 60 purchases and 100 sales**. Most added activity spans the last 90 days, with the original older stock retained for aging reports. It includes partial supplier settlements, opening balances, cash/bank/mobile-wallet sales, refunds, inspections, supplier credits and refunds, an exchange, cancellations, a purchase correction, write-offs and recovery. Names, contacts and devices are fictional. The original ten-device walkthrough and first five invoice references are preserved.

Client-facing screens use neutral business wording. This does not change the technical boundaries below: account selection, transactions and persistence remain a local frontend simulation.

## Faster purchase entry

Owners can select an existing supplier or type a new business name directly in **New purchase**. New suppliers have optional contact details and a zero opening balance; use **Create supplier** for opening balances and full setup. Typing a product with no matching active variant opens its details immediately, keeps focus in the search field, and prefills Model. Brand, model, storage, color and region support selecting or typing; RAM and additional product details are optional. **Enter new product details** and the existing dialogs remain available. Unfinished details are retained when switching back to search, and editing Model separately stops the search text from overwriting it.

Inline records are saved together with the purchase. Failed validation or unavailable browser storage creates no partial supplier, catalog, stock or payment records, and the entered form values remain editable. Leaving the page without saving discards inline drafts. The retained Supplier, Model and Variant dialogs save their records immediately when explicitly submitted; a new variant selects the purchase item that opened its dialog. Staff with purchase permission can select existing records but cannot create inline records.

## Existing workspace enrichment

Existing version-1 browser snapshots are enriched once, using optional `seedRevision: 2` metadata and a separate record-ID namespace. Saved records, user edits, accounts, business settings, archived products and historical invoice snapshots are retained. Only the exact old application-generated supplier note is replaced. New invoice numbers advance the configured sequence without overwriting existing invoices. New historical invoices use text branding to avoid copying a large uploaded logo into dozens of seeded snapshots; existing invoice logos and the business logo setting remain unchanged.

The entire enrichment is validated before persistence. Storage is rechecked before committing to retain a newer edit from another tab. If generation or persistence fails, the previous workspace stays available and the original saved bytes are not replaced. Reloading after a successful upgrade does not duplicate activity. **Reset workspace** remains a separate, confirmed action that replaces records, users and settings with the expanded starting dataset.

## Verification

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

Browser tests use installed Google Chrome by default and start a local Next.js server when needed. If running against a server you already started, set `PLAYWRIGHT_EXTERNAL_SERVER=1`. Browser automation stubs the print dialog; A4 print styles and PDF generation remain active in the application. They verify navigation, the purchase/payment/sale workflow, invoice privacy, downloads, persistence, restricted routes, returns/exchanges, inspection, prefilled editing, settings, reset, all-row printing and mobile overflow. Domain tests verify IMEIs, exact-device transitions, integer money, allocations, refunds, ledger reconciliation, one-time enrichment, preservation of edits, storage failure and changes from another tab. Browser checks also cover neutral wording, the migration path, first-use loading time and serialized workspace size.

The responsive suite checks all eight modules and detail views at 320, 360, 390, 480, 768, 820, 1024, 1280 and 1440 pixels. It measures the internal workspace and cards, not just the document, and exercises open dropdowns, populated forms, long text, short dialogs, drawer navigation, invoice scrolling and resized forms. Review images are written to the ignored `artifacts/` directory.

The reference suite also verifies linked record breadcrumbs, role-safe ancestors, consolidated page searches, focus containment/restoration, all settings sections, and the selected `s1` theme dimensions. Reviewed Chrome/Windows screenshot baselines for all eight modules at 390px and 1280px live alongside the browser tests. The screenshot tests fix the demo date and request reduced motion so chart animations do not affect comparisons. Regenerate baselines only after reviewing an intentional visual change: `npx playwright test reference.spec.ts --grep "reviewed reference" --update-snapshots`.

## Architecture

- `src/domain`: typed records, seed fixtures, pure transaction engine and financial selectors. Commands validate on a cloned snapshot before committing any change. Money uses integer poisha; IMEIs use strings.
- `src/store`: Redux state and browser persistence adapter. Feature components submit typed commands through `useDemo().run()`; they do not modify fixtures.
- `src/components`: shared layout, forms, dialogs, tables, searchable selectors, filters and feedback states.
- `src/features`: the eight modules and their connected workflows.
- `src/lib/export.ts`: customer-only PDF snapshots, CSV exports and real `.xlsx` workbooks.

For a backend phase, replace the browser command/persistence adapter with a typed API service. Retain domain interfaces, UI, scenario tests and invoice contracts. Revalidate all business rules and permissions on the server; browser checks are only a demo of intended behavior.

Responsive layouts use the remaining workspace width: transactions have a side summary from 960 pixels of available space, while paired form fields collapse below approximately 600 pixels. The sidebar becomes a drawer below 1024 pixels. Summaries stick only when they fit the scrolling workspace. Search results render through `FloatingPanel` to escape card clipping while retaining dialog boundaries; tables scroll within their own containers on screen and remain complete when printed.

The shared page toolbar uses `s1`'s white card, 20px title and linked breadcrumbs. `PageToolbarProvider` lets a feature's existing `Toolbar` render its controls in that header without moving its filtering state or changing exports. Breadcrumb labels resolve current mock records; restricted ancestors are omitted for staff. The sidebar measures 288px expanded and 64px collapsed. On phones, use the search icon in the topbar to open IMEI search.

## Boundaries

This is a single-shop, single-location, BDT/Asia-Dhaka frontend demonstration. It has no real authentication, payment processing, encrypted backup, shared database or guaranteed cross-tab/concurrent-user locking. It rereads stored state before posting to catch stale selections, but this does not replace database transactions and row locking.

Supplier advances are optional, explicitly enabled by the owner, and separately identified. Supplier credits are limited to the original purchase's unpaid amount; supplier refunds apply to settled purchases. Opening balances cannot be silently overwritten, referenced catalog records are deactivated instead of deleted, and posted transactions retain their references and history.

Expenses, split payments, thermal printing, trade-ins, tax calculation, bulk migration tooling and purchase-document storage are deferred as agreed. A future production delivery must include secure accounts, server authorization, relational constraints, concurrency controls, backup/restore verification and the client's final warranty, return and tax policies.


## Customers and credit sales

Customers is the eighth module. Search by name/mobile in New sale, select an existing contact, or type an unmatched contact to enter details inline. These contacts are committed atomically with the sale. Explicit New customer / Edit customer dialogs save independently. Bangladesh mobile formats normalize to `01XXXXXXXXX`; a mobile identifies one registration, while names never merge identities. Anonymous walk-ins remain available for fully paid sales.

For the credit walkthrough, use an original BDT 100,000 iPhone and set its selling price to BDT 110,000. Select a registered customer with a valid mobile, choose **Credit sale**, enter a repayment date and BDT 60,000 received. The invoice immediately records BDT 10,000 gross profit and BDT 50,000 due. Use **Collect payment** directly on the customer row in **Customers**, or on the unpaid invoice row in **Sales history**, and record BDT 30,000. Customer rows default to oldest-unpaid allocation; sales rows preselect that invoice. The same action remains available inside customer profiles and unpaid invoices, including settlement of inactive customers' existing dues. The receipt, invoice, profile, dashboard and Customer Dues / Aging report now show BDT 20,000 remaining. Later collections add no revenue.

Customer profiles provide Overview, Sales, Ledger and Payments. Collections default to oldest unpaid invoices; a specific invoice can be selected. Overpayments, future dates and dates earlier than an affected invoice's latest settlement are rejected. Receipts preserve the contact, business and balance snapshots at collection time. Returns first credit the same invoice's unpaid balance, then refund eligible net collections. Cancellation clears due and refunds actual collections, including later receipts. Exchanges preserve independent linked settlements.

Staff can maintain customer contacts and see only their own customer sales and invoices. Customer balances, ledgers, collection receipts, financial exports and credit posting are Owner-only. These are frontend permission demonstrations; real authorization still belongs on the server.

The independent customer migration retains storage version 1 and the existing storage key. It links historical sales by normalized mobile where identifiable, keeps name-only contacts separate and leaves anonymous walk-ins unlinked. Original customer/business invoice text, money and references remain unchanged; historical fully paid invoices acquire no debt. Migration validates before saving, rechecks for newer storage and retries, and leaves the original workspace intact on write failure. Refreshes never duplicate customers or ledger entries. No customer advances, opening balances, credit limits, interest or installment schedules are included.
