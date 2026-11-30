# 12. Data migration and cutover

This document describes how the shop's real data gets into the production system and how the shop switches over to it.

**Demo data is not migrated.** Everything entered in the demo lives in one browser's local storage, was created to confirm the workflow, and has no place in production. Production starts empty and is loaded only from the sources below.

## 1. What is loaded

| Data | Loaded? | Source | Method | Question |
|---|---|---|---|---|
| Business settings (name, address, phone, logo, warranty text, terms) | Yes | Client | Typed in Settings by the Owner | — |
| Users | Yes | Client | Created in Settings by the Owner | Q-16 |
| Invoice prefix and next number | Yes | Client | Set in Settings | Q-15 |
| Suppliers | Yes | Client list | CSV import | — |
| Catalog (brands, models, variants) | Yes | Client list, or derived from the stock sheet | CSV import | — |
| Stock on hand | Yes `[ASSUMED Q-13]` | Physical count with purchase records | Excel opening-stock import | Q-13 |
| Customers | Optional `[ASSUMED Q-14]` | Client list if one exists | CSV import | Q-14 |
| Past sales, invoices and returns | No `[ASSUMED Q-14]` | — | Paper or old records stay as they are | Q-14 |
| Supplier or customer balances | No | — | Not part of v1: every transaction is paid in full | — |

Imports are run by the developer with the Owner, from an Owner-only import screen. Every import is recorded in the audit history.

## 2. Import rules common to all files

- Each import has two steps: **Dry run**, which validates the whole file and changes nothing, then **Import**, which is enabled only when the dry run has zero errors.
- An import is all-or-nothing. If any row fails, nothing is saved.
- The dry run produces an **error report** (downloadable as Excel): sheet, row number, column, the value found, and what is wrong. It also lists warnings that do not block the import.
- Text is trimmed and repeated spaces collapsed. Matching of names is case-insensitive.
- Mobile numbers are normalised before checking: spaces and `( ) + . -` removed, a leading `880` replaced with `0`. A valid number matches `01[3-9]` followed by 8 digits.
- Money is entered in taka with at most 2 decimals and stored as whole poisha.
- Dates are `DD/MM/YYYY` or Excel dates, and may not be in the future.
- Running the same file twice does not create duplicates. Master-data files report every row as already present. An opening-stock file that was already imported is refused outright, because the system remembers the fingerprint of every imported file.
- Limits: 5 MB and 5,000 data rows per file. A larger stock is split into several files; each is imported and reconciled on its own.
- Every attempt, including dry runs and failures, is kept in the import history with its status, counts and error report.

## 3. Master data load

### 3.1 Suppliers (CSV)

| Column | Required | Rule |
|---|---|---|
| `name` | Yes | Unique, ignoring case |
| `mobile` | Yes | Valid Bangladesh mobile; unique after normalisation |
| `address` | Yes | Not blank |
| `contact_person` | No | |
| `notes` | No | |

Loaded into `suppliers`. All are created active.

### 3.2 Catalog (CSV, one row per variant)

| Column | Required | Rule |
|---|---|---|
| `brand` | Yes | Created if new; unique ignoring case |
| `model` | Yes | Created if new; unique within the brand |
| `rom` | Yes | For example `256 GB` |
| `ram` | Yes | For example `8 GB` |
| `color` | Yes | |
| `region` | No | |
| `model_code` | No | Unique when given |
| `suggested_price` | No | Zero or more |

Loaded into `brands`, `models` and `variants`. A variant is unique by model, ROM, RAM, colour and region. New ROM, RAM, colour and region values are added to `attribute_values` so they appear as suggestions.

The catalog file is optional: the opening-stock import creates any brand, model or variant it needs.

### 3.3 Customers (CSV, optional)

| Column | Required | Rule |
|---|---|---|
| `name` | Yes | |
| `mobile` | Yes | Valid Bangladesh mobile; unique after normalisation |
| `address` | Yes | Not blank |
| `email` | No | Valid format when given |
| `notes` | No | |

Loaded into `customers`. Rows without a valid mobile or an address are reported as errors; the client either fixes them or removes them from the file. Such customers can be registered at their next purchase.

## 4. Opening-stock import

### 4.1 How it is recorded

Stock the shop already owns is loaded as an **opening-stock batch**. It is not a purchase: the shop did not buy these phones on go-live day and did not pay for them on that day, so the system records neither a purchase nor a payment.

| Record | Value |
|---|---|
| `import_batches` | One per file: batch number `OPN-…`, stock-count date, file fingerprint, row counts, total cost |
| `devices`, `device_imeis` | One device per row: status In Stock, source "opening stock", linked to the batch, with its cost, target price, **its own acquisition date** and, when known, its supplier |
| `device_events` | "Opening stock" for each device, dated on its acquisition date |
| `purchases`, `purchase_lines`, `payments` | **None** |
| `audit_log` | One entry for the import, plus one for each supplier or catalog item it created |

Consequences the client should know:

- The Daily Payment Summary and the Purchase Report show only real purchases and real money. Opening stock appears in neither.
- Stock value, Stock Summary and Stock Aging include opening stock from the first day, marked with its batch number.
- Stock age is counted from the acquisition date in the file. Enter the real date a phone was bought so the Stock Aging report is meaningful; if it is left empty the stock-count date is used.
- A phone loaded without a supplier cannot later be returned to a supplier through the system `[ASSUMED Q-25]`.
- The cost of every phone must be given. The system does not estimate or invent a cost; a row without one is rejected `[ASSUMED Q-25]`.

### 4.2 Excel template

One sheet, `Stock`, one row per physical phone.

| Column | Required | Rule |
|---|---|---|
| `supplier_name` | No `[ASSUMED Q-25]` | When given, must match a loaded supplier, ignoring case, or be accompanied by mobile and address. Leave empty only when the supplier is truly unknown |
| `supplier_mobile` | Only for a new supplier | If the supplier is not yet loaded, mobile and address must be given and the supplier is created |
| `supplier_address` | Only for a new supplier | |
| `brand` | Yes | Created if new |
| `model` | Yes | Created if new |
| `rom` | Yes | |
| `ram` | Yes | |
| `color` | Yes | |
| `region` | No | Needed only to tell apart variants that differ by region |
| `imei_1` | Yes | Exactly 15 digits, valid Luhn check digit, entered as text |
| `imei_2` | No `[ASSUMED Q-09]` | Same rule; must differ from `imei_1` |
| `cost` | Yes | What the shop paid for this phone. Greater than 0, at most 2 decimals |
| `target_price` | Yes | Greater than 0 |
| `acquired_on` | No | The date the shop obtained this phone. May be any date up to the stock-count date. Defaults to the stock-count date |

The template formats the IMEI columns as text so spreadsheets do not turn them into rounded numbers. The import rejects an IMEI that arrives in scientific notation.

### 4.3 Validation

Errors (block the import):

| Check | Message states |
|---|---|
| Required cell empty | Which column |
| IMEI not 15 digits or fails the check digit | The value found |
| IMEI repeated in the file, in either column | Both row numbers |
| IMEI already recorded in the system, in either slot | The existing device |
| Supplier not found and no mobile or address given | The supplier name |
| New supplier's mobile invalid or already used by another supplier | The mobile |
| Supplier, brand, model or variant exists but is inactive | Which record |
| Cost missing, or cost or target price not a positive amount with at most 2 decimals | The value found |
| Acquisition date invalid, in the future, or after the stock-count date | The value found |
| File larger than 5 MB or more than 5,000 rows | The limit |
| File already imported | The earlier batch number and date |

Warnings (shown, do not block):

| Check | Why |
|---|---|
| Target price below cost | Likely a typing error |
| Cost more than 5 times, or less than a fifth of, the median for the same variant | Likely a missing or extra digit |
| Supplier left empty | The phone cannot be returned to a supplier later |
| Acquisition date left empty | Stock age will count from the stock-count date |
| A new brand, model or variant will be created | So misspellings are noticed before they become catalog entries |
| Model name differs from an existing one only by spacing or punctuation | Possible duplicate |

### 4.4 Dry-run summary

The dry run ends with a summary the Owner signs off before import:

- Rows read, rows valid, errors, warnings
- Phones per supplier and total cost per supplier, with "no supplier" as its own line
- Phones per brand and model
- New suppliers, brands, models and variants that will be created
- Total phones and total cost (which becomes the available stock value)

## 5. Users, settings and invoice numbering

Done by the Owner on the production system, with the developer present.

| Step | Detail |
|---|---|
| First Owner account | Created by the first deployment; the Owner changes the password at first login |
| Business details | Name, contact number, shop address, logo (PNG, JPEG or WebP up to 2 MB) |
| Invoice text | Warranty text, invoice and return terms |
| Payment methods | Cash is always on; choose whether Bank transfer and Mobile wallet are accepted |
| Inventory settings | Low-stock threshold (default 3); aging bands (default 30, 60, 90 days) |
| Staff accounts | One per person `[ASSUMED Q-16]`; "Allow purchase entry" where needed; each user sets their own password at first login |
| Invoice prefix and next number | Client's choice `[ASSUMED Q-15]`; default prefix `BT` and next number `01001`. Must be higher than any number already used on paper with the same prefix. Print one test invoice in staging to confirm the format |

## 6. Cutover

### 6.1 Timeline

Day 0 is the first day of trading on the new system. The stock count and import happen after closing on the day before.

```mermaid
flowchart LR
  a[Day −14: templates and staging access given to client] --> b[Day −10: client returns supplier, catalog and customer files]
  b --> c[Day −7: rehearsal import in staging, errors fixed]
  c --> d[Day −5: staff training on staging]
  d --> e[Day −3: production settings, users and master data loaded]
  e --> f[Day −1 evening: shop closes, physical stock count, opening-stock import, reconciliation]
  f --> g{Sign-off by Owner?}
  g -->|Yes| h[Day 0: first sale on the new system]
  g -->|No| i[Roll back: trade the old way, fix, set a new date]
  h --> j[Day 0 to Day +7: daily check with developer]
  j --> k[Day +14: acceptance]
```

### 6.2 Checklist

Before cutover day:

- [ ] Go-live readiness checklist in [11-deployment-operations.md](11-deployment-operations.md) complete
- [ ] UAT signed off in staging ([10-test-strategy.md](10-test-strategy.md))
- [ ] Q-13, Q-14 and Q-15 answered
- [ ] Rehearsal import of the client's real files passed in staging with zero errors
- [ ] Staff trained; each has logged in to staging
- [ ] A4 invoice printed on the shop's printer from staging and approved
- [ ] Barcode scanner tested on the purchase form, IMEI search and stock verification
- [ ] Production settings, users, suppliers, catalog and customers loaded and checked by the Owner
- [ ] Pre-numbered paper outage book at the counter and the outage procedure (document 11 §11) rehearsed once with the Owner

Cutover evening (Day −1), in order:

1. Shop closes. No more sales the old way after this point.
2. Count the stock physically and complete the Excel template. Scan IMEIs; do not type them.
3. Take a database snapshot named `pre-opening-stock`.
4. Run the dry run. Fix every error in the file and repeat until there are none. Review the warnings.
5. Owner checks the dry-run summary against the count sheet and approves.
6. Run the import.
7. Run the reconciliation in section 7.
8. Owner signs the reconciliation record.
9. Take a database snapshot named `go-live-baseline`.

Day 0 and after:

- [ ] Developer present or on call for the first trading day
- [ ] First sale, first purchase and first printed invoice checked by the Owner
- [ ] End of day 0: sales in the Sales report match the cash, bank and wallet takings
- [ ] Days 1–7: daily five-minute check of the nightly reconciliation result and the backup report
- [ ] Day 14: acceptance meeting; open issues logged

## 7. Reconciliation after import

All checks must pass before sign-off. Counts come from the Stock Summary report and the import record.

| Check | Expected |
|---|---|
| Devices In Stock | Equals valid rows in the file and the physical count |
| `device_imeis` rows | Equals the number of IMEI 1 values plus IMEI 2 values in the file |
| Available stock value (Stock Summary) | Equals the sum of `cost` in the file and the batch's recorded total, to the poisha |
| Total target price | Equals the sum of `target_price` in the file |
| Opening-stock batch | One per file; its device count and total cost equal the file |
| Acquisition dates | Oldest and newest date in Stock Aging match the file |
| Purchases and payments | None were created: the Purchase Report and Daily Payment Summary are empty |
| Phones per model | Matches the dry-run summary |
| Suppliers, brands, models, variants created | Match the dry-run summary |
| Customers loaded | Equals valid rows in the customer file |
| Spot check | The Owner picks 20 phones from the shelf, scans each in IMEI search, and confirms model, supplier, cost and target price |
| Stock verification | A full scan of the shelf in the Stock verification screen shows zero missing and zero unexpected |
| Integrity job | The nightly reconciliation job, run by hand, reports zero mismatches |
| Next invoice number | Shows the agreed starting number |

The signed record lists each figure, who checked it and when. It is kept with the project documents.

## 8. Rollback

| When | Trigger | Action |
|---|---|---|
| During import | Dry run cannot be made clean, or the import fails | Nothing was saved. Fix the file and run again. If it cannot be fixed that evening, postpone go-live; the shop trades the old way next day |
| After import, before the first sale | Reconciliation fails | Restore the `pre-opening-stock` snapshot, correct the file, import again |
| Day 0, system unusable | Fault that cannot be fixed within 1 hour | Follow the outage procedure in document 11 §11: trade from the paper outage book, then the Owner enters each paper sale as an outage sale with its real date |
| Days 1–14, serious fault | Wrong totals, lost data, or repeated outages | Decide with the client: fix forward, or stop using the system. If stopped, export the Sales, Purchase and Stock Summary reports to Excel so no trading record is lost, and trade on paper until a new date is set |

A phone imported by mistake, or with a wrong cost, is corrected after go-live by a stock adjustment (write-off), or by a supplier return when it has a supplier `[ASSUMED Q-24]`. Before the first sale it is simpler to restore the snapshot and import a corrected file.

## 9. Responsibilities

| Task | Client (Owner) | Developer |
|---|---|---|
| Supply supplier, catalog and customer lists | Does | Supplies templates, checks files |
| Physical stock count and stock sheet | Does | Assists on the evening |
| Dry runs and imports | Approves the summary | Runs them |
| Settings and user accounts | Enters | Assists |
| Reconciliation | Checks and signs | Prepares the figures |
| Go or no-go decision | Decides | Advises |
