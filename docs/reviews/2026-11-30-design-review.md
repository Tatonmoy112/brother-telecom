# **Brother Telecom — Production Architecture & Project Plan Review**

Strong specification foundation

Not production-ready yet

Design review completed

I reviewed the `v2` branch of [Tatonmoy112/brother-telecom](https://github.com/Tatonmoy112/brother-telecom/tree/v2?utm_source=chatgpt.com), including its business requirements, PRD, SRS, NFRs, architecture, database design, API specification, low-level design, security, test strategy, deployment, migration, delivery plan, decision log, traceability matrix, engineering standards, and technology stack.

I also inspected the application and infrastructure scaffolding.

My overall assessment:

**You have created a serious engineering specification. The architecture is generally appropriate for the business, and several parts are already designed at a professional level. However, I would not freeze the database schema or start implementing all business modules yet. There are important inconsistencies in financial calculations, opening-stock migration, concurrency, idempotency, security, and operations that should be corrected first.**

The main risk is not your choice of Next.js, NestJS, or PostgreSQL. The main risk is implementing a detailed specification in which different documents sometimes describe different business outcomes.

# **1. Project context and current maturity**

## **1.1 What you are building**

The project is a single-shop mobile phone retail management system for Brother Telecom in Dhaka.

Its core business workflow is:

**Supplier**

Supplies phones and purchase bills

**Purchasing & IMEI Inventory**

Every physical phone has its own record, cost and status

**Sales & Invoicing**

Customer, device, selling price, discount and payment

**Invoice**

**Reports**

**Returns**

**Audit**

This is a sensible scope for the first release. You have correctly avoided turning the application into a full ERP or accounting platform.

## **1.2 Current repository status**

An important distinction: the repository has an extensive specification and initial scaffolding, but the actual application has not yet been implemented.

I verified the following:

| Component                      | Current observation                                  |
| ------------------------------ | ---------------------------------------------------- |
| Architecture and documentation | Extensive                                            |
| Module and feature directories | Created                                              |
| API entry point                | Placeholder                                          |
| Domain package                 | Placeholder                                          |
| Contracts package              | Placeholder                                          |
| Database migrations            | Not implemented; only migration documentation exists |
| Frontend application screens   | Not implemented in the inspected app structure       |
| Automated application tests    | Not implemented in the inspected test directories    |
| Infrastructure configuration   | Initial local Docker Compose configuration exists    |
| CI workflows                   | Initial workflows exist                              |
| Branch protection              | Still marked as outstanding                          |

For example, `apps/api/src/index.ts`, `packages/domain/src/index.ts`, and `packages/contracts/src/index.ts` contain placeholder exports.

Therefore, this review assesses the **architecture and proposed implementation**, not the runtime quality of an already-built application.

I have not executed builds, database migrations, API tests, or browser tests against the repository.

# **2. What you have done correctly**

Before discussing problems, I want to identify the decisions I would preserve.

## **2.1 Architecture selection — appropriate**

Your chosen stack:

| Layer          | Technology                                            |
| -------------- | ----------------------------------------------------- |
| Frontend       | Next.js, React, TypeScript                            |
| Backend        | NestJS, TypeScript                                    |
| API            | REST                                                  |
| Database       | PostgreSQL                                            |
| ORM            | Drizzle                                               |
| Validation     | Zod                                                   |
| Server state   | TanStack Query                                        |
| Styling        | Tailwind CSS and existing CSS                         |
| Authentication | Server-side sessions                                  |
| Infrastructure | Docker, Caddy, managed PostgreSQL                     |
| Object storage | S3-compatible storage                                 |
| Testing        | Vitest, Supertest, Testcontainers, Playwright         |
| Monitoring     | Structured logging, uptime monitoring, error tracking |

I agree with the overall stack.

More importantly, I agree with your decision to use a **modular monolith rather than microservices**.

For one retail shop with approximately ten users, introducing separate microservices, message brokers, Redis infrastructure, and orchestration would create operational complexity without meaningful business value.

Your proposed architecture:

```
Browser
   |
   | HTTPS
   |
Reverse Proxy
   |
   +--------------------+
   |                    |
 Next.js             NestJS
 Frontend            Backend
                         |
                 Application Services
                         |
                 Domain / Business Rules
                         |
                     Drizzle
                         |
                    PostgreSQL
```

This is a good foundation.

**Keep the modular monolith. Do not introduce microservices for v1.**

Reference: [Architecture — 05-architecture.md](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/05-architecture.md?utm_source=chatgpt.com)

## **2.2 IMEI-based inventory design — very good**

One of the most important business requirements is that every phone is tracked individually.

Your database design handles this well:

- One device record per physical phone.
- Separate IMEI records for IMEI 1 and IMEI 2.
- Global IMEI uniqueness.
- Historical IMEI records are not deleted.
- Device lifecycle events are recorded.
- Devices have controlled status transitions.
- Sales use database row locks.
- A partial unique index prevents multiple open sale records for the same device.

This is significantly safer than maintaining inventory as a simple product quantity.

I particularly like:

```
UNIQUE (imei)
```

and the partial unique index:

```
CREATE UNIQUE INDEX sale_lines_open_device_uq
ON sale_lines (device_id)
WHERE closed_at IS NULL;
```

These constraints make database-level inventory integrity a priority instead of relying entirely on frontend validation.

Reference: [Database Design — 06](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/06-database-design.md?utm_source=chatgpt.com)

## **2.3 Security architecture — good foundation**

The following decisions are correct:

- Named user accounts.
- Server-side authentication.
- Server-side permission enforcement.
- Owner and Sales Staff roles.
- Optional purchase-entry permission.
- Staff-specific sales visibility.
- No cost, supplier or profit fields in restricted API responses.
- Immutable audit history.
- Session revocation when users are deactivated.
- Password hashing.
- Rate limiting.
- CSRF protection.
- Protected backups.

Your principle that restricted information should be **absent from the API response, not merely hidden in the frontend**, is particularly important.

## **2.4 Requirements and traceability — strong**

Documents 01–17 create a useful chain:

```
Business requirements
       |
       v
Product requirements
       |
       v
Software requirements
       |
       v
Architecture
       |
       v
Database design
       |
       v
API specification
       |
       v
Low-level design
       |
       v
Test cases
       |
       v
Delivery and operations
```

This is exactly the type of relationship I expect in a well-managed software project.

The traceability matrix is also a good decision. Continue maintaining it.

Reference: [Traceability Matrix — 15](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/15-traceability-matrix.md?utm_source=chatgpt.com)

# **3. Critical improvements — resolve before implementation**

These are my highest-priority findings.

## **P0-01 — Resolve the 24 open client questions**

Critical — Before requirement sign-off

Your `docs/14-decisions-and-open-questions.md` contains 24 client questions, and they are still marked Open.

This is a major project risk.

A default in a specification is not the same as an approved business decision.

Some decisions directly affect database structure, transaction calculations, reports, invoice content, and application behavior.

I would organize the client decisions into these groups:

| Priority | Questions                    | Reason                                                                        |
| -------- | ---------------------------- | ----------------------------------------------------------------------------- |
| Critical | Q-01, Q-02, Q-03, Q-04, Q-05 | Tax, returns, exchanges and financial reporting                               |
| Critical | Q-13, Q-14, Q-15             | Opening stock, migration and invoice numbering                                |
| High     | Q-07, Q-08, Q-09, Q-10, Q-11 | Payment details, customer/product data and purchase rules                     |
| High     | Q-16, Q-18, Q-19             | Users, printers and internet availability                                     |
| High     | Q-20, Q-21                   | Backup, recovery, hosting and budget                                          |
| Normal   | Q-12, Q-17, Q-22, Q-23, Q-24 | Attributes, stock verification, language, visibility and purchase corrections |

**My recommendation:** ask the client to approve each default in writing.

Change the question status from:

```
Open
```

to one of:

```
Answered
Default accepted
Deferred
```

Also record:

- Client decision.
- Decision date.
- Person approving it.
- Affected requirements.
- Affected database/API designs.
- Whether additional cost or time is involved.

Do not silently turn assumptions into permanent business rules.

## **P0-02 — Redesign opening-stock migration**

Critical — Before database implementation

This is one of the most important problems I found.

Your migration design currently says:

> Opening stock will be imported as one purchase per supplier.

It creates:

- A purchase.
- Purchase lines.
- Devices.
- IMEI records.
- Device events.
- A full Cash supplier payment.
- Payment allocations.

There are three problems.

### **Problem A: Artificial cash payments**

Imagine Brother Telecom already owns 200 phones.

You import those 200 phones into the new application during go-live.

The system creates an opening-stock purchase of ৳20,000,000 and records:

```
Payment method: Cash
Direction: Out
Amount: ৳20,000,000
Date: Go-live date
```

But the business did not actually pay ৳20,000,000 on go-live day.

It is existing inventory, not a new cash transaction.

Your migration document acknowledges that these entries appear in the Daily Payment Summary as Cash paid.

That makes the payment report misleading.

### **Recommended solution**

Introduce a dedicated opening-stock import operation.

For example:

```
OpeningStockBatch
    |
    +-- OpeningStockBatchItems
              |
              +-- Device
              +-- IMEI records
              +-- Historical acquisition cost
              +-- Original acquisition date
              +-- Supplier reference
```

An opening-stock import should establish the opening inventory position without generating fictitious cash payments.

You may maintain an opening-stock reference for historical traceability, but distinguish it from actual purchases and actual payment movements.

### **Problem B: Original acquisition dates are not preserved**

Your migration Excel template contains:

```
acquired_on
```

This is important because a phone purchased three months ago should not appear as a newly acquired phone just because it was imported today.

However, your LLD says:

```
acquired_on = purchasedOn
```

inside `PurchasingService.create`.

That means the per-device acquisition date supplied in the Excel import is not properly accounted for by the described implementation.

You need to distinguish:

| Date               | Meaning                                           |
| ------------------ | ------------------------------------------------- |
| Acquired date      | When the shop originally acquired the device      |
| Import date        | When the device was loaded into the system        |
| Recorded timestamp | When the system recorded the database transaction |

These dates have different purposes.

### **Problem C: The 200-device purchase limit**

Your API specification allows at most 200 purchase lines.

But opening stock is grouped by supplier, and a supplier may have supplied more than 200 phones.

Your import design cannot simply call the normal purchase operation with every row if a supplier exceeds that limit.

### **My recommended implementation**

Create a dedicated bulk-opening-stock workflow with:

1. Excel upload.
2. File validation.
3. Dry-run preview.
4. Duplicate IMEI validation.
5. Supplier and catalog validation.
6. Historical acquisition-date preservation.
7. Cost and stock-value reconciliation.
8. Explicit approval.
9. Atomic import execution, with a defined strategy for larger imports.
10. Import batch history and safe retry.

Add a file content hash or equivalent import identity so retrying the same import cannot create duplicate opening inventory.

Also define what happens when the client does not know the original supplier or acquisition cost. Never invent a cost to make the import succeed.

Update documents 03, 06, 08, and 12 together.

Reference: [Migration and Cutover — 12](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/12-data-migration-cutover.md?utm_source=chatgpt.com)

## **P0-03 — Correct return and financial-reporting calculations**

Critical — Before reporting implementation

Your return calculation has an inconsistency.

In SRS §13.2:

```
Net revenue of a sale =
    0 if cancelled
    otherwise total - returned line amounts
```

But in §13.3, you have:

```
Sale event:
    + Revenue
    + Cost

Customer return:
    - Full line revenue
    - Full line cost

Return fee retained:
    + Retained amount
    + Zero cost
```

These approaches do not produce the same result unless retained fees are included in the net-revenue calculation.

### **Example**

A phone is sold for ৳100,000.

Its acquisition cost is ৳80,000.

The customer returns it, and the shop refunds ৳90,000.

**Original sale**

Selling price

**৳100,000**

Acquisition cost

**৳80,000**

Original gross profit

**৳20,000**

**Customer return**

Original sale reversed

**−৳100,000**

Original cost reversed

**−৳80,000**

Customer refund

**৳90,000**

Amount retained

**৳10,000**

**Remaining revenue**

# **৳10,000**

**Remaining cost**\
**৳0**

**Remaining gross profit**

# **৳10,000**

The customer refunded ৳90,000, so the business retains ৳10,000.

Your financial events correctly have a separate retained-fee event, but the sale settlement formula needs to reflect that.

### **Recommended canonical calculation**

For a sale:

```
Net recognized revenue =
    Original sale revenue
    - Revenue reversed for returned lines
    + Retained return fees
    - Revenue reversed on cancellation
```

Alternatively, for your current fully-paid model:

```
Net recognized revenue =
    Original sale amount
    - Actual customer refunds
```

For a cancelled sale, the result is zero.

Use the same definition in:

- Sale detail.
- Customer net sales.
- Sales report.
- Gross Profit report.
- Dashboard.
- `v_sale_settlement`.
- `v_financial_events`.

Also decide whether retained return fees belong in gross profit or should be shown as a separate income category.

**Do not implement reports until this calculation is agreed and tested.**

Reference: [SRS — 03](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/03-srs.md?utm_source=chatgpt.com), [Database Design — 06](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/06-database-design.md?utm_source=chatgpt.com)

## **P0-04 — Resolve inventory valuation inconsistency**

Critical — Before reporting implementation

I found a conflict between three documents.

| Source                     | Stock value definition                    |
| -------------------------- | ----------------------------------------- |
| BRD, BR-RPT-03             | Cost of In Stock devices                  |
| SRS §13.4                  | Cost of In Stock devices                  |
| Database `v_stock_summary` | Includes In Stock and Quarantined devices |
| SRS Stock Summary report   | Includes In Stock and Quarantined devices |

A quarantined phone is not available to sell.

However, the business may still own it.

These are two different measurements.

I recommend introducing three clearly named figures:

| Metric                     | Calculation                      |
| -------------------------- | -------------------------------- |
| Available stock value      | Cost of devices in `In Stock`    |
| Quarantined stock value    | Cost of devices in `Quarantined` |
| Total held inventory value | Available + quarantined          |

The dashboard should distinguish available inventory from stock held for inspection.

The Stock Summary report can include both statuses, but must clearly identify each.

This prevents the Owner from interpreting quarantined devices as sellable stock.

## **P0-05 — Fix transaction lock ordering**

Critical — Before backend implementation

Your documents specify conflicting lock orders.

`06-database-design.md` says:

```
1. Document being changed
2. Device rows
3. Document counters
```

Your LLD also uses this ordering for returns and cancellations.

But ADR-0005 says:

```
1. Device rows
2. Sale or purchase row
3. Document counters
```

These are different.

This matters because inconsistent lock ordering can create PostgreSQL deadlocks.

For example:

```
Transaction A:
    Locks Sale
    Waits for Device

Transaction B:
    Locks Device
    Waits for Sale
```

Neither transaction can continue.

### **Recommended solution**

Choose one global lock-order policy and enforce it in every application service.

I recommend making the existing database design and LLD ordering canonical:

```
1. Transaction document row, where applicable
2. Device rows, ordered by device ID
3. Document counter rows, in a consistent key order
```

Then update ADR-0005 and every affected sequence diagram.

Add concurrency tests for:

- Return versus cancellation.
- Return versus stock adjustment.
- Sale versus stock adjustment.
- Two adjustments on the same device.
- Multiple-device sales.
- Invoice numbering under parallel requests.

Do not leave lock ordering to individual developers' judgment.

## **P0-06 — Improve the idempotency implementation**

Critical — Before transactional endpoints

Your idempotency design is conceptually right, but its current implementation description is incomplete.

Your LLD describes this sequence:

```
1. Check whether the idempotency key exists.
2. Execute the business operation.
3. Insert the idempotency result at the end.
4. Commit.
```

Your ADR says two concurrent requests with the same key will block on the primary key and then replay.

There is a problem.

Imagine two identical sale requests arrive simultaneously.

Both requests check the idempotency table before either has inserted the key.

Both see no existing record.

The first request sells the phone.

The second request waits for the device lock. After the first transaction commits, the second sees that the device is Sold and may return `DEVICE_NOT_AVAILABLE` before reaching its own idempotency insert.

The second request may therefore receive an error instead of the previously created invoice.

That is not the behavior promised by your ADR.

### **Recommended implementation**

Reserve the idempotency key at the beginning of the business transaction.

Conceptually:

```
Request arrives
      |
      v
Validate key and request hash
      |
      v
Attempt unique key reservation
      |
      +---- Existing key
      |       |
      |       v
      |   Compare request hash
      |       |
      |       +-- Same request: replay response
      |       +-- Different request: reject
      |
      +---- New key
              |
              v
        Execute business logic
              |
              v
        Store final response
              |
              v
            Commit
```

Use the database unique constraint to serialize concurrent requests with the same key.

The reservation and business changes must remain in the same transaction. A failed business transaction should roll back the reservation as well.

### **Required tests**

| Scenario                         | Expected result                                                    |
| -------------------------------- | ------------------------------------------------------------------ |
| Same request, sequential retry   | Original response                                                  |
| Same request, concurrent retry   | One business operation, both callers receive the successful result |
| Same key, different request body | `IDEMPOTENCY_CONFLICT`                                             |
| First transaction fails          | No committed business record or key                                |
| Response lost after commit       | Retry returns original response                                    |
| Key belongs to another user      | No cross-user replay                                               |

This should be implemented centrally rather than separately in every module.

Reference: [ADR-0007](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/adr/0007-idempotency-and-optimistic-concurrency.md?utm_source=chatgpt.com), [LLD — 08](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/08-lld.md?utm_source=chatgpt.com)

## **P0-07 — Strengthen payment allocation integrity**

Critical — Before financial database migrations

Your payment model is a good design choice.

However, I would strengthen the database constraints.

The database design says that in v1 every payment has exactly one allocation for its full amount.

But the current `payment_allocations` design does not enforce all parts of that statement.

For example:

- There is no uniqueness constraint on `payment_id`.
- The same payment could potentially have multiple allocation records.
- A customer payment could be associated with an unrelated supplier document if application code incorrectly creates the association.
- The target document's party and payment party are not explicitly checked by the described constraints.

The reconciliation rule R-03 checks:

```
SUM(payment_allocations.amount_minor)
    =
payments.amount_minor
```

That does not, by itself, guarantee that the payment is allocated to exactly one valid document.

### **My recommendation**

For v1:

1. Enforce one allocation per payment with a unique constraint.
2. Verify that the payment kind matches the allocation target type.
3. Verify that the payment party matches the target document's customer or supplier.
4. Verify that the allocation amount equals the payment amount.
5. Ensure the allocation and payment are committed atomically.

Use database constraints or appropriately designed constraint triggers where possible, supported by application validation and reconciliation tests.

This is important because reports and financial figures depend on these relationships being trustworthy.

# **4. Important security improvements**

## **P1-01 — Standardize authentication behavior**

You have three slightly different authentication definitions.

| Document | Defined behavior                                                    |
| -------- | ------------------------------------------------------------------- |
| Security | Generic failure for incorrect, unknown, inactive or locked accounts |
| SRS      | `ACCOUNT_LOCKED` returns HTTP 423                                   |
| LLD      | Locked account returns `ACCOUNT_LOCKED`                             |

Your login protection also has a discrepancy:

- NFR: 10 attempts per minute per IP.
- Security: 20 attempts per 15 minutes per IP.

These need one consistent policy.

My recommendation:

- Unknown account, wrong password, inactive account and locked account should return indistinguishable external authentication failures.
- Keep the actual failure reason in internal logs/audit events.
- Return 429 for genuine rate-limit violations.
- Keep account lockout at five failed attempts within the agreed window, if approved by the client.

Also reconcile the session-token design.

Security describes storing SHA-256 hashes, but deployment configuration includes `SESSION_TOKEN_PEPPER`.

Decide whether you are using:

```
SHA-256(token)
```

or a keyed hash such as:

```
HMAC-SHA-256(pepper, token)
```

Document the selected approach and its key-rotation behavior.

Finally, the cookie name is specified in Security but also configurable through deployment. Ensure the `__Host-` security requirements cannot be accidentally weakened by configuration.

## **P1-02 — Fix customer-data redaction**

Your Security document says the Owner may blank a customer's:

- Address.
- Email.
- Notes.

But the database design requires a non-empty customer address:

```
address TEXT NOT NULL
CHECK (btrim(address) <> '')
```

Those two rules conflict.

I recommend introducing an explicit redaction process.

For example:

```
Customer
    is_active
    redacted_at
    redaction_reason
```

A redacted customer should not be usable for new sales until the required customer details are restored.

You also need to define how redaction interacts with:

- Existing invoice snapshots.
- Audit before/after values.
- Backups.
- Export files.
- Permanently retained financial records.

The system should not claim to erase personal data when the same information remains elsewhere in the system.

Get the client's data-retention policy approved before implementation.

## **P1-03 — Clarify staff purchase-entry permissions**

Your security model says staff never see cost or supplier information.

But Staff+P users are allowed to enter purchases.

They necessarily:

- Select an existing supplier from a lookup.
- See supplier name, mobile and address.
- Enter purchase rates.
- See the purchase total.

Your Security document acknowledges some of this, but the business requirement should make the exception explicit.

I recommend changing the policy to:

> Sales Staff cannot access historical purchase costs, supplier directories, stock valuation, supplier financial records or profit. Staff who are explicitly authorized to enter purchases may view the supplier details and cost values required for their own purchase-entry workflow.

The client should approve this distinction.

Otherwise the requirement and implementation will be contradictory.

Reference: [Security — 09](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/09-security.md?utm_source=chatgpt.com)

# **5. Backend and database improvements**

## **P1-04 — Change money input conversion**

Your financial representation is correct:

```
Database: BIGINT
Unit: Poisha
```

However, the SRS and LLD describe conversion through:

```
round(value * 100)
```

where the input is a JavaScript number.

JavaScript floating-point arithmetic can produce inaccurate decimal conversion.

For financial calculations, I recommend accepting user-entered money as a validated decimal string.

For example:

```
Input:
"110000.50"

Validation:
At most two decimal places

Conversion:
11000050n
```

Reject more than two decimal places rather than silently rounding an invalid monetary input.

The backend and database should continue using integer poisha.

Add tests for:

```
0.01
0.10
1.05
1.99
100000.50
1.005
```

The last example should be rejected as an invalid two-decimal monetary amount.

## **P1-05 — Improve IMEI search indexing**

Your search uses a partial match:

```
imei LIKE '%' || $1 || '%'
```

And your design uses `pg_trgm`.

That is a reasonable approach for searches starting at three digits.

However, the database defines IMEI as:

```
char(15)
```

I would prefer evaluating `VARCHAR(15)` or `TEXT` with a length constraint and an explicitly configured trigram index.

The important part is verifying that PostgreSQL actually uses the intended index.

Run `EXPLAIN ANALYZE` against a production-sized dataset.

Test:

- Partial search against IMEI 1.
- Partial search against IMEI 2.
- Search with three digits.
- Search with 15 digits.
- Search across 100,000 device records.

Do not assume that creating an index automatically means the query is efficient.

## **P1-06 — Consider both IMEI slots when processing returns**

Your system supports IMEI 1 and optional IMEI 2.

Global search can identify both.

However, your return requirement says the re-entered IMEI must match IMEI 1 only.

I recommend allowing either recorded IMEI to verify the physical device, unless the client explicitly requires IMEI 1 only.

Store which IMEI slot was used for verification in the return record or audit details.

This makes the return process more practical for dual-SIM devices.

## **P1-07 — Strengthen import-batch records**

Your `import_batches` table currently contains basic information such as:

- Kind.
- File name.
- Row count.
- File reference.

I recommend adding:

```
file_sha256
status
started_at
completed_at
created_by
success_count
error_count
warning_count
import_reference
```

Consider retaining the validation result and a reference to the generated error report.

You need to support safe retries, duplicate file detection, and investigation of failed imports.

Also specify maximum upload size, number of records, parser limits, and protection against malicious or oversized XLSX/CSV files.

# **6. Financial business rules that need clearer definitions**

There are several points I would settle before building reporting.

| Area             | Improvement                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------------- |
| Purchase cost    | Establish whether every phone's cost is always its purchase rate, including opening inventory              |
| Sale discount    | You have the correct proportional distribution model; preserve deterministic poisha allocation             |
| Returns          | Clearly distinguish returned revenue, actual refund and retained return fee                                |
| Supplier returns | Keep supplier refund amounts and below-cost loss separate                                                  |
| Write-off        | Keep stock loss separate from gross profit on sales                                                        |
| Recoveries       | Define whether recovery reverses the original loss, and how multiple write-off/recovery cycles are handled |
| Cancellation     | Ensure cancellation reverses the original financial event exactly once                                     |
| Payment summary  | Show actual money movements rather than migration-created accounting-like records                          |

One further business decision: customer mobile numbers and supplier mobile numbers are currently unique.

Confirm with the client whether two customers can share a phone number, for example family members using the same mobile. A uniqueness rule that is technically clean can still create counter-workflow problems.

# **7. Production operations and availability**

## **P1-08 — Reconcile uptime and recovery objectives**

Your current targets:

| Target             | Defined value      |
| ------------------ | ------------------ |
| Availability       | 99.5%              |
| RPO                | 15 minutes         |
| RTO                | 4 hours            |
| Application server | One VM             |
| Database           | Managed PostgreSQL |

There is a mismatch.

The shop's specified operating hours are 09:00–23:00.

That is approximately 420 operating hours in a 30-day month.

A 99.5% availability target allows approximately:

\\[ 420 \times 0.005 = 2.1 \text{ hours} \\]

But your RTO allows a recovery period of up to four hours.

A single serious failure could exceed your monthly downtime allowance.

The single application VM is also a single point of failure.

### **Choose one approach**

**Option A — Keep infrastructure simple**

Keep one VM, accept the operational risk, and revise the availability and recovery objectives to match what the hosting design can realistically achieve.

**Option B — Improve availability**

Introduce a second application instance or another practical failover mechanism, then test recovery and deployment behavior.

For this single-shop application, I would initially prefer Option A, provided the client explicitly accepts the outage risk.

Do not promise 99.5% availability without validating the complete system against that objective.

## **P1-09 — Improve the offline fallback procedure**

Your system is online-only.

Your fallback says that paper sales should be recorded and entered into the application later.

But sales are always dated today.

What happens if the system is unavailable overnight and the paper transactions cannot be entered until the following day?

I recommend documenting:

1. Who authorizes paper-based trading during downtime.
2. How devices sold on paper are marked unavailable.
3. Which invoice-number sequence is used.
4. How customer and payment details are recorded.
5. How outstanding paper transactions are reconciled.
6. How same-day date restrictions are handled if the outage spans midnight.
7. Who approves the final reconciliation.

Also consider a secondary internet connection or mobile hotspot.

A paper fallback is only useful when staff can follow a repeatable procedure without guessing.

## **P1-10 — Correct backup-storage permissions**

Your deployment documentation says backup credentials are write-only.

However, your worker also deletes old backups after 30 days.

A truly write-only identity cannot delete those objects.

Use the storage provider's lifecycle-retention policy, or define narrowly scoped deletion permissions in the separate backup account.

Also ensure the client has independent access to the backup encryption key.

References:

- [Deployment & Operations — 11](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/11-deployment-operations.md?utm_source=chatgpt.com)
- [ADR-0015 — Hosting and Backups](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/adr/0015-hosting-and-backups.md?utm_source=chatgpt.com)

# **8. Frontend and API improvements**

Your frontend architecture is appropriate.

I would retain:

- Next.js App Router.
- TanStack Query for server state.
- React Hook Form.
- Shared Zod validation schemas.
- Component-based feature organization.
- API-driven data.
- The confirmed demo's visual layout.

However, establish these rules during implementation.

### **Frontend rules**

1. Do not store business data in `localStorage`.
2. Do not calculate authoritative financial totals in the browser.
3. Do not trust frontend role checks.
4. Preserve incomplete form data following a failed request.
5. Make every transaction submission idempotent.
6. Invalidate the correct query keys after mutations.
7. Handle stale records explicitly.
8. Avoid creating unnecessarily large frontend feature components.

### **Backend rules**

1. Controllers should only handle HTTP concerns.
2. Application services should coordinate business transactions.
3. Domain functions should contain pure business rules.
4. Repositories should manage database access.
5. Presenters should construct permission-aware responses.
6. Audit writes should occur in the same transaction as the business operation.
7. Only the inventory service should change device statuses.
8. Database constraints should protect critical invariants.

Your architecture already follows most of these principles. The important part now is enforcing them consistently in code.

### **One API contract improvement**

Your API document says Zod schemas in `packages/contracts` will be the source of truth for OpenAPI.

However, the current OpenAPI file says it was generated from the endpoint table in document 07 until the contracts are implemented.

That is fine as a temporary arrangement, but after M0, choose one canonical source:

```
packages/contracts
       |
       v
OpenAPI generation
       |
       v
API implementation
       |
       v
Frontend validation
```

Add an automated OpenAPI drift check to CI.

Also align the authentication endpoint examples: some security diagrams show `/api/auth/login`, while the API contract uses `/api/v1/auth/login`.

# **9. Engineering standards and CI/CD review**

Important implementation gap

Your engineering standards are detailed, especially around:

- TypeScript strictness.
- Module boundaries.
- Linting.
- Unused-code detection.
- Formatting.
- Documentation references.
- Database migrations.
- PR review.
- Security scanning.

I would preserve them.

However, I found three concrete issues in the current scaffolding.

### **Issue A — E2E tests can pass without tests**

Your current workflow runs:

```
pnpm --filter @bt/web e2e
```

And the script includes:

```
playwright test --pass-with-no-tests
```

This is acceptable as temporary scaffolding while the application is being initialized.

It is not acceptable as a permanent production gate.

A pull request must not pass merely because it contains zero E2E tests.

When the first E2E workflow is introduced:

- Install the supported Playwright browsers.
- Start the real web and API services.
- Apply database migrations.
- Seed test data.
- Execute the test suite.
- Fail if the expected tests are missing.

### **Issue B — GitHub Actions are not pinned to commit hashes**

Your engineering standard says GitHub Actions must be pinned by commit hash.

But current workflows use references such as:

```
uses: actions/checkout@v4
uses: actions/setup-node@v4
```

These are version tags, not immutable commit references.

Align the actual workflows with your own supply-chain security policy.

### **Issue C — Branch protection is not yet enabled**

Your delivery plan explicitly identifies branch protection as remaining work.

Before serious development begins, configure protection for `v2`:

- Pull requests required.
- CI checks required.
- At least one approving review.
- Force pushes disabled.
- Direct production changes restricted.
- Required checks must include the real test suite.

References: [16-engineering-standards.md](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/16-engineering-standards.md?utm_source=chatgpt.com), [CI workflow](https://github.com/Tatonmoy112/brother-telecom/blob/v2/.github/workflows/ci.yml?utm_source=chatgpt.com), [Security workflow](https://github.com/Tatonmoy112/brother-telecom/blob/v2/.github/workflows/security.yml?utm_source=chatgpt.com).

# **10. Technology-stack consistency**

Your stack is good, but the documented versions need to be standardized.

For example:

| Component      | Different definitions                                              |
| -------------- | ------------------------------------------------------------------ |
| Node.js        | `.node-version` uses 24; architecture and NFR refer to 22          |
| PostgreSQL     | Local/CI use 17; architecture and NFR state 16 or later            |
| OpenAPI source | Contract schemas versus temporary document-generated specification |

I recommend selecting and documenting one exact supported Node.js major and one PostgreSQL major for development, CI, staging, and production.

For example:

```
Node.js: 24
PostgreSQL: 17
```

These are a proposed consistency baseline based on the versions already present in the repository, not a claim that I independently verified every hosting provider's support status.

Pin the actual Docker images and CI versions, and test migration compatibility against the same PostgreSQL major used in production.

# **11. Project management and delivery-plan feedback**

Your M0–M7 milestone structure is good.

The 20-week delivery estimate, however, needs more careful planning.

## **11.1 Current milestones**

| Milestone | Scope                       | Duration     |
| --------- | --------------------------- | ------------ |
| M0        | Foundation                  | 2 weeks      |
| M1        | Authentication and settings | 2 weeks      |
| M2        | Catalog and parties         | 2 weeks      |
| M3        | Purchasing and inventory    | 3 weeks      |
| M4        | Sales and invoice           | 3 weeks      |
| M5        | Returns and adjustments     | 3 weeks      |
| M6        | Reports and dashboard       | 2 weeks      |
| M7        | Hardening and go-live       | 3 weeks      |
| **Total** |                             | **20 weeks** |

The sequence makes business sense.

You cannot properly test sales until purchasing and inventory work. You cannot properly validate reports until the transaction workflows exist.

## **11.2 What I would change**

### **Improvement A — Add a documented contingency**

Twenty weeks is an estimate after documentation approval.

It does not account explicitly for:

- Client response delays.
- UAT feedback.
- Import-data problems.
- Architecture changes.
- Production deployment issues.
- Defects discovered during real-world testing.

Add an explicit contingency rather than presenting the illustrative schedule as a guaranteed delivery date.

### **Improvement B — Start QA earlier**

Your plan allocates QA half-time from M2.

I would involve QA from M0.

QA should help validate:

- Acceptance criteria.
- API contracts.
- Database rules.
- Concurrency scenarios.
- Data-import validation.
- Financial calculation test cases.

Do not wait until development is almost finished to verify business behavior.

### **Improvement C — Strengthen M7**

Three weeks for all of the following is ambitious:

- Full security review.
- Performance testing.
- Concurrency tests.
- Cross-browser testing.
- Accessibility testing.
- Large-data exports.
- Import rehearsal.
- Backup restoration.
- Production infrastructure.
- Client UAT.
- Training.
- Cutover.

You may finish implementation within 20 weeks, but go-live readiness deserves its own realistic schedule.

### **Improvement D — Formalize post-launch support**

Your delivery plan refers to a 14-day support period, but the actual warranty and maintenance agreement remains to be defined.

Before go-live, agree:

- Who owns hosting and domain accounts.
- Who pays ongoing hosting costs.
- Who receives production alerts.
- Who manages database backups.
- Who handles critical incidents.
- How quickly critical defects are addressed.
- What happens after the warranty period.
- How future change requests are charged.

The software is not finished operationally when the deployment succeeds.

Reference: [Delivery Plan — 13](https://github.com/Tatonmoy112/brother-telecom/blob/v2/docs/13-delivery-plan.md?utm_source=chatgpt.com)

# **12. My recommended production-readiness roadmap**

I would now organize the remaining work into six stages.

1. **Stage 0 — Business and product validation**

   Must complete first

   Resolve client questions, financial policy, returns, migration data, invoice numbering, user permissions, hosting and recovery requirements.

   **Deliverable:** Approved BRD, PRD and decision log.
2. **Stage 1 — Architecture and data-model validation**

   Correct payment invariants, opening-stock flow, stock-value definitions, transaction lock ordering, idempotency and financial event calculations.

   **Deliverable:** Approved architecture, database schema, ADRs, API contract and migration strategy.
3. **Stage 2 — Engineering foundation**

   Complete M0 with real application bootstrapping, database connectivity, migrations, logging, configuration validation, CI and test infrastructure.

   **Deliverable:** A working local environment and staging deployment.
4. **Stage 3 — Core business implementation**

   Implement authentication, permissions, catalog, parties, purchasing, IMEI inventory, sales, invoice generation and transactional safeguards.

   **Deliverable:** An end-to-end working shop workflow.
5. **Stage 4 — Business validation and reporting**

   Implement returns, exchanges, cancellations, stock adjustments, stock verification, reports, dashboard and imports.

   **Deliverable:** Reconciled financial and inventory records, verified against known scenarios.
6. **Stage 5 — Production hardening and go-live**

   Complete security testing, load testing, restore drills, data migration, UAT, training, deployment and support handover.

   **Deliverable:** Client-approved production release.

## **12.1 Implementation order I recommend**

The best way to reduce risk is to build one complete business workflow before expanding every screen.

My suggested first vertical slice:

```
Authentication
      |
      v
Create supplier
      |
      v
Create product
      |
      v
Record purchase
      |
      v
Create device + IMEI
      |
      v
Inventory appears
      |
      v
Create customer
      |
      v
Preview sale
      |
      v
Confirm sale
      |
      v
Generate invoice
      |
      v
Payment record
      |
      v
Audit and reconciliation
```

Then implement returns and cancellations.

This validates the most important business behavior early:

**Can the application reliably record a phone entering the shop, track it, sell it, and maintain correct financial and inventory history?**

If that works, the remaining features become much easier to integrate.

# **13. Final priority checklist**

Here is the order I would use to manage the actual improvements.

**Review action tracker**

# **0/28**

**P0 — Before implementation and schema freeze**

Get written client approval for all 24 open questions or their defaults.

Redesign opening-stock migration to avoid artificial Cash payments.

Preserve original acquisition dates during opening-stock import.

Define bulk import capacity beyond the 200-line purchase limit.

Correct retained-return-fee and net-revenue formulas.

Resolve In Stock versus Quarantined inventory valuation.

Standardize transaction lock ordering across all documents.

Fix concurrent idempotency reservation and replay behavior.

Strengthen payment-allocation database constraints.

**P1 — Before production workflows are complete**

Standardize login failure responses and rate limits.

Reconcile session-token pepper and cookie configuration.

Define the customer-data redaction process.

Clarify the Staff+P confidentiality exception.

Use decimal-string money conversion.

Validate IMEI search indexes against production-sized data.

Support or explicitly restrict IMEI 2 return verification.

Reconcile 99.5% availability with the four-hour RTO.

Document the complete paper fallback and recovery process.

Fix backup retention permissions and policies.

Align Node.js/PostgreSQL versions across environments.

Remove the E2E pass-with-no-tests condition for release CI.

Pin GitHub Actions and enable v2 branch protection.

**P2 — Before client acceptance and handover**

Complete large-data, concurrency and performance verification.

Complete privacy, export and import security tests.

Complete backup restoration and production rollback rehearsal.

Complete real-data migration and inventory reconciliation.

Finalize warranty, maintenance and operational ownership.

Get UAT sign-off and production cutover approval.

Reset checklist

# **14. Final professional assessment**

| Area                     | Assessment                                                  |
| ------------------------ | ----------------------------------------------------------- |
| Business understanding   | Strong                                                      |
| Product scope            | Strong                                                      |
| Technology selection     | Appropriate                                                 |
| Application architecture | Strong                                                      |
| Database design          | Good, but important corrections required                    |
| API design               | Good foundation                                             |
| Security design          | Good foundation, inconsistencies to resolve                 |
| Financial integrity      | Requires correction before implementation                   |
| Concurrency design       | Good concepts, but conflicting lock/idempotency details     |
| Testing strategy         | Very strong proposed coverage                               |
| CI/CD                    | Initial scaffolding; not yet a complete production gate     |
| Deployment               | Reasonable baseline, availability objectives need alignment |
| Data migration           | Requires significant improvement                            |
| Project delivery plan    | Good structure; timeline and resourcing need validation     |

## **My verdict**

Keep the overall architecture

I would not restart this project or change its technology stack.

Your modular monolith, IMEI-level inventory, PostgreSQL data model, role-based security, immutable business transactions, traceability matrix and test-first approach are all worth preserving.

However, I would treat the following as mandatory before the affected modules are implemented:

1. Fix the opening-stock migration design.
2. Define one consistent financial calculation model.
3. Resolve inventory valuation definitions.
4. Correct transaction lock ordering.
5. Implement proper concurrent idempotency.
6. Strengthen payment allocation integrity.
7. Obtain the client's approval for unresolved business assumptions.

**The most important principle for this project is financial and inventory correctness.** A visually polished dashboard is not a successful shop-management system if a phone can be sold twice, purchase history is misleading, refunds are calculated incorrectly, or stock values do not reconcile.

My recommendation is to complete Stage 0 and Stage 1 first, update the relevant documents in `v2`, and then begin the business implementation using your existing M0–M7 structure.