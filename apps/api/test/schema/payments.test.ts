import { describe, expect, it } from "vitest";

import {
  app,
  expectRefused,
  inTransaction,
  insertCustomer,
  insertReturn,
  insertRow,
  insertSale,
  insertShop,
  insertSupplier,
  newId,
  PAYMENT_DIRECTIONS,
  recordPayment,
  unique,
} from "../support/database.js";
import type { InsertedSale, PaymentKind, Row, Shop } from "../support/database.js";

const UNIQUE = "23505";
const CHECK = "23514";
const FOREIGN_KEY = "23503";
const DENIED = "42501";

const KINDS = Object.keys(PAYMENT_DIRECTIONS) as PaymentKind[];
const CUSTOMER_KINDS: readonly PaymentKind[] = [
  "sale_receipt",
  "customer_refund",
  "customer_refund_reversal",
];
const isCustomerKind = (kind: PaymentKind): boolean => CUSTOMER_KINDS.includes(kind);

const TARGETS = [
  "sale_id",
  "purchase_id",
  "customer_return_id",
  "supplier_return_id",
  "sale_cancellation_id",
] as const;

/** The documents each kind of payment may be for (document 06 §4.8). */
const ALLOWED_TARGETS: Readonly<Record<PaymentKind, readonly string[]>> = {
  sale_receipt: ["sale_id"],
  customer_refund: ["customer_return_id", "sale_cancellation_id"],
  customer_refund_reversal: ["customer_return_id"],
  purchase_payment: ["purchase_id"],
  purchase_payment_reversal: ["purchase_id"],
  supplier_refund: ["supplier_return_id"],
  supplier_refund_reversal: ["supplier_return_id"],
};

/** One of every document a payment can be for, all of one customer and one supplier. */
type Documents = {
  readonly shop: Shop;
  readonly sale: InsertedSale;
  readonly targets: Readonly<Record<(typeof TARGETS)[number], string>>;
};

const insertDocuments = async (): Promise<Documents> => {
  const shop = await insertShop(3);
  const [sold = "", cancelled = "", sentBack = ""] = shop.devices;
  const seller = { user: shop.user, customer: shop.customer };

  const sale = await insertSale({ ...seller, lines: [{ device: sold, price: 100 }] });
  const [line] = sale.lines;
  if (line === undefined) {
    throw new Error("the sale has no line");
  }
  const customerReturn = await insertReturn({ sale: sale.id, line, value: 90, user: shop.user });

  const second = await insertSale({ ...seller, lines: [{ device: cancelled, price: 100 }] });
  await insertRow("sale_cancellations", {
    sale_id: second.id,
    cancelled_on: "2026-11-25",
    reason: "Entered twice",
    refunded_minor: 100,
    created_by: shop.user,
  });

  const supplierReturn = newId();
  await insertRow("supplier_returns", {
    id: supplierReturn,
    return_no: `SR-${unique()}`,
    device_id: sentBack,
    purchase_id: shop.purchase,
    supplier_id: shop.supplier,
    returned_on: "2026-11-22",
    amount_minor: 80,
    cost_minor: 80,
    settlement: "refund",
    reason: "Dead on arrival",
    from_status: "in_stock",
    created_by: shop.user,
  });

  return {
    shop,
    sale,
    targets: {
      sale_id: sale.id,
      purchase_id: shop.purchase,
      customer_return_id: customerReturn,
      supplier_return_id: supplierReturn,
      sale_cancellation_id: second.id,
    },
  };
};

const partyOf = (kind: PaymentKind, shop: Pick<Shop, "customer" | "supplier">): Row =>
  isCustomerKind(kind) ? { customer_id: shop.customer } : { supplier_id: shop.supplier };

/** A payment row on its own, inside a transaction that is always rolled back. */
const tryPayment = async (row: Row): Promise<void> => {
  const shop = await insertShop(0);
  const tx = await app.connect();
  try {
    await tx.query("begin");
    await insertRow(
      "payments",
      {
        id: newId(),
        payment_no: `PAY-${unique()}`,
        paid_on: "2026-11-25",
        direction: "in",
        kind: "sale_receipt",
        customer_id: shop.customer,
        amount_minor: 100,
        created_by: shop.user,
        ...row,
      },
      tx,
    );
  } finally {
    await tx.query("rollback");
    tx.release();
  }
};

describe("payments (document 06 §4.8)", () => {
  it.each(KINDS)("accepts a %s with its own direction and party", async (kind) => {
    const { shop, targets } = await insertDocuments();
    const [target = ""] = ALLOWED_TARGETS[kind];
    const id = await recordPayment({
      kind,
      amount: 50,
      user: shop.user,
      party: partyOf(kind, shop),
      target: { [target]: targets[target as (typeof TARGETS)[number]] },
    });
    const { rows } = await app.query(
      `select p.direction, p.method, p.notes, a.payment_kind, a.amount_minor
         from payments p join payment_allocations a on a.payment_id = p.id where p.id = $1`,
      [id],
    );
    expect(rows[0]).toEqual({
      direction: PAYMENT_DIRECTIONS[kind],
      method: "cash",
      notes: "",
      payment_kind: kind,
      amount_minor: 50n,
    });
  });

  it("accepts a refund paid for a cancelled sale", async () => {
    const { shop, targets } = await insertDocuments();
    await recordPayment({
      kind: "customer_refund",
      amount: 100,
      user: shop.user,
      party: { customer_id: shop.customer },
      target: { sale_cancellation_id: targets.sale_cancellation_id },
    });
  });

  it.each(KINDS)("refuses a %s in the wrong direction", async (kind) => {
    const shop = await insertShop(0);
    const wrong = PAYMENT_DIRECTIONS[kind] === "in" ? "out" : "in";
    await expectRefused(
      tryPayment({
        kind,
        direction: wrong,
        customer_id: null,
        ...partyOf(kind, shop),
      }),
      { code: CHECK, constraint: "payments_kind_direction_ck" },
    );
  });

  it("refuses a kind or a direction outside the lists", async () => {
    await expectRefused(tryPayment({ kind: "tip" }), {
      code: CHECK,
      constraint: "payments_kind_direction_ck",
    });
    await expectRefused(tryPayment({ direction: "sideways" }), {
      code: CHECK,
      constraint: "payments_kind_direction_ck",
    });
  });

  it.each(KINDS)("refuses a %s that names the other kind of party", async (kind) => {
    const shop = await insertShop(0);
    const other = isCustomerKind(kind)
      ? { customer_id: null, supplier_id: shop.supplier }
      : { customer_id: shop.customer };
    await expectRefused(tryPayment({ kind, direction: PAYMENT_DIRECTIONS[kind], ...other }), {
      code: CHECK,
      constraint: "payments_kind_party_ck",
    });
  });

  it("refuses a payment with both a customer and a supplier", async () => {
    const shop = await insertShop(0);
    await expectRefused(tryPayment({ supplier_id: shop.supplier }), {
      code: CHECK,
      constraint: "payments_party_ck",
    });
  });

  it("refuses a payment with no party", async () => {
    // Refused by two checks; PostgreSQL asks them in name order, so this one answers.
    await expectRefused(tryPayment({ customer_id: null }), {
      code: CHECK,
      constraint: "payments_kind_party_ck",
    });
  });

  it.each([
    ["a method other than cash", { method: "card" }, "payments_method_ck"],
    ["an amount of zero", { amount_minor: 0 }, "payments_amount_ck"],
    ["a negative amount", { amount_minor: -5 }, "payments_amount_ck"],
  ] as const)("refuses %s", async (_name, row, constraint) => {
    await expectRefused(tryPayment(row), { code: CHECK, constraint });
  });

  it("refuses a payment number twice", async () => {
    const { shop, targets } = await insertDocuments();
    const first = await recordPayment({
      kind: "sale_receipt",
      amount: 100,
      user: shop.user,
      party: { customer_id: shop.customer },
      target: { sale_id: targets.sale_id },
    });
    const { rows } = await app.query<{ payment_no: string }>(
      `select payment_no from payments where id = $1`,
      [first],
    );
    await expectRefused(tryPayment({ payment_no: rows[0]?.payment_no }), {
      code: UNIQUE,
      constraint: "payments_payment_no_uq",
    });
  });

  it("is append-only for the application, and so are its allocations", async () => {
    for (const statement of [
      `update payments set amount_minor = 1`,
      `delete from payments`,
      `update payment_allocations set amount_minor = 1`,
      `delete from payment_allocations`,
    ]) {
      await expectRefused(app.query(statement), { code: DENIED });
    }
  });
});

describe("payment_allocations: one payment, one document, the full amount", () => {
  /** A sale receipt of 100 and whatever allocations the test gives it, committed together. */
  const receiptWith = async (
    documents: Documents,
    allocations: readonly Row[],
    payment: Row = {},
  ): Promise<void> => {
    const { shop } = documents;
    await inTransaction(async (tx) => {
      const id = newId();
      await insertRow(
        "payments",
        {
          id,
          payment_no: `PAY-${unique()}`,
          paid_on: "2026-11-25",
          direction: "in",
          kind: "sale_receipt",
          customer_id: shop.customer,
          amount_minor: 100,
          created_by: shop.user,
          ...payment,
        },
        tx,
      );
      for (const allocation of allocations) {
        await insertRow(
          "payment_allocations",
          {
            id: newId(),
            payment_id: id,
            payment_kind: "sale_receipt",
            amount_minor: 100,
            ...allocation,
          },
          tx,
        );
      }
    });
  };

  // Database review DB-03: a payment that belongs to no document would be money from nowhere.
  it("refuses, at commit, a payment that has no allocation", async () => {
    await expectRefused(receiptWith(await insertDocuments(), []), {
      code: CHECK,
      constraint: "payments_allocated_check",
    });
  });

  it("refuses two allocations for one payment", async () => {
    const documents = await insertDocuments();
    const target = { sale_id: documents.targets.sale_id };
    await expectRefused(receiptWith(documents, [target, target]), {
      code: UNIQUE,
      constraint: "payment_allocations_payment_uq",
    });
  });

  it("refuses an allocation for part of the payment", async () => {
    const documents = await insertDocuments();
    await expectRefused(
      receiptWith(documents, [{ sale_id: documents.targets.sale_id, amount_minor: 60 }]),
      { code: FOREIGN_KEY, constraint: "payment_allocations_payment_fk" },
    );
  });

  it("refuses an allocation whose copy of the kind is not the payment's kind", async () => {
    const documents = await insertDocuments();
    await expectRefused(
      receiptWith(documents, [
        {
          payment_kind: "customer_refund",
          customer_return_id: documents.targets.customer_return_id,
        },
      ]),
      { code: FOREIGN_KEY, constraint: "payment_allocations_payment_fk" },
    );
  });

  it("refuses an allocation with no document", async () => {
    await expectRefused(receiptWith(await insertDocuments(), [{}]), {
      code: CHECK,
      constraint: "payment_allocations_one_target_ck",
    });
  });

  it("refuses an allocation with two documents", async () => {
    const documents = await insertDocuments();
    const { targets } = documents;
    const both = { sale_id: targets.sale_id, purchase_id: targets.purchase_id };
    await expectRefused(receiptWith(documents, [both]), {
      code: CHECK,
      constraint: "payment_allocations_one_target_ck",
    });
  });

  it("refuses an allocation of zero", async () => {
    const documents = await insertDocuments();
    await expectRefused(
      receiptWith(documents, [{ sale_id: documents.targets.sale_id, amount_minor: 0 }]),
      { code: CHECK, constraint: "payment_allocations_amount_ck" },
    );
  });

  // Every kind against every document it is not for: 27 pairs. A check answers before any foreign
  // key is looked at, so the rows need not exist.
  const WRONG_PAIRS = KINDS.flatMap((kind) =>
    TARGETS.filter((target) => !ALLOWED_TARGETS[kind].includes(target)).map(
      (target) => [kind, target] as const,
    ),
  );

  it("knows 27 wrong pairs of kind and document", () => {
    expect(WRONG_PAIRS).toHaveLength(27);
  });

  it.each(WRONG_PAIRS)("refuses a %s allocated to a %s", async (kind, target) => {
    await expectRefused(
      insertRow("payment_allocations", {
        id: newId(),
        payment_id: newId(),
        payment_kind: kind,
        amount_minor: 100,
        [target]: newId(),
      }),
      { code: CHECK, constraint: "payment_allocations_target_kind_ck" },
    );
  });

  it("refuses an allocation of a kind outside the list", async () => {
    await expectRefused(
      insertRow("payment_allocations", {
        id: newId(),
        payment_id: newId(),
        payment_kind: "tip",
        amount_minor: 100,
        sale_id: newId(),
      }),
      { code: CHECK, constraint: "payment_allocations_target_kind_ck" },
    );
  });

  it("refuses an allocation to a document that does not exist", async () => {
    await expectRefused(receiptWith(await insertDocuments(), [{ sale_id: newId() }]), {
      code: FOREIGN_KEY,
      constraint: "payment_allocations_sale_id_fk",
    });
  });
});

// Database review DB-04: money from one customer cannot settle another customer's sale.
describe("payment_allocations: the payment's party is the document's party, checked at commit", () => {
  const PARTY = { code: CHECK, constraint: "payment_allocations_party_check" };

  const pay = (
    documents: Documents,
    kind: PaymentKind,
    party: Row,
    target: (typeof TARGETS)[number],
  ): Promise<string> =>
    recordPayment({
      kind,
      amount: 50,
      user: documents.shop.user,
      party,
      target: { [target]: documents.targets[target] },
    });

  it.each([
    ["sale_receipt", "sale_id"],
    ["customer_refund", "customer_return_id"],
    ["customer_refund", "sale_cancellation_id"],
    ["customer_refund_reversal", "customer_return_id"],
  ] as const)("refuses a %s from another customer against a %s", async (kind, target) => {
    const documents = await insertDocuments();
    const stranger = await insertCustomer(documents.shop.user);
    await expectRefused(pay(documents, kind, { customer_id: stranger }, target), PARTY);
  });

  it.each([
    ["purchase_payment", "purchase_id"],
    ["purchase_payment_reversal", "purchase_id"],
    ["supplier_refund", "supplier_return_id"],
    ["supplier_refund_reversal", "supplier_return_id"],
  ] as const)("refuses a %s of another supplier against a %s", async (kind, target) => {
    const documents = await insertDocuments();
    const stranger = await insertSupplier(documents.shop.user);
    await expectRefused(pay(documents, kind, { supplier_id: stranger }, target), PARTY);
  });

  it("leaves nothing behind when a payment is refused at commit", async () => {
    const documents = await insertDocuments();
    const stranger = await insertCustomer(documents.shop.user);
    await expectRefused(
      pay(documents, "sale_receipt", { customer_id: stranger }, "sale_id"),
      PARTY,
    );
    const { rows } = await app.query(
      `select count(*) as payments from payments where customer_id = $1`,
      [stranger],
    );
    expect(rows[0]).toEqual({ payments: 0n });
  });
});
