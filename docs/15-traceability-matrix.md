# 15. Traceability matrix

This matrix shows that everything the client confirmed in the demo is carried into the production design, and that every requirement has an endpoint, a table and a test. It is maintained with the documents it links: a change to a requirement updates its row here in the same pull request.

Dispositions: **Kept** (same behaviour), **Changed** (deliberately different; reason referenced), **Deferred** (designed for, not in v1), **Dropped**.

## 1. Demo commands

Source: the `Command` union in `src/domain/types.ts` and the cases of `transact()` in `src/domain/engine.ts`.

| Demo command | Disposition | Business rules | Requirements | Endpoint | Tables | LLD | Tests |
|---|---|---|---|---|---|---|---|
| `purchaseEntry`, `purchase` | Kept; Changed: C-11, C-14, C-17 | BR-PUR-01 to 05, 07; BR-INV-01, 02 | FR-PUR-001 to 010 | API-PUR-02 | `purchases`, `purchase_lines`, `devices`, `device_imeis`, `device_events`, `payments`, `payment_allocations` | 08 §2.1 | TC-PUR-01 to 12, 16 |
| `saleEntry`, `sale` | Kept; Changed: C-23 | BR-SAL-01 to 10 | FR-SAL-001 to 018, FR-SAL-027 to 031 | API-SAL-02, API-SAL-03 | `sales`, `sale_lines`, `devices`, `device_events`, `payments`, `payment_allocations`, `document_counters` | 08 §3.1 to 3.3 | TC-SAL-01 to 15 |
| `customerReturn` | Kept; Changed: C-25 | BR-RET-01 to 05, 08 | FR-RET-001 to 005 | API-RET-01 | `customer_returns`, `sale_lines`, `sales`, `devices`, `device_events`, `payments` | 08 §3.4 | TC-RET-01 to 07, 09 |
| Exchange (demo: `customerReturn` then `sale` with `exchangeReturnId`) | Changed: C-24, C-09 | BR-RET-06 | FR-RET-006 to 009, FR-RET-013 | API-RET-03, API-RET-04 | `customer_returns.settlement`, `sales.exchange_of_return_id`, `sales.exchange_credit_minor` | 08 §3.6 | TC-RET-08, TC-RET-14 to 16, TC-RET-18, TC-SAL-19 |
| `cancelSale` | Kept | BR-RET-07, 08 | FR-RET-010 to 012 | API-RET-02 | `sale_cancellations`, `sale_lines`, `sales`, `devices`, `device_events`, `payments` | 08 §3.5 | TC-SAL-18 to 20 |
| Void of a return (no demo case) | New: C-34 | BR-RET-01 to 05 | FR-RET-014 to 019 | API-RET-05 | `customer_returns` void columns, `payments` kind `customer_refund_reversal`, `sale_cancellations` | 08 §3.7 | TC-RET-19 to 22 |
| Void of a purchase or supplier return (no demo case) | New: C-35 | BR-PUR-01 to 05 | FR-PUR-021 to 025 | API-PUR-06, API-PUR-07 | `purchases` and `supplier_returns` void columns, `devices.status` `voided`, `device_imeis.released_at`, reversal payment kinds | 08 §2.3, §2.4 | TC-PUR-23 to 27 |
| Device correction and target-price change (no demo case) | New: C-36, C-37 | BR-INV-01, 02 | FR-INV-023 to 030 | API-INV-17, API-INV-18, API-INV-19, API-INV-20 | `devices.variant_id`, `devices.target_price_minor`, `device_imeis.released_at`, event `corrected` | 08 §4.4, §4.5 | TC-INV-14 to 17 |
| Sign-in hardening from the edge-case review (no demo case) | New | BR-SAL-07 | FR-AUTH-022 to 026 | API-AUTH-06 to 09, API-AUTH-14, API-AUTH-17, API-SAL-07 | `login_attempts.source`, `sessions.step_up_failures`, `user_backup_codes` | 08 §3.3a, §6 | TC-AUTH-25 to 31 |
| Undo of an opening-stock import; cost and supplier correction (no demo case) | New: C-38 | BR-INV-01, 02 | FR-MIG-013 to 016, FR-INV-025 | API-MIG-04, API-MIG-05 | `import_batches.status` `voided`, `devices.cost_minor`, `devices.supplier_id` | 08 §4.4, §8, §8.2 | TC-MIG-10 to 14, TC-INV-20 |
| `supplierReturn` (refund) | Kept; Changed: C-10 | BR-PUR-06 | FR-PUR-013 to 015 | API-PUR-05 | `supplier_returns`, `devices`, `device_events`, `payments` | 08 §2.2 | TC-PUR-13 to 15 |
| `supplierReturn` (credit) | Deferred | — | SRS §16 | — | `supplier_returns.settlement` reserved | 06 §9 | TC-PAY-03 |
| `adjust` | Kept; Changed: C-10 | BR-INV-03, 04 | FR-INV-014 to 018 | API-INV-09, API-INV-10 | `stock_adjustments`, `devices`, `device_events` | 08 §4.1 | TC-INV-01 to 04, 11 |
| `customer` | Kept; Changed: C-01 | BR-SAL-01, BR-GEN-06 | FR-CUS-001 to 007 | API-CUS-01 to 08 | `customers` | 08 §5 | TC-CUS-01 to 07 |
| `supplier` | Kept; Changed: C-01, C-05 | BR-PUR-01 | FR-SUP-001 to 005 | API-SUP-01 to 09 | `suppliers` | 08 §5 | TC-SUP-01 to 05 |
| `brand`, `model`, `variant` | Kept; Changed: C-02, C-12 | BR-CAT-01 | FR-CAT-001 to 007 | API-CAT-01 to 10 | `brands`, `models`, `variants` | 08 §5 | TC-CAT-01 to 07 |
| `settings` | Kept; Changed: C-12, C-23 | BR-SAL-07, 09; BR-INV-06 | FR-SET-001 to 004, FR-SAL-019 | API-SET-01 to 07 | `business_settings`, `document_counters`, `attribute_values`, `files` | 08 §5 | TC-SET-01 to 07 |
| `user` | Changed: real accounts | BR-AUTH-01 to 05 | FR-AUTH-001 to 013 | API-AUTH-01 to 09 | `users`, `user_permissions`, `sessions` | 08 §5, §6 | TC-AUTH-01 to 14 |
| `pay` | Deferred | — | SRS §16 | — | `payments`, `payment_allocations` ready | 06 §9 | TC-PAY-03 |
| `collectCustomer` | Deferred | — | SRS §16 | — | same | 06 §9 | TC-PAY-03 |
| `amendPurchase` | Deferred | — | SRS §16 | — | — | — | TC-PAY-03 |
| Account pick / switch (`login`) | Dropped; replaced by sign-in | BR-AUTH-01 | FR-AUTH-001 to 004 | API-AUTH-01, 02 | `sessions` | 08 §6 | TC-AUTH-01 |
| `reset` (Reset workspace) | Dropped: C-07 | BR-GEN-05 | FR-SET-004 | — | — | — | TC-AUD-03 |

## 2. Demo cross-cutting mechanisms

| Demo mechanism | Source | Disposition | Production | Tests |
|---|---|---|---|---|
| Integer poisha money | `engine.ts` | Kept | FR-GEN-001; `*_minor bigint` (06 §1); ADR-0008 | TC-SAL-02, TC-RPT-08 |
| Proportional allocation `distribute` | `engine.ts:73-92` | Kept | SRS §13.1; `allocate` (08 §1.1) | TC-SAL-02 |
| IMEI Luhn and uniqueness | `engine.ts:46-58`, `654-688` | Kept | FR-PUR-004; `device_imeis` unique (06 §4.5); ADR-0005 | TC-PUR-05, 06, 16 |
| Mobile normalisation | `customers.ts:11-17` | Kept | FR-GEN-007; CHECK on `phone` | TC-CUS-01 |
| Asia/Dhaka "today" | `customers.ts:5-20` | Kept | FR-GEN-003; `Clock` | TC-SAL-14 |
| No future dates; not before last device event | `engine.ts:396-415` | Kept; Changed: C-14 | FR-GEN-004 to 006; `devices.last_event_on` | TC-PUR-09, TC-INV-03, TC-RET-05 |
| Permission gate per command | `engine.ts:271-284` | Changed: finer permissions | 09; 08 §6.3; ADR-0011 | TC-AUTH-06, 07 |
| Staff see own sales only | `engine.ts:188-190` | Kept | FR-SAL-024; row rule (09); 08 §1.6 | TC-AUTH-09 |
| Cost, supplier, profit hidden from staff | `features/*.tsx` | Changed: enforced on the server | BR-AUTH-04; 07 §1.5; 08 §1.6 | TC-AUTH-08, TC-INV-10 |
| Request key in `processed[]` | `engine.ts:264-267` | Changed: replay returns the stored response | FR-GEN-010; `idempotency_keys`; ADR-0007 | TC-SAL-12, 13; TC-X-02 |
| Whole-workspace snapshot check | `store/provider.tsx:122-149` | Changed | FR-GEN-011 (version / If-Match); row locks (06 §7) | TC-X-03, TC-SAL-09, 10 |
| `validateWorkspace()` | `validation.ts` | Changed | Constraints and reconciliation R-01 to R-15 (06 §6) | TC-X-04 |
| Audit entry per command | `engine.ts:1398-1408` | Changed: C-07 | FR-AUD-001 to 004; `audit_log`; ADR-0010 | TC-AUD-01 to 05 |
| Snapshots on the sale | `engine.ts:866-884` | Kept; logo by reference | FR-SAL-014; `sales`, `sale_lines` | TC-SET-05, TC-CUS-05 |
| Invoice numbering | `engine.ts:860-865` | Kept; Changed: collision caught in settings | FR-SAL-017 to 019; `document_counters`; ADR-0006 | TC-SAL-11, TC-SET-02 |
| Financial events | `engine.ts:204-254` | Kept; Changed: Q-05 | SRS §13.3; `v_financial_events`; ADR-0012 | TC-RPT-02, 03 |
| localStorage persistence, cross-tab sync | `store/workspace.ts` | Dropped | PostgreSQL | — |
| Customer migration from legacy sales | `customers.ts:196-243` | Dropped | Demo data is not migrated (12) | — |
| UI tab preferences | `lib/ui-preferences.ts` | Kept | UC-41; browser storage | TC-X-05 |

## 3. Demo screens

Source: `src/app/[...slug]/page.tsx` and `src/features/`. Screen IDs are defined in PRD §6.

| Demo route | Screen | Disposition | Use cases | Requirements | Endpoints | Tests |
|---|---|---|---|---|---|---|
| `/` (account cards) | SCR-AUTH-01 | Changed: sign-in form | UC-01 | FR-AUTH-001 to 003 | API-AUTH-01 | TC-AUTH-01, 02 |
| — | SCR-AUTH-02 | New | UC-04 | FR-AUTH-008, 011 | API-AUTH-04 | TC-AUTH-11 |
| `/dashboard` | SCR-DSH-01 | Kept; Changed: C-13 | UC-36 | FR-DSH-001 to 007 | API-DSH-01 | TC-DSH-01 to 04 |
| `/suppliers` | SCR-SUP-01 | Kept | UC-05 | FR-SUP-001, 002 | API-SUP-01, 02, 04, 09 | TC-SUP-01, 02, 05 |
| `/suppliers/:id` | SCR-SUP-02 | Changed: no Ledger tab | UC-06 | FR-SUP-003 | API-SUP-03, 05 to 07 | TC-SUP-04 |
| `/suppliers/payments` | SCR-SUP-03 | Kept | UC-07 | FR-SUP-004 | API-PAY-01 | TC-PAY-01 |
| `/products` | SCR-CAT-01 | Kept | UC-08, UC-10 | FR-CAT-001 to 004, 006, 007 | API-CAT-01 to 10 | TC-CAT-01 to 07 |
| `/products/:modelId` | SCR-CAT-02 | Kept; Changed: units sold definition | UC-09 | FR-CAT-005 | API-CAT-06 | TC-CAT-04 |
| `/inventory` | SCR-INV-01 | Kept | UC-16 | FR-INV-005 to 008, 012 | API-INV-01, 04 to 06 | TC-INV-06, 09, 10 |
| `/inventory/verification` | SCR-INV-02 | Changed: session saved (Q-17) | UC-19 | FR-INV-019 to 022 | API-INV-11 to 15 | TC-INV-08 |
| `/inventory/adjustments` | SCR-INV-03 | Kept | UC-20 | FR-INV-017 | API-INV-10 | TC-INV-02 |
| `/inventory/models/:modelId` | SCR-INV-04 | Kept | UC-16 | FR-INV-009 | API-INV-01, 07 | TC-INV-06 |
| `/inventory/devices/:deviceId` | SCR-INV-05, SCR-INV-06 | Kept | UC-17, UC-18 | FR-INV-010, 011, 014 to 018 | API-INV-03, 09 | TC-INV-01 to 05 |
| Stock action → supplier return | SCR-PUR-04 | Kept | UC-14 | FR-PUR-013 to 015 | API-PUR-05 | TC-PUR-13 to 15 |
| `/inventory/purchases` | SCR-PUR-01 | Changed: no status column (C-08) | UC-13 | FR-PUR-011 | API-PUR-01, 04 | TC-PUR-01 |
| `/inventory/purchases/new` | SCR-PUR-02 | Kept; Changed: C-17 | UC-11, UC-12 | FR-PUR-001 to 009 | API-PUR-02, API-SUP-08, API-SET-05 | TC-PUR-01 to 12, 17 |
| `/inventory/purchases/:id` | SCR-PUR-03 | Kept | UC-13 | FR-PUR-012 | API-PUR-03 | TC-PUR-01 |
| `/customers` | SCR-CUS-01, SCR-CUS-03 | Kept; Changed: C-01 | UC-21 | FR-CUS-001, 002, 004 | API-CUS-01, 02, 04, 07 | TC-CUS-01 to 04 |
| `/customers/:id` | SCR-CUS-02 | Changed: no Ledger tab | UC-22 | FR-CUS-003 | API-CUS-03, 05, 06 | TC-CUS-06 |
| `/customers/payments/:id` | — | Dropped: C-08 | — | SRS §16 | — | TC-PAY-05 |
| `/sales` | SCR-SAL-01 | Kept | UC-28 | FR-SAL-024, 025 | API-SAL-01, 06 | TC-AUTH-09 |
| `/sales/new`, `/sales/new/:deviceId` | SCR-SAL-02, SCR-SAL-03 | Kept; Changed: C-03 | UC-23 to 26 | FR-SAL-001 to 016 | API-SAL-02, 03, API-INV-08, API-SET-05 | TC-SAL-01 to 15, 21 |
| `/sales/new/exchange/:returnId` | SCR-RET-02 | Changed: C-24 (route removed; exchange is a step of the return dialog) | UC-31 | FR-RET-006 to 009 | API-RET-03, API-RET-04 | TC-RET-08, TC-RET-14 to 16 |
| `/sales/:id` | SCR-SAL-04 | Kept | UC-29 | FR-SAL-026 | API-SAL-04 | TC-SAL-16 |
| `/sales/:id/invoice` | SCR-SAL-05 | Kept | UC-27 | FR-SAL-020 to 023 | API-SAL-05 | TC-SAL-16, 17, 20 |
| Return dialog | SCR-RET-01 | Kept; Changed: C-03 | UC-30 | FR-RET-001 to 005 | API-RET-01 | TC-RET-01 to 06 |
| Cancel dialog | SCR-RET-03 | Kept; Changed: C-09 | UC-32 | FR-RET-010 to 012 | API-RET-02 | TC-SAL-18, 19 |
| `/reports/:reportId` | SCR-RPT-01 | Kept; Changed: C-10, C-15, C-16 | UC-33 to 35 | FR-RPT-001 to 010 | API-RPT-01, 02 | TC-RPT-01 to 10 |
| `/reports/customer-dues`, `/reports/supplier-dues` | — | Deferred (redirect kept) | — | SRS §16 | — | TC-PAY-05 |
| `/settings` business, invoicing, inventory | SCR-SET-01 to 03 | Kept; Changed: C-04, C-12 | UC-37 to 39 | FR-SET-001 to 003 | API-SET-01 to 06 | TC-SET-01 to 07 |
| `/settings` users | SCR-AUTH-03 | Changed: login, password | UC-03 | FR-AUTH-006, 007, 012 | API-AUTH-05 to 09 | TC-AUTH-05, 11 |
| `/settings` audit history | SCR-AUD-01 | Changed: C-07 | UC-40 | FR-AUD-001 to 004 | API-AUD-01 to 03 | TC-AUD-01 to 05 |
| `/settings` workspace data | — | Dropped: C-07 | — | FR-SET-004 | — | TC-AUD-03 |
| Top-bar IMEI search | SCR-GEN-01 | Kept | UC-15 | FR-INV-013 | API-INV-02 | TC-INV-07 |
| Access denied, not found, error | SCR-GEN-02 | Kept; connection-lost state new | — | FR-AUTH-010 | — | TC-AUTH-10, TC-X-08 |
| Manage tabs | — | Kept | UC-41 | — | — | TC-X-05 |
| — | Import screens | New | — | FR-MIG-001 to 011 | API-MIG-01 to 03 | TC-MIG-01 to 08 |

## 4. Demo reports and exports

| Demo output | Disposition | Requirement | Endpoint | Source view or table | Tests |
|---|---|---|---|---|---|
| Stock Summary | Kept | FR-RPT-005 | API-RPT-01 | `v_stock_summary` | TC-RPT-01 |
| Stock Aging | Kept | FR-RPT-006 | API-RPT-01 | `v_stock_summary` | TC-RPT-01 |
| Purchase Report | Kept | FR-RPT-007 | API-RPT-01 | `purchases`, `v_purchase_settlement` | TC-RPT-03 |
| Sales Report | Kept; Changed: C-16, Q-06 | FR-RPT-008 | API-RPT-01 | `v_financial_events` | TC-RPT-02, TC-SAL-22 |
| Gross Profit | Kept; Changed: C-10 | FR-RPT-009 | API-RPT-01 | `v_financial_events`, `v_stock_losses` | TC-RPT-02, TC-INV-04, TC-PUR-15 |
| Daily Payment Summary | Kept; Changed: C-15 | FR-RPT-010 | API-RPT-01 | `payments` | TC-RPT-04 |
| Customer Dues, Supplier Dues | Deferred | SRS §16 | — | `v_sale_settlement`, `v_purchase_settlement` ready | — |
| Report print, Excel, CSV | Kept | FR-RPT-002, 003 | API-RPT-02 | — | TC-RPT-06, 10 |
| List CSV exports (suppliers, customers, devices, purchases, sales, audit) | Kept; Changed: generated on the server | FR-SUP-002, FR-CUS-002, FR-INV-008, FR-PUR-011, FR-SAL-025, FR-AUD-004 | API-SUP-09, API-CUS-07, API-INV-04, API-PUR-04, API-SAL-06, API-AUD-03 | — | TC-RPT-06, 07 |
| Invoice print and PDF | Kept | FR-SAL-020 to 022 | API-SAL-05 | `sales`, `sale_lines` snapshots | TC-SAL-16, 17 |
| Purchase summary print | Kept | FR-PUR-012 | API-PUR-03 | — | TC-PUR-01 |

## 5. Demo test suites

Detailed reuse is in [10-test-strategy.md](10-test-strategy.md).

| Demo tests | Covers | Disposition |
|---|---|---|
| `tests/domain.test.ts`, `immediate-payment.test.ts` | Engine rules, immediate payment | Adapted to API integration tests (TC-PUR, TC-SAL, TC-RET, TC-INV) |
| `tests/customers.test.ts` | Customer rules, settlement | Adapted (TC-CUS); credit cases deferred |
| `tests/purchase-entry.test.ts` | Inline supplier and product creation | Adapted (TC-PUR-02 to 04, 11) |
| Pure-rule tests (IMEI, allocation, mobile, money parsing, invoice document) | Domain functions | Kept in `packages/domain` |
| `tests/workspace.test.ts` | localStorage load and migrate | Dropped |
| `tests/browser/*` workflow specs | Checkout, purchase entry, customers, transaction controls, invoice PDF, access | Kept with API seeding (TC-SAL, TC-PUR, TC-AUTH-10) |
| `tests/browser/*` layout specs | Laptop layout, responsive widths, screenshots, wording | Kept (TC-X-05, 06, 12) |

## 6. Non-functional requirements

| NFR group | Mechanism | Verification |
|---|---|---|
| NFR-PERF-01 to 08 | Indexes (06 §4), paging, SQL aggregation (08 §7), short counter lock (06 §7) | TC-X-09, TC-RPT-09 |
| NFR-AVL-01 to 05 | Managed database, health checks, release procedure (11), connection-lost state (05 B.7) | TC-X-08, TC-X-10 |
| NFR-AVL-06 to 08 | Idempotency keys, device row locks, counter in transaction (06 §7) | TC-SAL-10 to 13 |
| NFR-OPS-03, NFR-AVL-02 (edge-case review, stage 5) | Session settings on the application's connections, backup exempt from them, job watchdog endpoint, snapshot-read limit, data-repair runbook (06 §7.1, 08 §1.2, 11 §7, §9) | TC-DB-12 to 18 |
| NFR-SEC-01 to 12 | 09; guards and presenters (08 §1.6, §6); append-only audit | TC-AUTH-01 to 12, TC-AUD-03 |
| NFR-USE-01 to 11 | Ported demo layout and components (05 B.7); invoice renderer | TC-X-05 to 07, TC-SAL-17 |
| NFR-CAP-01 to 06 | Single-server sizing (11); load test data set | TC-X-09 |
| NFR-OPS-01 to 09 | Logging, health, alerts, reconciliation, backups, restore drill (11; 08 §9) | TC-X-04, TC-X-10 |
| NFR-MNT-01 to 07 | Monorepo, CI checks, migrations (05 B.1, 06 §8, 11) | TC-X-11; CI pipeline |

## 7. Business goals

| Goal | Satisfied by |
|---|---|
| BG-01 Know every phone | FR-INV-001 to 013; `devices`, `device_events` |
| BG-02 Sell quickly and correctly | FR-SAL-001 to 018; NFR-PERF-03, NFR-AVL-07 |
| BG-03 True gross profit | SRS §13; FR-RPT-008, 009; FR-DSH-002 |
| BG-04 Private figures | BR-AUTH-04; 09 field visibility; NFR-SEC-06 |
| BG-05 Accountability | FR-GEN-012, 014; FR-AUD-001 to 004 |
| BG-06 Protected data | NFR-AVL-02, 03; NFR-OPS-06, 07 |
| BG-07 Existing computers | NFR-USE-01 to 04 |

## 8. Coverage summary

| Check | Result |
|---|---|
| Demo commands with a disposition | 18 of 18 |
| Demo routes with a disposition | All routes in `src/app/[...slug]/page.tsx` |
| Demo reports with a disposition | 8 of 8 (6 kept, 2 deferred) |
| Contradictions C-01 to C-17 referenced by a requirement | All; see SRS **Δ** markers |
| Requirement groups with at least one endpoint | All except `FR-GEN` (cross-cutting, realised in 08 §1) |
| Requirement groups with at least one test case | All |
| Endpoints citing a requirement | 96 of 96 (document 07 §2) |

## 8a. Design review of 2026-11-30

An external review raised 28 action items. Each is answered in [reviews/2026-11-30-response.md](reviews/2026-11-30-response.md). What it added to this matrix:

| Change | Requirements | Endpoints | Tables | Tests |
|---|---|---|---|---|
| Opening stock as its own batch | FR-MIG-004 to 011 | API-MIG-01 to 03 | `import_batches`, `devices.source` | TC-MIG-01 to 08 |
| Net revenue defined once | SRS §13.2, §13.3 | — | `v_sale_settlement`, R-10 | TC-RET-11 |
| Three stock value figures | FR-INV-005, FR-RPT-005, FR-DSH-002 | API-INV-05, API-RPT-01, API-DSH-01 | `v_stock_summary` | TC-RPT-03 |
| One lock order | 06 §7 | — | — | TC-X-13 to 17 |
| Idempotency reservation | FR-GEN-010 | all idempotent endpoints | `idempotency_keys` | TC-X-18 to 23 |
| Payment allocation constraints | FR-PAY-002 | — | `payments`, `payment_allocations`, R-09 | TC-PAY-06 |
| Uniform sign-in failure, HMAC session tokens | FR-AUTH-002, 012 | API-AUTH-01 | `sessions` | TC-AUTH-13, 14 |
| Customer redaction | FR-CUS-005 to 007 | API-CUS-08 | `customers` | TC-CUS-07 |
| Exact money input | FR-GEN-001 | — | — | TC-SAL-23 |
| IMEI index and return check on either IMEI | FR-RET (return fields) | API-INV-02, API-RET-01 | `device_imeis`, `customer_returns` | TC-INV-12, TC-RET-13 |
| Outage sales | FR-SAL-027 to 031 | API-SAL-03 | `sales` | TC-SAL-24 |
| One-step exchange paying the difference (C-24, D-19) | FR-RET-006 to 009, FR-RET-013 | API-RET-03, API-RET-04 | `customer_returns.settlement`, `sales.exchange_credit_minor`, R-11 | TC-RET-08, TC-RET-14 to 16, TC-RET-18 |
| Return condition and destination (C-25) | FR-RET-004, §11.1 fields | API-RET-01 | `customer_returns.condition`, `restocked` | TC-RET-17 |
| Scanner: scan opens a phone box on New purchase (C-27, D-22); scan adds a phone on New sale (C-26) | FR-GEN-017, FR-PUR-016 to 019, FR-SAL-032, FR-INV-013 | API-INV-16, API-INV-08, API-INV-02 | `device_imeis` | TC-PUR-18 to 21, TC-SAL-25, TC-INV-13 |
| Database with two standbys (D-20) | NFR-AVL-09 | — | — | TC-X-24 |
| Cash only: other payment methods removed (C-23, decided 2026-11-30 after the review) | FR-SAL-009, FR-PAY-001 | Payment and refund objects removed from API-SAL-03, API-RET-01, API-RET-02, API-PUR-05 | `payments.method` fixed to `cash`; `payment_methods` dropped | TC-PAY-02, TC-SET-03 |

## 8b. Security review of 2026-11-30

Findings SEC-00 to SEC-30 and their dispositions are in [reviews/2026-11-30-security-review.md](reviews/2026-11-30-security-review.md). What they added:

| Change | Requirements | Endpoints | Tables | Tests |
|---|---|---|---|---|
| Throttling instead of lockout (SEC-01, SEC-06) | FR-AUTH-002, 012 | API-AUTH-01, 09 | `login_attempts`, `security_events` | TC-AUTH-02, 15, 20 |
| Second factor, step-up, role timeouts, own sessions (SEC-04) | FR-AUTH-014 to 018, FR-GEN-020 | API-AUTH-10 to 17 | `user_totp`, `user_backup_codes`, `sessions.stepped_up_at` | TC-AUTH-16, 17, 21 |
| Recovery tool and security notices (SEC-11, SEC-22) | FR-AUTH-013, 019 | API-AUTH-18, 19 | `users.notices_acknowledged_at` | TC-AUTH-22, 23 |
| Staff see own purchases only; no staff exports (SEC-02, SEC-15) | FR-PUR-020, FR-CUS-002, FR-INV-008 | API-PUR-01, 03, 04, API-CUS-07, API-INV-04 | — | TC-PUR-22, TC-CUS-08 |
| File purposes and import-file access (SEC-03) | FR-MIG-012 | API-SET-07 | `files.purpose`, `files.deleted_at` | TC-MIG-09 |
| Per-view sort, filter and totals (SEC-07) | FR-GEN-019 | every list endpoint | — | TC-AUTH-19 |
| Staff price limit, approval, preview watermark, Owner review (SEC-14) | FR-SAL-033 to 036, FR-SAL-011, FR-DSH-008 | API-SAL-07, API-SAL-03, API-DSH-01 | `sale_approvals`, `sales.approval_id`, `business_settings.staff_price_limit_percent` | TC-SAL-26 to 28 |
| Database grants, audit timestamp, audit digest (SEC-08, SEC-09) | FR-AUD-003 | — | document 06 §8.1, R-12 | TC-AUD-06, 07 |
| Bounded security events (SEC-17) | FR-AUD-002 | API-SET-08 | `security_events` | TC-AUD-08 |
| Bounds and parser limits (SEC-25, SEC-26) | FR-GEN-018 | — | — | TC-X-25, TC-SET-08, TC-MIG-08 |

## 8c. Rows completed by the edge-case review of 2026-11-30

Stage 7 of the edge-case review found requirements and test cases that appeared in no row above. They are listed here, and `tools/check-docs.mjs` now fails the build if any requirement, endpoint or test case is missing from this document.

| Topic | Requirements | Endpoints | Design | Test cases |
|---|---|---|---|---|
| Rules that apply to every screen and command (money format, text trimming, no hard delete, all-or-nothing, paging, display codes) | FR-GEN-002, FR-GEN-008, FR-GEN-009, FR-GEN-013, FR-GEN-015, FR-GEN-016 | Every endpoint | 06 §2, 07 §1, 08 §1 | TC-X-01 |
| Password rules; two Owner accounts at go-live | FR-AUTH-020, FR-AUTH-021 | API-AUTH-04, API-AUTH-06 | 09 §2.1, §2.2 | TC-AUTH-24 |
| Downloads only from the application's own pages | NFR-SEC (document 04) | API-SET-07, API-RPT-02 | 09 §4 | TC-AUTH-18 |
| Variant edit renames its phones | FR-CAT-008 | API-CAT-10, API-INV-20 | 08 §4.5, §5 | TC-INV-19 |
| Stock count while trading | FR-INV-020 | API-INV-14 | 08 §4.2 | TC-INV-18 |
| Opening-stock correction | FR-MIG-017 | API-MIG-05 | 08 §8.3 | TC-INV-20 |
| Daily Payment Summary marks and "Voided" block; unknown supplier filter; export limit | FR-RPT-011, FR-RPT-012 | API-RPT-01, API-RPT-02 | 08 §7 | TC-RPT-11, TC-RPT-12, TC-RPT-13 |
| Stock loss through write-off and recover; staff cannot return, exchange or cancel; zero-amount line; inactive customer at exchange | FR-INV-016, FR-RET-001, FR-RET-006 | API-INV-09, API-RET-01, API-RET-03 | 08 §3.4, §3.6, §4.1 | TC-RET-12, TC-RET-10, TC-RET-23, TC-RET-24 |
| Invoice number width; outage date; two new customers at once; approval code reuse; printed number after a restore; invoice document shapes | FR-SAL-017, FR-SAL-028, FR-SAL-004, FR-SAL-035, FR-SAL-024, FR-SAL-020 | API-SAL-03, API-SAL-07, API-SAL-05 | 06 §4.7, 08 §3.1, §3.3a | TC-SAL-29, TC-SAL-30, TC-SAL-31, TC-SAL-32, TC-SAL-33, TC-SAL-34 |
| Settlement views equal documents and payments | FR-PAY-002 | API-PAY-01 | 06 §5 | TC-PAY-04 |
| Schema, constraints, timeouts, retries, business dates | NFR-AVL, NFR-MNT (document 04) | — | 06 §2, §4, §7, §7.1, §8 | TC-DB-01 to 11 |
| Output encoding, supply chain, external security test, module ownership | NFR-SEC, NFR-MNT (document 04) | — | 05 B.3, 09 §5, §10 | TC-X-26, TC-X-27, TC-X-28, TC-X-29 |

## 9. Open items

Project-owner decisions that are still open (vendors, running cost, commercial terms, gate sign-off, the end-to-end read of the delegated documents) are listed in document 14 Part D.


| Item | Blocks | Owner |
|---|---|---|
| 30 of 31 client questions are closed by the project owner on the client's behalf (document 14); none is yet confirmed by the client in writing. Q-21 (hosting, domain, budget) is open. The 24 changes from the demo (Part C) and the scope lists also await the client's signature | Client signature: before the end of M0 if possible. Q-21: before staging is built | Client and project owner, through the sign-off sheet (14a) |
| Requirement-level test mapping (each `FR-…-nnn` to specific `TC-` IDs) is at group level in document 10 | Completed during M0 when test files are created | QA |
| Import screens have no PRD screen IDs yet | PRD update once the import file formats in 12 are agreed (Q-13, Q-14) | Project lead |
