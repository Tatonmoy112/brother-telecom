import { describe, expect, it } from "vitest";

import {
  app,
  inTransaction,
  insertReturn,
  insertRow,
  insertSale,
  insertShop,
  newId,
  newImei,
  recordPayment,
  RETURNED_ON,
  SOLD_ON,
  unique,
} from "../support/database.js";
import type { Db, InsertedSale, Row, Shop } from "../support/database.js";

// The views every money figure is read from (document 06 §5), on real rows. Each story writes its
// rows in the order the command writes them (document 08 §3), in one transaction, and commits: so
// these tests also prove that the foreign keys and the deferred payment checks allow that order.
// Amounts are small on purpose: a phone bought for 80 and sold for 100 is easy to follow.

const VOID = `voided_at = now(), voided_by = created_by, void_reason = 'Entered by mistake'`;

// ---- The commands, as the rows they write --------------------------------------------------------

type SellInput = { readonly device: string; readonly price: number; readonly header?: Row };

/** A sale of one phone, with the Cash receipt for whatever exchange credit does not cover. */
const sell = async (tx: Db, shop: Shop, input: SellInput): Promise<InsertedSale> => {
  const sale = await insertSale(
    {
      user: shop.user,
      customer: shop.customer,
      lines: [{ device: input.device, price: input.price }],
      ...(input.header ? { header: input.header } : {}),
    },
    tx,
  );
  const credit = Number(input.header?.["exchange_credit_minor"] ?? 0);
  if (input.price > credit) {
    await recordPayment(
      {
        kind: "sale_receipt",
        amount: input.price - credit,
        user: shop.user,
        party: { customer_id: shop.customer },
        target: { sale_id: sale.id },
      },
      tx,
    );
  }
  return sale;
};

const closeLines = async (
  tx: Db,
  sale: string,
  reason: "returned" | "cancelled",
): Promise<void> => {
  await tx.query(
    `update sale_lines set closed_at = now(), closed_reason = $2 where sale_id = $1 and closed_at is null`,
    [sale, reason],
  );
  await tx.query(`update sales set status = $2, version = version + 1 where id = $1`, [
    sale,
    reason,
  ]);
};

const refund = (tx: Db, shop: Shop, amount: number, target: Row): Promise<string> =>
  recordPayment(
    {
      kind: "customer_refund",
      amount,
      user: shop.user,
      party: { customer_id: shop.customer },
      target,
      paidOn: RETURNED_ON,
    },
    tx,
  );

/** The one-line sale comes back and its value is paid out in Cash. */
const returnForRefund = async (
  tx: Db,
  shop: Shop,
  input: { readonly sale: InsertedSale; readonly value: number },
): Promise<string> => {
  const [line] = input.sale.lines;
  if (line === undefined) {
    throw new Error("the sale has no line");
  }
  const returned = await insertReturn(
    { sale: input.sale.id, line, value: input.value, user: shop.user },
    tx,
  );
  await closeLines(tx, input.sale.id, "returned");
  if (input.value > 0) {
    await refund(tx, shop, input.value, { customer_return_id: returned });
  }
  return returned;
};

type Exchange = {
  readonly returned: string;
  readonly replacement: InsertedSale;
  /** Cash the customer added, and Cash the shop paid back: at most one is above zero. */
  readonly customerPays: number;
  readonly shopPays: number;
};

/** The one-line sale comes back and its value is set against a replacement phone. */
const exchange = async (
  tx: Db,
  shop: Shop,
  input: { readonly sale: InsertedSale; readonly value: number } & SellInput,
): Promise<Exchange> => {
  const [line] = input.sale.lines;
  if (line === undefined) {
    throw new Error("the sale has no line");
  }
  const returned = await insertReturn(
    {
      sale: input.sale.id,
      line,
      value: input.value,
      user: shop.user,
      row: { settlement: "exchange" },
    },
    tx,
  );
  await closeLines(tx, input.sale.id, "returned");

  const credit = Math.min(input.value, input.price);
  const replacement = await sell(tx, shop, {
    device: input.device,
    price: input.price,
    header: {
      exchange_of_return_id: returned,
      exchange_credit_minor: credit,
      sold_on: RETURNED_ON,
    },
  });
  const shopPays = Math.max(0, input.value - input.price);
  if (shopPays > 0) {
    await refund(tx, shop, shopPays, { customer_return_id: returned });
  }
  return { returned, replacement, customerPays: input.price - credit, shopPays };
};

const cancel = async (tx: Db, shop: Shop, sale: string, cash: number): Promise<void> => {
  await insertRow(
    "sale_cancellations",
    {
      sale_id: sale,
      cancelled_on: RETURNED_ON,
      reason: "Withdrawn",
      refunded_minor: cash,
      created_by: shop.user,
    },
    tx,
  );
  await closeLines(tx, sale, "cancelled");
  if (cash > 0) {
    await refund(tx, shop, cash, { sale_cancellation_id: sale });
  }
};

type VoidInput = {
  readonly sale: InsertedSale;
  readonly returned: string;
  /** Cash that was paid out on the return. */
  readonly refunded: number;
  readonly exchange?: Exchange;
};

/** The Owner voids a return on the day it was entered (document 08 §3.7). */
const voidReturn = async (tx: Db, shop: Shop, input: VoidInput): Promise<void> => {
  await tx.query(`update customer_returns set ${VOID} where id = $1 and voided_at is null`, [
    input.returned,
  ]);
  await tx.query(
    `update sale_lines set closed_at = null, closed_reason = null where sale_id = $1`,
    [input.sale.id],
  );
  await tx.query(`update sales set status = 'completed', version = version + 1 where id = $1`, [
    input.sale.id,
  ]);
  if (input.refunded > 0) {
    await recordPayment(
      {
        kind: "customer_refund_reversal",
        amount: input.refunded,
        user: shop.user,
        party: { customer_id: shop.customer },
        target: { customer_return_id: input.returned },
        paidOn: RETURNED_ON,
      },
      tx,
    );
  }
  if (input.exchange) {
    await cancel(tx, shop, input.exchange.replacement.id, input.exchange.customerPays);
  }
};

// ---- Reading the views ---------------------------------------------------------------------------

type Figures = {
  readonly total: bigint;
  readonly received: bigint;
  readonly creditIn: bigint;
  readonly refunded: bigint;
  readonly creditOut: bigint;
  readonly collected: bigint;
  readonly fees: bigint;
  readonly revenue: bigint;
  readonly cost: bigint;
  readonly profit: bigint;
  readonly due: bigint;
};

const settlementOf = async (sale: string): Promise<Figures | undefined> => {
  const { rows } = await app.query<Figures>(
    `select total_minor as total, cash_received_minor as received, exchange_credit_in_minor as "creditIn",
            cash_refunded_minor as refunded, exchange_credit_out_minor as "creditOut",
            collected_minor as collected, fees_retained_minor as fees, net_revenue_minor as revenue,
            cost_minor as cost, gross_profit_minor as profit, due_minor as due
       from v_sale_settlement where sale_id = $1`,
    [sale],
  );
  return rows[0];
};

/** The figures of a sale nothing has happened to: sold for `price`, bought for 80, paid in Cash. */
const plain = (price: bigint): Figures => ({
  total: price,
  received: price,
  creditIn: 0n,
  refunded: 0n,
  creditOut: 0n,
  collected: price,
  fees: 0n,
  revenue: price,
  cost: 80n,
  profit: price - 80n,
  due: 0n,
});

const eventsOf = async (sale: string): Promise<Row[]> => {
  const { rows } = await app.query<Row>(
    `select event_on::text as "on", kind, revenue_minor as revenue, cost_minor as cost, units
       from v_financial_events where sale_id = $1 order by event_on, kind, revenue_minor`,
    [sale],
  );
  return rows;
};

const firstDevices = (shop: Shop): [string, string, string] => {
  const [first = "", second = "", third = ""] = shop.devices;
  return [first, second, third];
};

// ---- Sales ---------------------------------------------------------------------------------------

describe("v_sale_settlement and v_financial_events", () => {
  it("a plain sale: collected in full, nothing due", async () => {
    const shop = await insertShop(1);
    const [device] = firstDevices(shop);
    const sale = await inTransaction((tx) => sell(tx, shop, { device, price: 100 }));

    expect(await settlementOf(sale.id)).toEqual(plain(100n));
    expect(await eventsOf(sale.id)).toEqual([
      { on: SOLD_ON, kind: "sale", revenue: 100n, cost: 80n, units: 1 },
    ]);
  });

  it("a sale event names its line, phone, variant, supplier, customer and seller", async () => {
    const shop = await insertShop(1);
    const [device] = firstDevices(shop);
    const sale = await inTransaction((tx) => sell(tx, shop, { device, price: 100 }));

    const { rows } = await app.query(
      `select sale_line_id, device_id, variant_id, supplier_id, customer_id, sold_by
         from v_financial_events where sale_id = $1`,
      [sale.id],
    );
    expect(rows).toEqual([
      {
        sale_line_id: sale.lines[0]?.id,
        device_id: device,
        variant_id: shop.variant,
        supplier_id: shop.supplier,
        customer_id: shop.customer,
        sold_by: shop.user,
      },
    ]);
  });

  // The worked example of SRS §13.3.
  it("a sale of 100 returned for a refund of 90: the shop keeps a fee of 10", async () => {
    const shop = await insertShop(1);
    const [device] = firstDevices(shop);
    const sale = await inTransaction(async (tx) => {
      const sold = await sell(tx, shop, { device, price: 100 });
      await returnForRefund(tx, shop, { sale: sold, value: 90 });
      return sold;
    });

    expect(await eventsOf(sale.id)).toEqual([
      { on: SOLD_ON, kind: "sale", revenue: 100n, cost: 80n, units: 1 },
      { on: RETURNED_ON, kind: "customer_return", revenue: -100n, cost: -80n, units: -1 },
      { on: RETURNED_ON, kind: "return_fee", revenue: 10n, cost: 0n, units: 0 },
    ]);
    expect(await settlementOf(sale.id)).toEqual({
      ...plain(100n),
      refunded: 90n,
      collected: 10n,
      fees: 10n,
      revenue: 10n,
      cost: 0n,
      profit: 10n,
    });
  });

  it("a return at full value has no fee event", async () => {
    const shop = await insertShop(1);
    const [device] = firstDevices(shop);
    const sale = await inTransaction(async (tx) => {
      const sold = await sell(tx, shop, { device, price: 100 });
      await returnForRefund(tx, shop, { sale: sold, value: 100 });
      return sold;
    });

    expect(await eventsOf(sale.id)).toHaveLength(2);
    expect(await settlementOf(sale.id)).toEqual({
      ...plain(100n),
      refunded: 100n,
      collected: 0n,
      revenue: 0n,
      cost: 0n,
      profit: 0n,
    });
  });

  // The three exchange cases of SRS §11.2. Database review DB-01 found the first formula for
  // "collected" left the original sale owing money after every exchange.
  it("an exchange for a dearer phone: value 90, replacement 120, the customer adds 30", async () => {
    const shop = await insertShop(2);
    const [device, next] = firstDevices(shop);
    const story = await inTransaction(async (tx) => {
      const sold = await sell(tx, shop, { device, price: 100 });
      return {
        sold,
        ...(await exchange(tx, shop, { sale: sold, value: 90, device: next, price: 120 })),
      };
    });

    expect(story).toMatchObject({ customerPays: 30, shopPays: 0 });
    expect(await settlementOf(story.sold.id)).toEqual({
      ...plain(100n),
      creditOut: 90n,
      collected: 10n,
      fees: 10n,
      revenue: 10n,
      cost: 0n,
      profit: 10n,
    });
    expect(await settlementOf(story.replacement.id)).toEqual({
      ...plain(120n),
      received: 30n,
      creditIn: 90n,
    });
  });

  it("an exchange for a cheaper phone: value 90, replacement 70, the shop pays back 20", async () => {
    const shop = await insertShop(2);
    const [device, next] = firstDevices(shop);
    const story = await inTransaction(async (tx) => {
      const sold = await sell(tx, shop, { device, price: 100 });
      return {
        sold,
        ...(await exchange(tx, shop, { sale: sold, value: 90, device: next, price: 70 })),
      };
    });

    expect(story).toMatchObject({ customerPays: 0, shopPays: 20 });
    expect(await settlementOf(story.sold.id)).toEqual({
      ...plain(100n),
      refunded: 20n,
      creditOut: 70n,
      collected: 10n,
      fees: 10n,
      revenue: 10n,
      cost: 0n,
      profit: 10n,
    });
    expect(await settlementOf(story.replacement.id)).toEqual({
      ...plain(70n),
      received: 0n,
      creditIn: 70n,
    });
  });

  it("an exchange for a phone of the same value: no Cash moves", async () => {
    const shop = await insertShop(2);
    const [device, next] = firstDevices(shop);
    const story = await inTransaction(async (tx) => {
      const sold = await sell(tx, shop, { device, price: 100 });
      return {
        sold,
        ...(await exchange(tx, shop, { sale: sold, value: 90, device: next, price: 90 })),
      };
    });

    const { rows } = await app.query(
      `select count(*) as payments from payment_allocations
        where customer_return_id = $1 or sale_id = $2`,
      [story.returned, story.replacement.id],
    );
    expect(rows[0]).toEqual({ payments: 0n });
    expect(await settlementOf(story.sold.id)).toMatchObject({
      collected: 10n,
      revenue: 10n,
      due: 0n,
    });
    expect(await settlementOf(story.replacement.id)).toEqual({
      ...plain(90n),
      received: 0n,
      creditIn: 90n,
    });
  });

  it("an exchange of an exchanged phone: nothing is due on any of the three sales", async () => {
    const shop = await insertShop(3);
    const [device, second, third] = firstDevices(shop);
    const story = await inTransaction(async (tx) => {
      const first = await sell(tx, shop, { device, price: 100 });
      const one = await exchange(tx, shop, { sale: first, value: 90, device: second, price: 120 });
      const two = await exchange(tx, shop, {
        sale: one.replacement,
        value: 110,
        device: third,
        price: 110,
      });
      return { first, middle: one.replacement, last: two.replacement };
    });

    expect(await settlementOf(story.first.id)).toMatchObject({
      collected: 10n,
      revenue: 10n,
      due: 0n,
    });
    // The middle sale took 90 of credit and 30 of Cash, and passed 110 on to the last sale.
    expect(await settlementOf(story.middle.id)).toEqual({
      ...plain(120n),
      received: 30n,
      creditIn: 90n,
      creditOut: 110n,
      collected: 10n,
      fees: 10n,
      revenue: 10n,
      cost: 0n,
      profit: 10n,
    });
    expect(await settlementOf(story.last.id)).toEqual({
      ...plain(110n),
      received: 0n,
      creditIn: 110n,
    });
  });

  it("a cancelled sale: every line reversed once, the receipt refunded, nothing left", async () => {
    const shop = await insertShop(2);
    const [first, second] = firstDevices(shop);
    const sale = await inTransaction(async (tx) => {
      const sold = await insertSale(
        {
          user: shop.user,
          customer: shop.customer,
          lines: [
            { device: first, price: 100 },
            { device: second, price: 200 },
          ],
        },
        tx,
      );
      await recordPayment(
        {
          kind: "sale_receipt",
          amount: 300,
          user: shop.user,
          party: { customer_id: shop.customer },
          target: { sale_id: sold.id },
        },
        tx,
      );
      await cancel(tx, shop, sold.id, 300);
      return sold;
    });

    expect(await eventsOf(sale.id)).toEqual([
      { on: SOLD_ON, kind: "sale", revenue: 100n, cost: 80n, units: 1 },
      { on: SOLD_ON, kind: "sale", revenue: 200n, cost: 80n, units: 1 },
      { on: RETURNED_ON, kind: "cancellation", revenue: -200n, cost: -80n, units: -1 },
      { on: RETURNED_ON, kind: "cancellation", revenue: -100n, cost: -80n, units: -1 },
    ]);
    expect(await settlementOf(sale.id)).toEqual({
      total: 300n,
      received: 300n,
      creditIn: 0n,
      refunded: 300n,
      creditOut: 0n,
      collected: 0n,
      fees: 0n,
      revenue: 0n,
      cost: 0n,
      profit: 0n,
      due: 0n,
    });
  });

  // Edge-case review, stage 1 (C-34): a voided return counts in no figure.
  it("a refund return that is voided: the sale is as it was before the return", async () => {
    const shop = await insertShop(1);
    const [device] = firstDevices(shop);
    const sale = await inTransaction(async (tx) => {
      const sold = await sell(tx, shop, { device, price: 100 });
      const returned = await returnForRefund(tx, shop, { sale: sold, value: 90 });
      await voidReturn(tx, shop, { sale: sold, returned, refunded: 90 });
      return sold;
    });

    expect(await eventsOf(sale.id)).toEqual([
      { on: SOLD_ON, kind: "sale", revenue: 100n, cost: 80n, units: 1 },
    ]);
    expect(await settlementOf(sale.id)).toEqual(plain(100n));
  });

  it("a voided return can be entered again, and only the second one counts", async () => {
    const shop = await insertShop(1);
    const [device] = firstDevices(shop);
    const sale = await inTransaction(async (tx) => {
      const sold = await sell(tx, shop, { device, price: 100 });
      const mistyped = await returnForRefund(tx, shop, { sale: sold, value: 90 });
      await voidReturn(tx, shop, { sale: sold, returned: mistyped, refunded: 90 });
      await returnForRefund(tx, shop, { sale: sold, value: 95 });
      return sold;
    });

    expect(await settlementOf(sale.id)).toEqual({
      ...plain(100n),
      refunded: 95n,
      collected: 5n,
      fees: 5n,
      revenue: 5n,
      cost: 0n,
      profit: 5n,
    });
  });

  it.each([
    ["the customer added Cash", 120],
    ["the shop paid Cash back", 70],
    ["no Cash moved", 90],
  ])("an exchange that is voided, where %s: both sales settle", async (_name, price) => {
    const shop = await insertShop(2);
    const [device, next] = firstDevices(shop);
    const story = await inTransaction(async (tx) => {
      const sold = await sell(tx, shop, { device, price: 100 });
      const swap = await exchange(tx, shop, { sale: sold, value: 90, device: next, price });
      await voidReturn(tx, shop, {
        sale: sold,
        returned: swap.returned,
        refunded: swap.shopPays,
        exchange: swap,
      });
      return { sold, swap };
    });

    // The original sale holds its 100 again: the credit it passed on no longer counts.
    expect(await settlementOf(story.sold.id)).toEqual(plain(100n));
    // The replacement sale is withdrawn: its credit does not count and its Cash went back.
    const cash = BigInt(story.swap.customerPays);
    expect(await settlementOf(story.swap.replacement.id)).toEqual({
      total: BigInt(price),
      received: cash,
      creditIn: 0n,
      refunded: cash,
      creditOut: 0n,
      collected: 0n,
      fees: 0n,
      revenue: 0n,
      cost: 0n,
      profit: 0n,
      due: 0n,
    });
  });
});

// ---- Purchases -----------------------------------------------------------------------------------

type PurchaseFigures = {
  readonly total: bigint;
  readonly paid: bigint;
  readonly returned: bigint;
  readonly refunded: bigint;
  readonly due: bigint;
};

const purchaseSettlementOf = async (purchase: string): Promise<PurchaseFigures | undefined> => {
  const { rows } = await app.query<PurchaseFigures>(
    `select total_minor as total, paid_minor as paid, returned_minor as returned,
            refunded_minor as refunded, due_minor as due
       from v_purchase_settlement where purchase_id = $1`,
    [purchase],
  );
  return rows[0];
};

const lossesOf = async (device: string): Promise<Row[]> => {
  const { rows } = await app.query<Row>(
    `select event_on::text as "on", kind, loss_minor as loss from v_stock_losses
      where device_id = $1 order by event_on, kind`,
    [device],
  );
  return rows;
};

/** Three phones bought for 100 each and paid for in Cash. */
const buyThree = async (): Promise<Shop> => {
  const shop = await insertShop(3, 100);
  await recordPayment({
    kind: "purchase_payment",
    amount: 300,
    user: shop.user,
    party: { supplier_id: shop.supplier },
    target: { purchase_id: shop.purchase },
    paidOn: "2026-11-20",
  });
  return shop;
};

/** One phone goes back to the supplier, who refunds 80 of its cost of 100. */
const returnToSupplier = async (shop: Shop, device: string): Promise<string> =>
  inTransaction(async (tx) => {
    const id = newId();
    await insertRow(
      "supplier_returns",
      {
        id,
        return_no: `SR-${unique()}`,
        device_id: device,
        purchase_id: shop.purchase,
        supplier_id: shop.supplier,
        returned_on: "2026-11-22",
        amount_minor: 80,
        cost_minor: 100,
        settlement: "refund",
        reason: "Dead on arrival",
        from_status: "in_stock",
        created_by: shop.user,
      },
      tx,
    );
    await recordPayment(
      {
        kind: "supplier_refund",
        amount: 80,
        user: shop.user,
        party: { supplier_id: shop.supplier },
        target: { supplier_return_id: id },
        paidOn: "2026-11-22",
      },
      tx,
    );
    return id;
  });

describe("v_purchase_settlement and v_stock_losses", () => {
  it("a purchase paid in full: nothing due", async () => {
    const shop = await buyThree();
    expect(await purchaseSettlementOf(shop.purchase)).toEqual({
      total: 300n,
      paid: 300n,
      returned: 0n,
      refunded: 0n,
      due: 0n,
    });
  });

  it("a phone returned to the supplier below cost: refunded, nothing due, and a stock loss", async () => {
    const shop = await buyThree();
    const [device] = firstDevices(shop);
    await returnToSupplier(shop, device);

    expect(await purchaseSettlementOf(shop.purchase)).toEqual({
      total: 300n,
      paid: 300n,
      returned: 80n,
      refunded: 80n,
      due: 0n,
    });
    expect(await lossesOf(device)).toEqual([
      { on: "2026-11-22", kind: "supplier_return", loss: 20n },
    ]);
  });

  // Edge-case review, stage 2 (C-35).
  it("a supplier return that is voided changes nothing, and its loss is withdrawn", async () => {
    const shop = await buyThree();
    const [device] = firstDevices(shop);
    const returned = await returnToSupplier(shop, device);
    await inTransaction(async (tx) => {
      await tx.query(`update supplier_returns set ${VOID} where id = $1 and voided_at is null`, [
        returned,
      ]);
      await recordPayment(
        {
          kind: "supplier_refund_reversal",
          amount: 80,
          user: shop.user,
          party: { supplier_id: shop.supplier },
          target: { supplier_return_id: returned },
          paidOn: "2026-11-22",
        },
        tx,
      );
    });

    expect(await purchaseSettlementOf(shop.purchase)).toEqual({
      total: 300n,
      paid: 300n,
      returned: 0n,
      refunded: 0n,
      due: 0n,
    });
    expect(await lossesOf(device)).toEqual([]);
  });

  it("a voided purchase: total, paid and due are all zero", async () => {
    const shop = await buyThree();
    await inTransaction(async (tx) => {
      await tx.query(`update purchases set ${VOID} where id = $1 and voided_at is null`, [
        shop.purchase,
      ]);
      await recordPayment(
        {
          kind: "purchase_payment_reversal",
          amount: 300,
          user: shop.user,
          party: { supplier_id: shop.supplier },
          target: { purchase_id: shop.purchase },
          paidOn: "2026-11-20",
        },
        tx,
      );
    });

    expect(await purchaseSettlementOf(shop.purchase)).toEqual({
      total: 0n,
      paid: 0n,
      returned: 0n,
      refunded: 0n,
      due: 0n,
    });
  });

  it("a supplier return at cost is no stock loss", async () => {
    const shop = await insertShop(1, 100);
    const [device] = firstDevices(shop);
    await insertRow("supplier_returns", {
      id: newId(),
      return_no: `SR-${unique()}`,
      device_id: device,
      purchase_id: shop.purchase,
      supplier_id: shop.supplier,
      returned_on: "2026-11-22",
      amount_minor: 100,
      cost_minor: 100,
      settlement: "refund",
      reason: "Wrong colour",
      from_status: "in_stock",
      created_by: shop.user,
    });
    expect(await lossesOf(device)).toEqual([]);
  });

  // SRS §13.3: the net loss of a phone is its cost while it is written off, and zero otherwise.
  it("a phone written off, recovered and written off again is lost once", async () => {
    const shop = await insertShop(1);
    const [device] = firstDevices(shop);
    const adjust = (
      action: string,
      moves: readonly [string, string, string, number],
    ): Promise<void> =>
      insertRow("stock_adjustments", {
        id: newId(),
        adjustment_no: `ADJ-${unique()}`,
        device_id: device,
        adjusted_on: moves[0],
        action,
        from_status: moves[1],
        to_status: moves[2],
        reason: "Counted again",
        loss_minor: moves[3],
        created_by: shop.user,
      });
    await adjust("quarantine", ["2026-11-21", "in_stock", "quarantined", 0]);
    await adjust("write_off", ["2026-11-22", "quarantined", "written_off", 80]);
    await adjust("recover", ["2026-11-23", "written_off", "quarantined", -80]);
    await adjust("write_off", ["2026-11-24", "quarantined", "written_off", 80]);

    expect(await lossesOf(device)).toEqual([
      { on: "2026-11-22", kind: "write_off", loss: 80n },
      { on: "2026-11-23", kind: "recover", loss: -80n },
      { on: "2026-11-24", kind: "write_off", loss: 80n },
    ]);
    const { rows } = await app.query(
      `select sum(loss_minor)::bigint as net from v_stock_losses where device_id = $1`,
      [device],
    );
    expect(rows[0]).toEqual({ net: 80n });
  });
});

// ---- Stock ---------------------------------------------------------------------------------------

describe("v_stock_summary", () => {
  const summaryOf = async (devices: readonly string[]): Promise<Record<string, unknown>[]> => {
    const { rows } = await app.query<Record<string, unknown>>(
      `select device_id, status, source, source_no, imei1, acquired_on::text as acquired_on, cost_minor,
              target_price_minor, variant_id, storage, ram, color, supplier_id
         from v_stock_summary where device_id = any($1) order by source, status`,
      [devices],
    );
    return rows;
  };

  const setStatus = (device: string, status: string): Promise<unknown> =>
    app.query(`update devices set status = $2, version = version + 1 where id = $1`, [
      device,
      status,
    ]);

  const addImei = (device: string, slot: number, released: boolean): Promise<string> => {
    const imei = newImei();
    return insertRow("device_imeis", {
      id: newId(),
      device_id: device,
      slot,
      imei,
      released_at: released ? "2026-11-21T04:00:00Z" : null,
    }).then(() => imei);
  };

  it("lists the phones the shop holds, In Stock and Quarantined, and no others", async () => {
    const shop = await insertShop(5);
    const [available = "", held = "", sold = "", voided = "", lost = ""] = shop.devices;
    await setStatus(held, "quarantined");
    await setStatus(sold, "sold");
    await setStatus(voided, "voided");
    await setStatus(lost, "written_off");

    const rows = await summaryOf(shop.devices);
    expect(rows.map((row) => [row["device_id"], row["status"]])).toEqual([
      [available, "in_stock"],
      [held, "quarantined"],
    ]);
  });

  it("shows the purchase number, and the IMEI 1 that is in force", async () => {
    const shop = await insertShop(1);
    const [device] = firstDevices(shop);
    // A mistyped IMEI 1 was corrected: the old row is released and a new one is in force.
    await addImei(device, 1, true);
    const imei1 = await addImei(device, 1, false);
    await addImei(device, 2, false);

    const purchase = await app.query<{ purchase_no: string }>(
      `select purchase_no from purchases where id = $1`,
      [shop.purchase],
    );
    expect(await summaryOf([device])).toEqual([
      {
        device_id: device,
        status: "in_stock",
        source: "purchase",
        source_no: purchase.rows[0]?.purchase_no,
        imei1,
        acquired_on: "2026-11-20",
        cost_minor: 80n,
        target_price_minor: 100n,
        variant_id: shop.variant,
        storage: "256 GB",
        ram: "8 GB",
        color: "Black",
        supplier_id: shop.supplier,
      },
    ]);
  });

  it("shows the opening-stock number for a phone that was imported, with or without a supplier", async () => {
    const shop = await insertShop(0);
    const [batch, device, openingNo] = [newId(), newId(), `OPN-${unique()}`];
    await insertRow("import_batches", {
      id: batch,
      batch_no: `IMP-${unique()}`,
      opening_no: openingNo,
      kind: "opening_stock",
      file_name: "opening.xlsx",
      file_sha256: Buffer.from(batch),
      status: "imported",
      started_at: "2026-11-19T04:00:00Z",
      row_count: 1,
      created_by: shop.user,
    });
    await insertRow("devices", {
      id: device,
      code: `DEV-${unique()}`,
      variant_id: shop.variant,
      source: "opening_stock",
      opening_batch_id: batch,
      cost_minor: 80,
      target_price_minor: 100,
      acquired_on: "2026-11-19",
      status: "in_stock",
      last_event_on: "2026-11-19",
      created_by: shop.user,
    });

    expect(await summaryOf([device])).toMatchObject([
      {
        device_id: device,
        source: "opening_stock",
        source_no: openingNo,
        imei1: null,
        supplier_id: null,
      },
    ]);
  });

  it("names the brand, the model and the supplier", async () => {
    const shop = await insertShop(1);
    const [device] = firstDevices(shop);
    const { rows } = await app.query(
      `select v.brand_name = b.name as brand, v.model_name = m.name as model, v.supplier_name = s.name as supplier,
              v.device_code = d.code as code
         from v_stock_summary v
         join devices d on d.id = v.device_id
         join models m on m.id = v.model_id
         join brands b on b.id = v.brand_id
         join suppliers s on s.id = v.supplier_id
        where v.device_id = $1`,
      [device],
    );
    expect(rows).toEqual([{ brand: true, model: true, supplier: true, code: true }]);
  });
});
