# Brothers Telecom - shop management frontend

Browser-local shop management built with Next.js, React and TypeScript. The design reference in `s1/` remains unchanged and is excluded from application checks.

## Run locally

Use Node.js 22.12 or newer and npm:

```sh
npm ci
npm run dev
```

Open **http://localhost:3000**. On Windows PowerShell, use `npm.cmd` if your execution policy blocks `npm.ps1`. No backend credentials or environment variables are required. Fonts are bundled locally.

## Immediate-payment workflow

Every new purchase is paid in full in **Cash**. Every new sale is paid in full using the selected **Cash**, **Bank transfer** or **Mobile wallet** method. There are no credit sales, deferred supplier payments, collections, opening balances or supplier advances. Non-cash sale payments need only a method; account and transaction tracking fields are not required. No payment is processed online.

**New purchase** has two boxes:

- **Supplier details:** Supplier name, Mobile number, Address, Purchase date and Bill number.
- **Mobile details:** Brand, Model, ROM, RAM, Color, IMEI, Purchase rate and Target price for each phone.

Select or type a supplier and product details. All listed fields are required; mobile numbers must be valid Bangladesh numbers. Each Add phone row represents one physical phone. Quantity is derived from the rows. IMEIs require 15 digits, a valid checksum and uniqueness across current and historical devices. Supplier, brand, model, variant, stock and the full Cash payment save atomically. Region is optional in the catalog and is not requested on this form.

**Target price belongs to the individual IMEI**, independently of the catalog's suggested selling price. It appears in stock/device views and exports. Two phones with the same variant may have different target prices.

**New sale** has three boxes:

- **Customer details:** Customer name, Customer number and Address, all required. Select an existing contact or enter a new one.
- **Mobile details:** Type or paste an IMEI directly into its input to filter available phones. Choose a matching suggestion to fill Brand, Model, ROM, RAM and Color from saved inventory, then enter Price manually. Product fields can also be selected in sequence. Editing the IMEI clears its device selection until another suggestion is chosen. Add another row for additional phones.
- **Payment method:** Method, Subtotal price, Discount amount and Total price.

Changing a product selection clears dependent product fields while retaining the IMEI. A mismatch blocks invoice preview until you restore details from the IMEI or select another phone. Already selected IMEIs are unavailable in other rows. Selling prices start blank and remain manually editable when switching IMEIs. The single invoice discount is an amount, defaults to zero, and must be below the subtotal. It is allocated across device lines in integer poisha so profits, returns, invoices and reports reconcile. Sales use today's date in Asia/Dhaka.

**Preview invoice** validates a staged transaction without saving records or changing stock/numbering. **Back to edit** retains the draft. **Confirm sale** rechecks the account and workspace snapshot and saves once. The posted invoice has explicit print and PDF download actions; printing and downloads never change records.

## Connected pages and refunds

Purchases update supplier history, the catalog and inventory. Sales update customer history, stock, payment history, reports and profits. Payment history remains read-only. Removed customer-dues and supplier-dues report URLs redirect to sales and purchase reports respectively.

Customer returns refund the eligible amount already paid and quarantine the phone pending inspection. Supplier returns require a settled purchase and record an immediate refund. Cancelling an eligible sale refunds net receipts and restores stock. Linked exchanges use a separately paid replacement sale. Purchase-total amendments and standalone payment/collection commands are disabled.

Owner access includes costs, suppliers, reports, refunds, stock actions and settings. Staff can sell available phones and maintain customer contacts; financial histories and other sellers' invoices remain restricted. Account switching is a local simulation.

## Storage and starting fresh

Business data is saved in `localStorage` under **`brother-telecom-workspace-v1`**. Each browser profile and origin has a separate workspace. New browsers start empty. The older `brother-telecom-demo-v1` key is never read or changed. No sample activity is inserted by the application.

For this workflow transition, use **Settings → Workspace data → Reset workspace** and confirm the reset. Export any records you need first. Reset removes business records and histories while retaining business settings, accounts, permissions, invoice numbering and tab preferences. **Opening or updating the application never resets records automatically.** Older snapshots remain readable, including devices without target prices, until an explicit reset.

Storage failures do not claim success or commit partial records. Invalid saved snapshots are not automatically overwritten. Refreshes and cross-tab changes retain committed data.

## Layout and preferences

Both forms share responsive field grids and stack on phones. Standard dropdowns and calendars support keyboard navigation. Use Manage tabs on other modules to choose visible sections; preferences save per account separately from business data. Reset workspace retains them. Stock aging remains available; credit-related settings and reports have been removed.

Screens from 1024px to 1920px use compact desktop sizing, including Full HD laptops. Wider screens also use it when viewport height is 900px or less. The compact workspace has a 224px sidebar (56px collapsed), 48px header, 16px page titles, 30px inputs, 28px buttons, and 10px card padding. Dialogs and floating menus share the same sizing. Mobile controls and spacious large-monitor layouts retain their original sizing; browser zoom and CSS scaling are not used.

At 1366 × 768, all five dashboard metrics fit in one row. In compact layouts, purchase and sale details appear beside a 280px checkout summary once the workspace has 900px of usable width. Spacious layouts retain the 310px summary and 960px threshold. The summary follows scrolling only when its full height fits on screen; smaller workspaces stack it beneath the details. Normal vertical scrolling remains available, and field grids adapt to the actual column width, including when navigation is collapsed. Invoice print and PDF dimensions are unchanged.

Invoice previews, A4 printing and Download PDF share the same customer-facing document. PDFs retain selectable text, embedded Outfit fonts, proportional logos and repeated headers across pages. The font license is in `public/fonts/OFL.txt`.

The official artwork comes from `public/Brothers Telecom BT Vector Logo.png`, preserved unchanged. Cropped logo and BT symbol assets live in `public/branding/`; shared branding constants and `BrandLogo` keep application screens, browser icons, historical invoices and new documents consistent. Existing business names and invoice snapshots remain unchanged. Legacy uploaded logos stay readable in storage but cannot override the official artwork. Settings shows an official preview instead of upload controls. PDF generation fetches bundled PNG bytes and allows retry if required artwork is unavailable. Purchase and report printouts have a shared logo header; Excel adds a branded first row and freezes its table headings on row two. CSV exports remain plain tables. The web manifest provides icons without offline behavior.

## Verification

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

Browser tests use installed Google Chrome. Set `PLAYWRIGHT_EXTERNAL_SERVER=1` to reuse a running server; `PLAYWRIGHT_BASE_URL` optionally supplies its address when it uses another port. Fixtures in `tests/fixtures` are explicitly loaded by populated tests and never imported by application initialization. Review screenshots are written to ignored `artifacts/`; update visual baselines only after reviewing intentional changes.

This remains a frontend simulation with browser-local persistence. It has no shared database, real authentication, server authorization or remote payment integration. Production hosting and backend infrastructure are separate work.
