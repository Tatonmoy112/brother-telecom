# Brother Telecom — shop management frontend

A browser-local frontend built from the functional specification in `docs/` and the design language of `s1/`. The reference project remains unchanged and is excluded from application checks.

## Run locally

Use Node.js 22.12 or newer and npm:

```sh
npm install
npm run dev
```

Open **http://localhost:3000**. On Windows PowerShell, use `npm.cmd` if your execution policy blocks `npm.ps1`.

```sh
npm run build
npm start
```

No environment variables, backend credentials or database setup are required. Outfit fonts are bundled locally.

## Clean workspace and browser storage

Every new browser starts with **no suppliers, customers, brands, models, variants, stock, purchases, sales, payments or histories**. Brother Telecom branding, payment methods, product attribute choices, invoice defaults and Owner/Staff access remain available. Set your shop address and contact number in Settings; no fictional contact details are prefilled.

Records are saved in `localStorage` under **`brother-telecom-workspace-v1`**, with state version 1. They survive refreshes, browser closure and project/server restarts. Each browser profile and site origin has its own workspace; `localhost` and `127.0.0.1` do not share records. Clearing site data removes local records.

The previous **`brother-telecom-demo-v1`** key is neither read nor modified. Its former sample activity and any previous edits remain untouched. No automatic import or enrichment runs when opening or refreshing the application. New workspace records arise only from user actions.

**Settings → Workspace data → Reset workspace** clears suppliers, customers, products, stock, transactions, payments, ledgers and histories after confirmation. Business settings, users, permissions and the next invoice number are retained. Export needed reports first; this clears the current workspace's records permanently. It does not clear the previous storage key.

If storage is full, denied or unreadable, the app reports the problem and does not claim changes were saved. Failed transactions do not create partial suppliers, products, customers, devices or payments. Invalid saved snapshots are not automatically overwritten.

## Accounts and permissions

- **Continue as Owner:** all eight modules, purchase costs, supplier balances, customer credit/collections, profits, corrections, returns and settings.
- **Continue as Sales Staff:** stock, checkout, their own sales and basic customer contacts. Costs, dues, financial exports and Owner actions remain restricted.
- Open the profile menu in the topbar to **Switch account** or **Sign out**. Account choices display both name and role. Configure account names, permissions and additional users in Settings.

Account switching is local simulation, not production authentication.

## Client walkthrough from an empty shop

1. Continue as Owner. Show zero dashboard totals, empty lists and the available actions. Configure business contact information if needed.
2. Open **Inventory → New purchase**. Follow **Supplier & purchase → Phones being received → Payment details**. Search/select an existing supplier or enter business and contact details in the visible fields. Each numbered product item has its own select-or-type search, visible product details, and device cards for IMEIs, condition, serial and warranty. Existing supplier/product details are read-only; use **Edit supplier** or **Enter new product details** explicitly. RAM, model code, suggested selling price and additional attributes stay visible. Bulk IMEIs apply only when **Apply IMEIs** is clicked.
3. Enter quantity **2**, **Purchase rate 100,000**, and **Paid at purchase 120,000** in Payment details. Discount, incidental costs, payment reference and payment-method radio choices are visible there; the summary shows calculated totals only. Enter valid unique IMEIs, or explicitly choose **Fill IMEI fields** to generate valid fictional identifiers for the presentation. Nothing is generated automatically. Save: total **BDT 200,000**, supplier due **BDT 80,000**, stock **2 devices**.
4. Open **Suppliers → Payment history**, select that supplier and record **BDT 30,000**. The receipt, supplier ledger and purchase show **BDT 50,000 due**.
5. Open **New sale**. Use the single stock search to find a received phone by brand, model, variant or either IMEI. Choose Add phone from the visible list, or scan an exact IMEI and press Enter. Enter selling price **BDT 110,000**. A fully paid walk-in sale is supported, or select/type a customer with a valid mobile, choose **Credit sale**, enter a repayment date and receive **BDT 60,000**.
6. Choose **Preview invoice** to review the customer document without changing stock, balances or numbering. **Back to edit** preserves the draft; **Confirm sale** saves once and opens the posted invoice. For the credit example, stock becomes **1**, gross profit is **BDT 10,000**, and customer due is **BDT 50,000**. Print or download the PDF; reprinting creates no transaction.
7. In **Customers** or **Sales history**, choose **Collect payment** and enter **BDT 30,000**. Customer rows default to oldest unpaid invoices; invoice rows target the clicked invoice. The receipt, invoice, profile, dashboard and Customer Dues / Aging report show **BDT 20,000 remaining**.
8. Open the sale detail and **Return / exchange**. Verify the device IMEI and reason. A full return in this example reduces due by **BDT 20,000** and refunds the **BDT 90,000** actually collected. The device becomes **Quarantined**, pending inspection before release.
9. Review reports and filtered CSV/Excel exports. Later collections affect payments and receivables without adding revenue. Switch to Staff to demonstrate role restrictions.
10. Refresh or reopen the browser to show that entered records persist. Use the confirmed **Reset workspace** action when you want to clear business records for another presentation.

Supplier and product inline entries save atomically with purchases; typed customers save atomically with sales. Explicit creation dialogs save independently when submitted. Credit requires a registered customer, valid mobile and repayment date. Collections reject overpayments and invalid dates. Returns offset the same invoice's due before refunding eligible net collections. Cancellation and exchanges retain linked history and settlement rules.

## New sale layout

Checkout follows four sections: **Customer details**, **Phones & invoice**, **Payment details**, and **Checkout**. One search replaces the separate model, variant, device and scanner controls. The stock list shows five phones per page with product details, IMEIs, condition, suggested price and an Add phone action. Selected phones appear directly below with price, discount, line total and Remove. Partial text searches never add a phone automatically.

Name, mobile, email, address and notes stay visible. Leave all blank for a walk-in, enter details directly for a new contact, or search/select an existing customer. Existing contact fields are read-only; Edit customer opens explicit profile maintenance. New customer drafts save atomically with the sale. Internal customer notes remain excluded from invoices.

Payment terms and configured payment methods use radio choices. Sale date, received amount, repayment date, cash tendered and payment reference stay visible. Repayment date is disabled outside credit mode; cash tendered is disabled for non-cash methods. Inactive values are excluded from settlement. Only Owners can post credit. Checkout follows Payment details at every width and contains totals plus Preview invoice. The preview offers Back to edit and Confirm sale; saving opens the posted invoice with explicit print/download actions.

## Verification

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

Browser tests use installed Google Chrome. Set `PLAYWRIGHT_EXTERNAL_SERVER=1` to use an already running server. Print dialogs are stubbed in automation; print layouts and PDF downloads remain tested.

Populated fixtures live under **`tests/fixtures`** and are loaded explicitly by populated workflow/browser tests. They are never imported by application initialization or shipped through the runtime source dependency graph. Existing reference screenshot baselines remain populated regression checks; clean-start tests separately cover empty modules at 320, 360, 390, 480, 768, 820, 1024, 1280 and 1440px. Review screenshots are written to ignored `artifacts/`.

Domain and browser coverage includes empty initialization, old-key isolation, schema compatibility without sample enrichment, persistence, reset preservation, storage failure, cross-tab updates, financial reconciliation, atomic inline creation, permissions, lifecycle transitions, invoices, exports and responsive layouts. Update visual baselines only after reviewing intentional changes.

## Architecture and technical boundaries

- `src/domain`: typed records, empty workspace defaults, validations and transaction engine. Money uses integer poisha; IMEIs use strings.
- `src/store`: Redux state, browser persistence, schema compatibility and atomic saves.
- `src/components` and `src/features`: shared UI and eight connected modules.
- `tests/fixtures`: deterministic sample activity used exclusively for verification.

This remains a frontend simulation with browser-local storage. It has no shared database, real authentication, server authorization, remote payments or multi-user transaction guarantees. Role restrictions are interface/domain demonstrations; anyone controlling browser storage can edit it. Production requires server authorization, database transactions, concurrency controls and verified backup/recovery. Tax, expenses, split payments, thermal printing, trade-ins, customer advances, credit limits, interest, installments and automated reminders remain outside this phase. Hosting is a separate task.


## Personal page sections and dropdowns

Use **Manage tabs** beside the section tabs (in the section-navigation area on Settings) on Products, Inventory, supplier/customer profiles, Reports and Settings to choose visible sections. Choices save per account and page type in this browser. The current section stays visible; switch sections before hiding it. **Show all tabs** restores the current group. Direct links can still open hidden sections within your account permissions.

These preferences use `brother-telecom-ui-preferences-v1`, separately from business records. **Reset workspace** retains them. Before a client walkthrough, use **Show all tabs** wherever you want every permitted section available. If browser storage is unavailable, choices apply for the current visit and a message explains that they were not saved.

Standard selects use the same styled option panels as searchable fields. Lists with more than eight options include search. Arrow keys, Home/End, Enter and Escape work with standard menus; searchable and select-or-type fields retain editable text. Escape closes the open menu before closing a parent dialog. Payment and condition choices remain radio controls.


Inventory opens on **All devices** with other sections hidden initially. This default is applied once per account, including accounts with older tab choices. Use **Manage tabs** to show individual sections or **Show all tabs** to reveal all permitted sections. Later choices persist independently of workspace resets; direct section links remain accessible.

Invoice previews, A4 printing and **Download PDF** use the same customer-document fields, settlement date, BDT amounts, and visual design. PDFs retain searchable/selectable text, embedded Outfit fonts and proportional logos; long item/payment tables continue onto additional pages with repeated headers. Generating or reprinting an invoice never changes stock or balances. PDF.js is a test-only dependency for document text and rendered-page verification. The bundled Outfit TrueType fonts are distributed under the license in `public/fonts/OFL.txt`.


### Shared dates, tooltips, and payment tracking

New Sale follows Customer details, Phones & invoice, Payment details, then Checkout. Previewing validates an isolated transaction without persisting it. Confirmation checks the workspace snapshot again; changed stock, business settings or account data requires a refreshed preview. Printing is explicit after posting.

Dates use the shared calendar or manual DD/MM/YYYY entry, with ISO date-only storage. Arrow keys move days/weeks; Home/End move within the week; Page Up/Down change month. Month/year controls, Today and optional Clear are available. Escape closes the calendar before a containing dialog. Tooltips support hover, focus and Escape.

Bank transfers require bank name and transaction ID; mobile-wallet payments require MFS/provider name and transaction ID whenever money actually changes hands. Receiving account numbers, holders and bank branches are optional. Purchases and supplier payments describe the supplier receiving account; sales and collections describe the shop account; customer refunds describe the customer account. Details are captured on individual transactions, with account numbers masked in customer invoices/receipts. No online payment is processed. Existing records without tracking metadata remain valid.

New Purchase omits visible required-field stars, including its creation dialogs; required inputs and domain validation remain enforced.

The sidebar retains the reference 288px/64px desktop widths and becomes a drawer below 1024px. Its navigation scrolls independently on short screens. The header keeps IMEI search and account actions reachable on phones; the footer sits at the bottom of short pages and scrolls naturally on long pages.
