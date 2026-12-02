import { drizzle } from "drizzle-orm/node-postgres";
import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { applyMigrations } from "../../src/platform/db/migrate.js";
import * as schema from "../../src/platform/db/schema/index.js";
import { ASSERTIONS } from "../../src/worker/reconciliation/assertions/index.js";
import { reconcile } from "../../src/worker/reconciliation/reconcile.js";
import type { Reconciliation } from "../../src/worker/reconciliation/reconcile.js";
import { openPool } from "../support/platform.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";

import { buildHealthyShop } from "./healthy-shop.js";
import type { HealthyShop } from "./healthy-shop.js";

// TC-X-04: the reconciliation checks of document 06 §6 pass on a healthy shop and each one fails
// when a row is made wrong on purpose.
//
// The checks look at every row, so these tests have a database of their own. The shop is built
// once. Each corruption is made inside a transaction of the schema owner and rolled back, so the
// next test finds the shop whole. Where a constraint makes a corruption impossible, the test first
// removes that constraint inside the same transaction: the check is then seen to be a real second
// line, not a copy of the first.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);

const owner = openPool({ max: 2, connectionString: own.migratorUrl });
const shop: HealthyShop = await buildHealthyShop(owner);

/** Makes the shop wrong, runs every check on what the transaction sees, and puts it all back. */
const afterDamage = async (
  damage: (db: pg.PoolClient) => Promise<void>,
): Promise<Reconciliation> => {
  const client = await owner.connect();
  try {
    await client.query("begin");
    await damage(client);
    return await reconcile(drizzle(client, { schema }));
  } finally {
    await client.query("rollback");
    client.release();
  }
};

const one = async (db: pg.PoolClient, sql: string, params: unknown[] = []): Promise<string> => {
  const result = await db.query<{ id: string }>(sql, params);
  const id = result.rows[0]?.id;
  if (id === undefined) {
    throw new Error(`no row for: ${sql}`);
  }
  return id;
};

const SECOND_LINE = `insert into sale_lines (id, sale_id, line_no, device_id, price_minor, discount_minor,
  cost_minor, target_price_minor, description, imei1, warranty_text)
  select gen_random_uuid(), $1, 2, $2, 100, 0, 80, 100, 'Model One', '350000000000999', ''`;

const COPY_ALLOCATION = `insert into payment_allocations (id, payment_id, payment_kind, sale_id, amount_minor)
  select gen_random_uuid(), payment_id, payment_kind, sale_id, amount_minor
    from payment_allocations where sale_id = $1`;

type Case = {
  readonly id: string;
  readonly what: string;
  /** How many rows the check must report. */
  readonly count?: number;
  /** Other checks that the same damage rightly trips: one wrong row can break several rules. */
  readonly also?: readonly string[];
  readonly damage: (db: pg.PoolClient) => Promise<void>;
};

const CASES: readonly Case[] = [
  // ---- R-01 --------------------------------------------------------------------------------
  {
    id: "R-01",
    what: "a purchase line whose rate no longer adds up to the purchase subtotal",
    damage: async (db) => {
      await db.query(
        "update purchase_lines set rate_minor = rate_minor + 1 where purchase_id = $1 and line_no = 1",
        [shop.purchase.id],
      );
    },
  },
  {
    id: "R-01",
    what: "a phone whose cost no longer adds up to the purchase total",
    damage: async (db) => {
      await db.query("update devices set cost_minor = cost_minor + 1 where id = $1", [
        shop.onShelf,
      ]);
    },
  },
  {
    id: "R-01",
    what: "an opening-stock batch whose total is not the sum of its phones",
    damage: async (db) => {
      await db.query(
        "update import_batches set total_cost_minor = total_cost_minor + 1 where id = $1",
        [shop.openingBatch.id],
      );
    },
  },
  {
    id: "R-01",
    what: "an opening-stock batch whose count is not the number of its phones",
    damage: async (db) => {
      await db.query(
        "update import_batches set success_count = success_count + 1, row_count = row_count + 1 where id = $1",
        [shop.openingBatch.id],
      );
    },
  },
  // ---- R-02 --------------------------------------------------------------------------------
  {
    id: "R-02",
    what: "a sale line whose price no longer adds up to the sale's subtotal",
    also: ["R-04", "R-10"],
    damage: async (db) => {
      await db.query("update sale_lines set price_minor = price_minor + 1 where id = $1", [
        shop.plainSale.line,
      ]);
    },
  },
  {
    id: "R-02",
    what: "a sale line whose discount no longer adds up to the sale's discount",
    also: ["R-04", "R-10"],
    damage: async (db) => {
      await db.query("update sale_lines set discount_minor = 1 where id = $1", [
        shop.plainSale.line,
      ]);
    },
  },
  // ---- R-03 --------------------------------------------------------------------------------
  {
    id: "R-03",
    what: "a payment with a second allocation",
    also: ["R-04"],
    damage: async (db) => {
      await db.query(
        "alter table payment_allocations drop constraint payment_allocations_payment_uq",
      );
      await db.query(COPY_ALLOCATION, [shop.plainSale.id]);
    },
  },
  {
    id: "R-03",
    what: "a payment whose allocation is for another amount",
    also: ["R-04"],
    damage: async (db) => {
      await db.query(
        "alter table payment_allocations drop constraint payment_allocations_payment_fk",
      );
      await db.query(
        "update payment_allocations set amount_minor = amount_minor - 1 where sale_id = $1",
        [shop.plainSale.id],
      );
    },
  },
  {
    id: "R-03",
    what: "a payment with no allocation at all",
    also: ["R-04"],
    damage: async (db) => {
      await db.query("delete from payment_allocations where sale_id = $1", [shop.plainSale.id]);
    },
  },
  // ---- R-04 --------------------------------------------------------------------------------
  {
    id: "R-04",
    what: "a sale whose receipt is missing, so money is due",
    damage: async (db) => {
      const payment = await one(
        db,
        "delete from payment_allocations where sale_id = $1 returning payment_id as id",
        [shop.plainSale.id],
      );
      await db.query("delete from payments where id = $1", [payment]);
    },
  },
  {
    id: "R-04",
    what: "a purchase whose payment is missing, so money is due",
    damage: async (db) => {
      const payment = await one(
        db,
        "delete from payment_allocations where purchase_id = $1 returning payment_id as id",
        [shop.purchase.id],
      );
      await db.query("delete from payments where id = $1", [payment]);
    },
  },
  // ---- R-05 --------------------------------------------------------------------------------
  {
    id: "R-05",
    what: "a phone marked sold that is on no open sale line",
    also: ["R-07"],
    damage: async (db) => {
      await db.query("update devices set status = 'sold' where id = $1", [shop.onShelf]);
    },
  },
  {
    id: "R-05",
    what: "a phone in stock that is still on an open sale line",
    also: ["R-07"],
    damage: async (db) => {
      await db.query("update devices set status = 'in_stock' where id = $1", [
        shop.plainSale.device,
      ]);
    },
  },
  {
    id: "R-05",
    what: "a sold phone on two open sale lines",
    also: ["R-02", "R-04", "R-10"],
    damage: async (db) => {
      await db.query("drop index sale_lines_open_device_uq");
      await db.query(SECOND_LINE, [shop.discountedSale.id, shop.plainSale.device]);
    },
  },
  // ---- R-06 --------------------------------------------------------------------------------
  {
    id: "R-06",
    what: "a sale marked returned whose line is still open",
    damage: async (db) => {
      await db.query("update sales set status = 'returned' where id = $1", [shop.plainSale.id]);
    },
  },
  {
    id: "R-06",
    what: "a cancelled sale marked completed",
    damage: async (db) => {
      await db.query("update sales set status = 'completed' where id = $1", [
        shop.cancelledSale.id,
      ]);
    },
  },
  {
    id: "R-06",
    what: "a sale marked partially returned with every line closed",
    damage: async (db) => {
      await db.query("update sales set status = 'partially_returned' where id = $1", [
        shop.refundReturn.sale.id,
      ]);
    },
  },
  // ---- R-07 --------------------------------------------------------------------------------
  {
    id: "R-07",
    what: "a phone whose version is ahead of its history",
    damage: async (db) => {
      await db.query("update devices set version = version + 1 where id = $1", [shop.onShelf]);
    },
  },
  {
    id: "R-07",
    what: "a phone whose status differs from its latest event",
    damage: async (db) => {
      await db.query("update devices set status = 'quarantined' where id = $1", [shop.onShelf]);
    },
  },
  // ---- R-08 --------------------------------------------------------------------------------
  {
    id: "R-08",
    what: "a gap in the invoice numbers that no change of the counter explains",
    damage: async (db) => {
      await db.query("update sales set invoice_seq = 1, invoice_no = 'BT-00001' where id = $1", [
        shop.plainSale.id,
      ]);
    },
  },
  {
    id: "R-08",
    what: "one invoice number on two sales",
    // The number is there twice, and the number it was taken from is now missing.
    count: 2,
    damage: async (db) => {
      await db.query("alter table sales drop constraint sales_invoice_seq_uq");
      await db.query("alter table sales drop constraint sales_invoice_no_uq");
      await db.query("update sales set invoice_seq = 1001, invoice_no = 'BT-01001' where id = $1", [
        shop.discountedSale.id,
      ]);
    },
  },
  {
    id: "R-08",
    what: "a jump in the numbers whose audit entry is missing",
    damage: async (db) => {
      await db.query("alter table audit_log disable trigger user");
      await db.query("delete from audit_log where action = 'settings.invoicing'");
    },
  },
  // ---- R-09 --------------------------------------------------------------------------------
  {
    id: "R-09",
    what: "a receipt recorded for another customer than the sale's",
    damage: async (db) => {
      await db.query(
        `update payments set customer_id = $2
          where id = (select payment_id from payment_allocations where sale_id = $1)`,
        [shop.plainSale.id, shop.people.otherCustomer],
      );
    },
  },
  {
    id: "R-09",
    what: "a payment of a kind that is not allowed for a sale",
    also: ["R-04"],
    damage: async (db) => {
      await db.query(
        "alter table payment_allocations drop constraint payment_allocations_payment_fk",
      );
      await db.query(
        `update payments set kind = 'customer_refund_reversal'
          where id = (select payment_id from payment_allocations where sale_id = $1)`,
        [shop.plainSale.id],
      );
    },
  },
  {
    id: "R-09",
    what: "a refund on a return recorded for another customer",
    damage: async (db) => {
      await db.query(
        `update payments set customer_id = $2
          where id = (select payment_id from payment_allocations where customer_return_id = $1)`,
        [shop.refundReturn.id, shop.people.otherCustomer],
      );
    },
  },
  // ---- R-10 --------------------------------------------------------------------------------
  {
    id: "R-10",
    what: "a return whose copied line amount differs from the line, so the fee is wrong",
    also: ["R-04"],
    damage: async (db) => {
      await db.query("alter table customer_returns drop constraint customer_returns_line_fk");
      await db.query("update customer_returns set line_amount_minor = 95 where id = $1", [
        shop.refundReturn.id,
      ]);
    },
  },
  {
    id: "R-10",
    what: "a cancelled sale that still carries revenue",
    also: ["R-04", "R-06"],
    damage: async (db) => {
      await db.query(
        `insert into sale_cancellations (sale_id, cancelled_on, reason, refunded_minor, created_by)
         values ($1, '2026-11-26', 'Withdrawn', 0, $2)`,
        [shop.refundReturn.sale.id, shop.people.owner],
      );
    },
  },
  // ---- R-11 --------------------------------------------------------------------------------
  {
    id: "R-11",
    what: "a return whose value was neither refunded nor credited in full",
    also: ["R-04"],
    damage: async (db) => {
      const payment = await one(
        db,
        "delete from payment_allocations where customer_return_id = $1 returning payment_id as id",
        [shop.refundReturn.id],
      );
      await db.query("delete from payments where id = $1", [payment]);
    },
  },
  {
    id: "R-11",
    what: "a return settled by refund that nevertheless has a replacement sale",
    also: ["R-04"],
    damage: async (db) => {
      await db.query("update customer_returns set settlement = 'refund' where id = $1", [
        shop.exchange.returned,
      ]);
    },
  },
  {
    id: "R-11",
    what: "a replacement sale whose total is not covered by its credit and Cash",
    // The sale is short of its total, and the return's value is no longer accounted for in full.
    count: 2,
    also: ["R-04"],
    damage: async (db) => {
      await db.query(
        "update sales set exchange_credit_minor = exchange_credit_minor - 5 where id = $1",
        [shop.exchange.replacement.id],
      );
    },
  },
  // ---- R-13 --------------------------------------------------------------------------------
  {
    id: "R-13",
    what: "a staff sale below the price limit with no approval",
    count: 2,
    damage: async (db) => {
      // The sale loses its approval, and the approval is left used by no sale: both are wrong.
      await db.query("update sales set approval_id = null where id = $1", [shop.approved.sale.id]);
    },
  },
  {
    id: "R-13",
    what: "an approval marked used that no sale refers to",
    damage: async (db) => {
      await db.query(
        `insert into sale_approvals (id, approved_by, requested_by, request_hash, expires_at, used_at)
         values (gen_random_uuid(), $1, $2, '\\x00', now(), now())`,
        [shop.people.owner, shop.people.staff],
      );
    },
  },
  {
    id: "R-13",
    what: "an approval used by two sales",
    damage: async (db) => {
      await db.query("drop index sales_approval_uq");
      await db.query("update sales set approval_id = $2 where id = $1", [
        shop.plainSale.id,
        shop.approved.approval,
      ]);
    },
  },
  // ---- R-14 --------------------------------------------------------------------------------
  {
    id: "R-14",
    what: "an invoice counter that is not ahead of the numbers already issued",
    damage: async (db) => {
      await db.query("update document_counters set next_value = 5001 where key = 'invoice'");
    },
  },
  // ---- R-15 --------------------------------------------------------------------------------
  {
    id: "R-15",
    what: "a phone in the shop with no IMEI 1 in force",
    also: ["R-17"],
    damage: async (db) => {
      await db.query("update device_imeis set released_at = now() where device_id = $1", [
        shop.onShelf,
      ]);
    },
  },
  {
    id: "R-15",
    what: "a phone whose only IMEI is in slot 2",
    damage: async (db) => {
      await db.query("update device_imeis set slot = 2 where device_id = $1", [shop.onShelf]);
    },
  },
  // ---- R-16 --------------------------------------------------------------------------------
  {
    id: "R-16",
    what: "a voided return whose refund was not reversed",
    also: ["R-04"],
    damage: async (db) => {
      const payment = await one(
        db,
        `delete from payment_allocations
          where customer_return_id = $1 and payment_kind = 'customer_refund_reversal'
          returning payment_id as id`,
        [shop.voidedReturn.id],
      );
      await db.query("delete from payments where id = $1", [payment]);
    },
  },
  {
    id: "R-16",
    what: "a voided exchange whose replacement sale is still in force",
    also: ["R-04", "R-05", "R-06", "R-10"],
    damage: async (db) => {
      const payment = await one(
        db,
        "delete from payment_allocations where sale_cancellation_id = $1 returning payment_id as id",
        [shop.voidedExchange.replacement.id],
      );
      await db.query("delete from payments where id = $1", [payment]);
      await db.query("delete from sale_cancellations where sale_id = $1", [
        shop.voidedExchange.replacement.id,
      ]);
    },
  },
  {
    id: "R-16",
    what: "a voided return whose sale line stayed closed",
    also: ["R-05", "R-06"],
    damage: async (db) => {
      await db.query(
        "update sale_lines set closed_at = now(), closed_reason = 'returned' where id = $1",
        [shop.voidedReturn.sale.line],
      );
    },
  },
  // ---- R-17 --------------------------------------------------------------------------------
  {
    id: "R-17",
    what: "a voided purchase with a phone that is not voided",
    // The phone is not voided, and its released IMEI now has no reason either.
    count: 2,
    also: ["R-07", "R-15"],
    damage: async (db) => {
      await db.query("update devices set status = 'in_stock' where id = $1", [
        shop.voidedPurchase.devices[0],
      ]);
    },
  },
  {
    id: "R-17",
    what: "a voided purchase with an IMEI that was not released",
    damage: async (db) => {
      await db.query("update device_imeis set released_at = null where device_id = $1", [
        shop.voidedPurchase.devices[0],
      ]);
    },
  },
  {
    id: "R-17",
    what: "a voided purchase whose payment was not reversed",
    also: ["R-04"],
    damage: async (db) => {
      const payment = await one(
        db,
        `delete from payment_allocations
          where purchase_id = $1 and payment_kind = 'purchase_payment_reversal'
          returning payment_id as id`,
        [shop.voidedPurchase.id],
      );
      await db.query("delete from payments where id = $1", [payment]);
    },
  },
  {
    id: "R-17",
    what: "a voided supplier return whose refund was not reversed",
    also: ["R-04"],
    damage: async (db) => {
      const payment = await one(
        db,
        `delete from payment_allocations
          where supplier_return_id = $1 and payment_kind = 'supplier_refund_reversal'
          returning payment_id as id`,
        [shop.voidedSupplierReturn],
      );
      await db.query("delete from payments where id = $1", [payment]);
    },
  },
  {
    id: "R-17",
    what: "a voided opening-stock batch with a phone that is not voided",
    count: 2,
    also: ["R-07", "R-15"],
    damage: async (db) => {
      await db.query("update devices set status = 'in_stock' where id = $1", [
        shop.voidedBatch.devices[0],
      ]);
    },
  },
  {
    id: "R-17",
    what: "a voided phone whose purchase is not voided",
    also: ["R-07"],
    damage: async (db) => {
      await db.query("update devices set status = 'voided' where id = $1", [shop.onShelf]);
    },
  },
  {
    id: "R-17",
    what: "a released IMEI on a phone that is neither voided nor corrected",
    also: ["R-15"],
    damage: async (db) => {
      await db.query("update device_imeis set released_at = now() where device_id = $1", [
        shop.plainSale.device,
      ]);
    },
  },
];

describe("reconciliation on a healthy shop", () => {
  it("finds nothing wrong", async () => {
    const result = await afterDamage(() => Promise.resolve());

    expect(result.failed).toEqual({});
    expect(result.clauses).toEqual({});
  });

  it("runs the sixteen checks of document 06 §6, all but R-12", async () => {
    const result = await afterDamage(() => Promise.resolve());
    const ids = [...new Set(ASSERTIONS.map((assertion) => assertion.id))];

    expect(ids).toEqual([
      ...["R-01", "R-02", "R-03", "R-04", "R-05", "R-06", "R-07", "R-08", "R-09", "R-10", "R-11"],
      ...["R-13", "R-14", "R-15", "R-16", "R-17"],
    ]);
    expect(result.checked).toBe(ASSERTIONS.length);
  });

  it("gives every clause its own key and its sentence", () => {
    const keys = ASSERTIONS.map((assertion) => assertion.clause);

    expect(new Set(keys).size).toBe(keys.length);
    for (const assertion of ASSERTIONS) {
      expect(assertion.clause.startsWith(assertion.id)).toBe(true);
      expect(assertion.rule.length).toBeGreaterThan(20);
    }
  });

  it("holds every kind of record the checks look at, so none passes for want of rows", async () => {
    const counts = await owner.query<Record<string, number>>(
      `select
         (select count(*) from purchases where voided_at is null)::int as purchases,
         (select count(*) from purchases where voided_at is not null)::int as voided_purchases,
         (select count(*) from import_batches where status = 'imported')::int as batches,
         (select count(*) from import_batches where status = 'voided')::int as voided_batches,
         (select count(*) from sales where status = 'completed')::int as completed,
         (select count(*) from sales where status = 'returned')::int as returned,
         (select count(*) from sales where status = 'cancelled')::int as cancelled,
         (select count(*) from sales where exchange_of_return_id is not null)::int as replacements,
         (select count(*) from sales where approval_id is not null)::int as approved,
         (select count(*) from customer_returns where voided_at is null)::int as returns,
         (select count(*) from customer_returns where voided_at is not null)::int as voided_returns,
         (select count(*) from supplier_returns where voided_at is null)::int as supplier_returns,
         (select count(*) from supplier_returns where voided_at is not null)::int as voided_supplier_returns,
         (select count(*) from stock_adjustments)::int as adjustments,
         (select count(distinct status) from devices)::int as statuses,
         (select count(distinct kind) from payments)::int as payment_kinds`,
    );

    for (const [kind, count] of Object.entries(counts.rows[0] ?? {})) {
      expect(count, kind).toBeGreaterThan(0);
    }
    expect(counts.rows[0]).toMatchObject({ statuses: 6, payment_kinds: 7 });
  });

  it("leaves the shop as it was after a damaged run", async () => {
    await afterDamage(async (db) => {
      await db.query("update sales set status = 'returned' where id = $1", [shop.plainSale.id]);
    });

    expect((await afterDamage(() => Promise.resolve())).failed).toEqual({});
  });
});

describe("each check catches what it is for", () => {
  it.each(CASES)("$id: $what", async ({ id, count, also, damage }) => {
    const result = await afterDamage(damage);

    expect(result.failed[id], JSON.stringify(result.clauses)).toBe(count ?? 1);
    // Nothing else is reported, except the other rules this damage rightly breaks.
    const others = Object.keys(result.failed).filter((other) => other !== id);
    expect(others.filter((other) => !(also ?? []).includes(other))).toEqual([]);
  });

  it("has a case for every clause of every check", async () => {
    const hit = new Set<string>();
    for (const testCase of CASES) {
      const result = await afterDamage(testCase.damage);
      for (const clause of Object.keys(result.clauses)) {
        if (clause.startsWith(testCase.id)) {
          hit.add(clause);
        }
      }
    }

    expect(
      ASSERTIONS.map((assertion) => assertion.clause).filter((clause) => !hit.has(clause)),
    ).toEqual([]);
  }, 120_000);

  it("reports several checks at once, with a count for each", async () => {
    const result = await afterDamage(async (db) => {
      await db.query("update sales set status = 'returned' where status = 'completed'");
      await db.query("update document_counters set next_value = 1 where key = 'invoice'");
    });

    expect(result.failed["R-06"]).toBeGreaterThan(3);
    expect(result.failed["R-14"]).toBe(1);
  });

  it("reports IDs and counts only: no row, no code, no name", async () => {
    const result = await afterDamage(async (db) => {
      await db.query("update sales set status = 'returned' where id = $1", [shop.plainSale.id]);
    });

    expect(JSON.stringify(result)).toMatch(/^[\w{}":,.\-[\]]+$/);
    expect(JSON.stringify(result)).not.toContain(shop.plainSale.id);
  });
});
