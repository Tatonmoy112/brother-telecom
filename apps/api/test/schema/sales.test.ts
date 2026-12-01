import { describe, expect, it } from "vitest";

import {
  app,
  expectRefused,
  insertReturn,
  insertRow,
  insertSale,
  insertSaleLine,
  insertShop,
  insertUser,
  newId,
  unique,
} from "../support/database.js";
import type { InsertedSale, Row, Shop } from "../support/database.js";

const UNIQUE = "23505";
const CHECK = "23514";
const FOREIGN_KEY = "23503";
const DENIED = "42501";
const GENERATED = "428C9";

const VOID = `voided_at = now(), voided_by = created_by, void_reason = 'Entered by mistake'`;
const CLOSE = `closed_at = now(), closed_reason = 'returned'`;

/** A shop and one sale of its first phone for 100. `header` replaces columns of the sale. */
const sellOne = async (header?: Row): Promise<{ shop: Shop; sale: InsertedSale }> => {
  const shop = await insertShop(2);
  const [device = ""] = shop.devices;
  const sale = await insertSale({
    user: shop.user,
    customer: shop.customer,
    lines: [{ device, price: 100 }],
    ...(header ? { header } : {}),
  });
  return { shop, sale };
};

/** A sold phone that came back, with its line closed as the return command closes it. */
const sellAndReturn = async (
  row?: Row,
): Promise<{ shop: Shop; sale: InsertedSale; returned: string }> => {
  const { shop, sale } = await sellOne();
  const [line] = sale.lines;
  if (line === undefined) {
    throw new Error("the sale has no line");
  }
  const returned = await insertReturn({
    sale: sale.id,
    line,
    value: 90,
    user: shop.user,
    ...(row ? { row } : {}),
  });
  await app.query(`update sale_lines set ${CLOSE} where id = $1`, [line.id]);
  return { shop, sale, returned };
};

const insertApproval = async (approvedBy: string, requestedBy: string): Promise<string> => {
  const id = newId();
  await insertRow("sale_approvals", {
    id,
    approved_by: approvedBy,
    requested_by: requestedBy,
    request_hash: Buffer.alloc(32, 1),
    expires_at: "2026-11-25T10:05:00Z",
  });
  return id;
};

describe("sales (document 06 §4.7)", () => {
  it("accepts a two-line sale with a discount and computes each line's amount", async () => {
    const shop = await insertShop(2);
    const [first = "", second = ""] = shop.devices;
    const sale = await insertSale({
      user: shop.user,
      customer: shop.customer,
      lines: [
        { device: first, price: 100, discount: 10 },
        { device: second, price: 200 },
      ],
    });
    const { rows } = await app.query(
      `select subtotal_minor, discount_minor, total_minor, status, version from sales where id = $1`,
      [sale.id],
    );
    const lines = await app.query(
      `select amount_minor from sale_lines where sale_id = $1 order by line_no`,
      [sale.id],
    );
    expect(rows[0]).toEqual({
      subtotal_minor: 300n,
      discount_minor: 10n,
      total_minor: 290n,
      status: "completed",
      version: 1,
    });
    expect(lines.rows).toEqual([{ amount_minor: 90n }, { amount_minor: 200n }]);
  });

  it("accepts an outage sale with its paper number, paper date and reason", async () => {
    await sellOne({
      paper_invoice_no: `P-${unique()}`,
      paper_date: "2026-11-24",
      outage_reason: "Power cut all afternoon",
    });
  });

  it("accepts a replacement sale that carries exchange credit from a return", async () => {
    const { shop, returned } = await sellAndReturn({ settlement: "exchange" });
    const [, replacement = ""] = shop.devices;
    await insertSale({
      user: shop.user,
      customer: shop.customer,
      lines: [{ device: replacement, price: 120 }],
      header: { exchange_of_return_id: returned, exchange_credit_minor: 90 },
    });
  });

  it.each([
    ["a total that is not the subtotal less the discount", { total_minor: 99 }, "sales_total_ck"],
    [
      "a discount equal to the subtotal",
      { discount_minor: 100, total_minor: 0 },
      "sales_discount_ck",
    ],
    ["a negative discount", { discount_minor: -1, total_minor: 101 }, "sales_discount_ck"],
    [
      "an invoice number that is not its prefix and sequence",
      { invoice_no: "BT-00001" },
      "sales_invoice_no_ck",
    ],
    [
      "a paper number without a reason",
      { paper_invoice_no: "P-1", paper_date: "2026-11-25" },
      "sales_outage_ck",
    ],
    [
      "a paper number without a paper date",
      { paper_invoice_no: "P-1", outage_reason: "Power cut" },
      "sales_outage_ck",
    ],
    ["an outage reason without a paper number", { outage_reason: "Power cut" }, "sales_outage_ck"],
    ["a paper date without a paper number", { paper_date: "2026-11-25" }, "sales_outage_ck"],
    [
      "a paper date after the sale date",
      { paper_invoice_no: "P-1", paper_date: "2026-11-26", outage_reason: "Power cut" },
      "sales_paper_date_ck",
    ],
    ["exchange credit without a return", { exchange_credit_minor: 10 }, "sales_exchange_return_ck"],
    ["exchange credit above the total", { exchange_credit_minor: 101 }, "sales_exchange_credit_ck"],
    ["negative exchange credit", { exchange_credit_minor: -1 }, "sales_exchange_credit_ck"],
    ["tax, which version 1 does not have", { tax_minor: 1 }, "sales_tax_ck"],
    ["a due date, which version 1 does not have", { due_date: "2026-12-25" }, "sales_due_date_ck"],
    ["a staff price limit of 101 percent", { staff_limit_percent: 101 }, "sales_staff_limit_ck"],
    ["a negative staff price limit", { staff_limit_percent: -1 }, "sales_staff_limit_ck"],
    ["a status outside the list", { status: "open" }, "sales_status_ck"],
  ] as const)("refuses %s", async (_name, header, constraint) => {
    await expectRefused(sellOne(header), { code: CHECK, constraint });
  });

  it("refuses a subtotal of zero", async () => {
    // Two checks refuse this row (the discount must be below the subtotal); either may answer first.
    await expectRefused(sellOne({ subtotal_minor: 0, total_minor: 0 }), { code: CHECK });
  });

  it("accepts a staff price limit of 0 and of 100, and none for an Owner's sale", async () => {
    await sellOne({ staff_limit_percent: 0 });
    await sellOne({ staff_limit_percent: 100 });
    await sellOne({ staff_limit_percent: null });
  });

  // Edge-case review E1-02: five digits is the least width of the number, not the most.
  it.each([
    [99_999, "99999"],
    [100_000, "100000"],
    [7, "00007"],
  ])("accepts sequence %i printed as %s", async (sequence, printed) => {
    const prefix = `W${unique().toUpperCase()}`;
    await sellOne({
      invoice_prefix: prefix,
      invoice_seq: sequence,
      invoice_no: `${prefix}-${printed}`,
    });
  });

  it("refuses sequence 100000 cut to five digits", async () => {
    const prefix = `W${unique().toUpperCase()}`;
    await expectRefused(
      sellOne({ invoice_prefix: prefix, invoice_seq: 100_000, invoice_no: `${prefix}-10000` }),
      { code: CHECK, constraint: "sales_invoice_no_ck" },
    );
  });

  it("refuses the same prefix and sequence twice", async () => {
    const prefix = `W${unique().toUpperCase()}`;
    const header = { invoice_prefix: prefix, invoice_seq: 12, invoice_no: `${prefix}-00012` };
    await sellOne(header);
    // The number and the pair are each unique and both are broken here; either may answer first.
    await expectRefused(sellOne(header), { code: UNIQUE });
  });

  it("refuses the same paper invoice number twice, ignoring case and spaces", async () => {
    const paper = `Book-${unique()}`;
    const outage = { paper_date: "2026-11-25", outage_reason: "Power cut" };
    await sellOne({ ...outage, paper_invoice_no: paper });
    await expectRefused(sellOne({ ...outage, paper_invoice_no: ` ${paper.toUpperCase()} ` }), {
      code: UNIQUE,
      constraint: "sales_paper_invoice_uq",
    });
  });

  it("refuses one approval on two sales", async () => {
    const owner = await insertUser({ role: "owner" });
    const approval = await insertApproval(owner, await insertUser());
    await sellOne({ approval_id: approval, staff_limit_percent: 5 });
    await expectRefused(sellOne({ approval_id: approval, staff_limit_percent: 5 }), {
      code: UNIQUE,
      constraint: "sales_approval_uq",
    });
  });

  it("refuses an approval that does not exist", async () => {
    await expectRefused(sellOne({ approval_id: newId() }), {
      code: FOREIGN_KEY,
      constraint: "sales_approval_id_fk",
    });
  });

  it("refuses a second replacement sale for one return", async () => {
    const { shop, returned } = await sellAndReturn({ settlement: "exchange" });
    const [first = "", second = ""] = [shop.devices[1], (await insertShop(1)).devices[0]];
    const replace = (device: string): Promise<InsertedSale> =>
      insertSale({
        user: shop.user,
        customer: shop.customer,
        lines: [{ device, price: 120 }],
        header: { exchange_of_return_id: returned, exchange_credit_minor: 90 },
      });
    await replace(first);
    await expectRefused(replace(second), {
      code: UNIQUE,
      constraint: "sales_exchange_of_return_uq",
    });
  });

  it("refuses a sale for a customer or a seller that does not exist", async () => {
    const { shop } = await sellOne();
    const [, device = ""] = shop.devices;
    const lines = [{ device, price: 100 }];
    await expectRefused(insertSale({ user: shop.user, customer: newId(), lines }), {
      code: FOREIGN_KEY,
      constraint: "sales_customer_id_fk",
    });
    await expectRefused(
      insertSale({
        user: shop.user,
        customer: shop.customer,
        lines,
        header: { sold_by: newId() },
      }),
      { code: FOREIGN_KEY, constraint: "sales_sold_by_fk" },
    );
  });

  it("lets the application change only the status and the version of a sale", async () => {
    const { sale } = await sellOne();
    const changed = await app.query(
      `update sales set status = 'cancelled', version = version + 1 where id = $1 and version = 1`,
      [sale.id],
    );
    expect(changed.rowCount).toBe(1);

    for (const change of [
      "total_minor = 1",
      "customer_name = 'Someone Else'",
      "sold_on = '2026-01-01'",
      "invoice_no = 'BT-99999'",
      "exchange_credit_minor = 0",
    ]) {
      await expectRefused(app.query(`update sales set ${change} where id = $1`, [sale.id]), {
        code: DENIED,
      });
    }
    await expectRefused(app.query(`delete from sales where id = $1`, [sale.id]), { code: DENIED });
  });
});

describe("sale_lines", () => {
  // The last line of defence against selling one phone twice (document 08 §3.3).
  it("refuses one phone on two open lines, and allows it again once the first line is closed", async () => {
    const { shop, sale } = await sellOne();
    const [device = ""] = shop.devices;
    const sellAgain = (): Promise<InsertedSale> =>
      insertSale({ user: shop.user, customer: shop.customer, lines: [{ device, price: 100 }] });

    await expectRefused(sellAgain(), { code: UNIQUE, constraint: "sale_lines_open_device_uq" });

    await app.query(`update sale_lines set ${CLOSE} where sale_id = $1`, [sale.id]);
    await sellAgain();
  });

  it("refuses a phone twice on one sale, even when the first line is closed", async () => {
    const { shop, sale } = await sellOne();
    const [device = ""] = shop.devices;
    await app.query(`update sale_lines set ${CLOSE} where sale_id = $1`, [sale.id]);
    await expectRefused(insertSaleLine({ sale: sale.id, lineNo: 2, device, price: 100 }), {
      code: UNIQUE,
      constraint: "sale_lines_sale_device_uq",
    });
  });

  it("refuses a line number twice on one sale", async () => {
    const { shop, sale } = await sellOne();
    const [, device = ""] = shop.devices;
    await expectRefused(insertSaleLine({ sale: sale.id, lineNo: 1, device, price: 100 }), {
      code: UNIQUE,
      constraint: "sale_lines_sale_line_uq",
    });
  });

  it.each([
    ["a discount above the price", { discount_minor: 101 }, "sale_lines_discount_ck"],
    ["a negative discount", { discount_minor: -1 }, "sale_lines_discount_ck"],
    ["a price of zero", { price_minor: 0, discount_minor: 0 }, "sale_lines_price_ck"],
    ["a price above the ceiling", { price_minor: 1_000_000_001 }, "sale_lines_price_ck"],
    ["a cost of zero", { cost_minor: 0 }, "sale_lines_cost_ck"],
    ["a target price of zero", { target_price_minor: 0 }, "sale_lines_target_price_ck"],
    ["an IMEI of 14 digits", { imei1: "35123456789012" }, "sale_lines_imei1_ck"],
    [
      "a closing time without a reason",
      { closed_at: "2026-11-26T05:00:00Z" },
      "sale_lines_closed_ck",
    ],
    ["a closing reason without a time", { closed_reason: "returned" }, "sale_lines_closed_ck"],
    [
      "a closing reason outside the list",
      { closed_at: "2026-11-26T05:00:00Z", closed_reason: "lost" },
      "sale_lines_closed_ck",
    ],
  ] as const)("refuses %s", async (_name, row, constraint) => {
    const { shop, sale } = await sellOne();
    const [, device = ""] = shop.devices;
    await expectRefused(insertSaleLine({ sale: sale.id, lineNo: 2, device, price: 100, row }), {
      code: CHECK,
      constraint,
    });
  });

  it("accepts a line given away: a discount equal to its price", async () => {
    const { shop, sale } = await sellOne();
    const [, device = ""] = shop.devices;
    await insertSaleLine({ sale: sale.id, lineNo: 2, device, price: 100, discount: 100 });
  });

  it("does not let anyone write the computed amount", async () => {
    const { shop, sale } = await sellOne();
    const [, device = ""] = shop.devices;
    await expectRefused(
      insertSaleLine({
        sale: sale.id,
        lineNo: 2,
        device,
        price: 100,
        row: { amount_minor: 1 },
      }),
      { code: GENERATED },
    );
  });

  it("refuses a line for a phone that does not exist", async () => {
    const { sale } = await sellOne();
    await expectRefused(insertSaleLine({ sale: sale.id, lineNo: 2, device: newId(), price: 100 }), {
      code: FOREIGN_KEY,
      constraint: "sale_lines_device_id_fk",
    });
  });

  it("lets the application close and reopen a line, and change nothing else", async () => {
    const { sale } = await sellOne();
    await app.query(`update sale_lines set ${CLOSE} where sale_id = $1`, [sale.id]);
    // A voided return opens its line again (document 08 §3.7).
    await app.query(
      `update sale_lines set closed_at = null, closed_reason = null where sale_id = $1`,
      [sale.id],
    );

    for (const change of [
      "price_minor = 1",
      "cost_minor = 1",
      "device_id = sale_id",
      "imei1 = '1'",
    ]) {
      await expectRefused(
        app.query(`update sale_lines set ${change} where sale_id = $1`, [sale.id]),
        {
          code: DENIED,
        },
      );
    }
    await expectRefused(app.query(`delete from sale_lines where sale_id = $1`, [sale.id]), {
      code: DENIED,
    });
  });
});

describe("sale_approvals", () => {
  const CLAIM = `update sale_approvals set used_at = now() where id = $1 and used_at is null`;

  it("is claimed once: the second claim changes no row", async () => {
    const approval = await insertApproval(await insertUser({ role: "owner" }), await insertUser());
    expect((await app.query(CLAIM, [approval])).rowCount).toBe(1);
    expect((await app.query(CLAIM, [approval])).rowCount).toBe(0);
  });

  it("refuses an approver or a seller that does not exist", async () => {
    const user = await insertUser();
    await expectRefused(insertApproval(newId(), user), {
      code: FOREIGN_KEY,
      constraint: "sale_approvals_approved_by_fk",
    });
    await expectRefused(insertApproval(user, newId()), {
      code: FOREIGN_KEY,
      constraint: "sale_approvals_requested_by_fk",
    });
  });

  it("lets the application claim and purge an approval, never extend or rewrite one", async () => {
    const approval = await insertApproval(await insertUser({ role: "owner" }), await insertUser());
    for (const change of [
      "expires_at = now() + interval '1 day'",
      "request_hash = '\\x00'",
      "approved_by = requested_by",
    ]) {
      await expectRefused(
        app.query(`update sale_approvals set ${change} where id = $1`, [approval]),
        { code: DENIED },
      );
    }
    const purged = await app.query(
      `delete from sale_approvals where id = $1 and used_at is null and expires_at < now()`,
      [approval],
    );
    expect(purged.rowCount).toBe(1);
  });
});

describe("customer_returns", () => {
  it("computes the fee kept on a refund below the line amount", async () => {
    const { returned } = await sellAndReturn();
    const { rows } = await app.query(
      `select value_minor, line_amount_minor, fee_retained_minor, settlement from customer_returns where id = $1`,
      [returned],
    );
    expect(rows[0]).toEqual({
      value_minor: 90n,
      line_amount_minor: 100n,
      fee_retained_minor: 10n,
      settlement: "refund",
    });
  });

  it("accepts a return at full value, and one at no value", async () => {
    await sellAndReturn({ value_minor: 100 });
    await sellAndReturn({ value_minor: 0 });
  });

  it("accepts a good phone put straight back in stock", async () => {
    await sellAndReturn({ restocked: true, condition: "good" });
  });

  it("does not let anyone write the computed fee", async () => {
    await expectRefused(sellAndReturn({ fee_retained_minor: 1 }), { code: GENERATED });
  });

  // Database review DB-05: what a return copies from its sale line cannot differ from the line.
  it("refuses a return whose sale is not its line's sale", async () => {
    const other = await sellOne();
    await expectRefused(sellAndReturn({ sale_id: other.sale.id }), {
      code: FOREIGN_KEY,
      constraint: "customer_returns_line_fk",
    });
  });

  it("refuses a return whose phone is not its line's phone", async () => {
    const other = await insertShop(1);
    await expectRefused(sellAndReturn({ device_id: other.devices[0] }), {
      code: FOREIGN_KEY,
      constraint: "customer_returns_line_fk",
    });
  });

  it("refuses a return whose copied line amount is not the line's amount", async () => {
    await expectRefused(sellAndReturn({ line_amount_minor: 500, value_minor: 500 }), {
      code: FOREIGN_KEY,
      constraint: "customer_returns_line_fk",
    });
  });

  it.each([
    ["a value above the line amount", { value_minor: 101 }, "customer_returns_value_ck"],
    ["a negative value", { value_minor: -1 }, "customer_returns_value_ck"],
    [
      "a faulty phone put straight back in stock",
      { restocked: true, condition: "faulty" },
      "customer_returns_restocked_ck",
    ],
    ["a settlement outside the list", { settlement: "credit" }, "customer_returns_settlement_ck"],
    ["a condition outside the list", { condition: "new" }, "customer_returns_condition_ck"],
    ["an IMEI slot of 3", { verified_imei_slot: 3 }, "customer_returns_verified_imei_slot_ck"],
    ["a blank reason", { reason: "  " }, "customer_returns_reason_ck"],
  ] as const)("refuses %s", async (_name, row, constraint) => {
    await expectRefused(sellAndReturn(row), { code: CHECK, constraint });
  });

  // Edge-case review E1-01: a voided return leaves its line free to be returned again.
  it("allows one return in force per line, and another after the first is voided", async () => {
    const { shop, sale, returned } = await sellAndReturn();
    const [line] = sale.lines;
    if (line === undefined) {
      throw new Error("the sale has no line");
    }
    const again = (): Promise<string> =>
      insertReturn({ sale: sale.id, line, value: 80, user: shop.user });

    await expectRefused(again(), { code: UNIQUE, constraint: "customer_returns_sale_line_uq" });

    const voided = await app.query(
      `update customer_returns set ${VOID} where id = $1 and voided_at is null`,
      [returned],
    );
    expect(voided.rowCount).toBe(1);
    await again();
  });

  it.each([
    ["a void without a reason", "voided_at = now(), voided_by = created_by"],
    ["a void without a user", "voided_at = now(), void_reason = 'x'"],
    ["a void with a blank reason", "voided_at = now(), voided_by = created_by, void_reason = '  '"],
    ["a reason without a void", "void_reason = 'x'"],
  ])("refuses %s", async (_name, change) => {
    const { returned } = await sellAndReturn();
    await expectRefused(
      app.query(`update customer_returns set ${change} where id = $1`, [returned]),
      { code: CHECK, constraint: "customer_returns_void_ck" },
    );
  });

  it("lets the application void a return but never edit or delete one", async () => {
    const { returned } = await sellAndReturn();
    for (const change of [
      "value_minor = 1",
      "condition = 'faulty'",
      "returned_on = '2026-01-01'",
    ]) {
      await expectRefused(
        app.query(`update customer_returns set ${change} where id = $1`, [returned]),
        { code: DENIED },
      );
    }
    await expectRefused(app.query(`delete from customer_returns where id = $1`, [returned]), {
      code: DENIED,
    });
  });
});

describe("sale_cancellations", () => {
  const cancel = (sale: string, user: string, row: Row = {}): Promise<void> =>
    insertRow("sale_cancellations", {
      sale_id: sale,
      cancelled_on: "2026-11-25",
      reason: "Customer changed mind at the counter",
      refunded_minor: 100,
      created_by: user,
      ...row,
    });

  it("cancels a sale once", async () => {
    const { shop, sale } = await sellOne();
    await cancel(sale.id, shop.user);
    await expectRefused(cancel(sale.id, shop.user), {
      code: UNIQUE,
      constraint: "sale_cancellations_pkey",
    });
  });

  it("accepts a cancellation with nothing to refund", async () => {
    const { shop, sale } = await sellOne();
    await cancel(sale.id, shop.user, { refunded_minor: 0 });
  });

  it.each([
    ["a negative refund", { refunded_minor: -1 }, "sale_cancellations_refunded_ck"],
    ["a blank reason", { reason: " " }, "sale_cancellations_reason_ck"],
  ] as const)("refuses %s", async (_name, row, constraint) => {
    const { shop, sale } = await sellOne();
    await expectRefused(cancel(sale.id, shop.user, row), { code: CHECK, constraint });
  });

  it("refuses the cancellation of a sale that does not exist", async () => {
    await expectRefused(cancel(newId(), await insertUser({ role: "owner" })), {
      code: FOREIGN_KEY,
      constraint: "sale_cancellations_sale_id_fk",
    });
  });

  it("is append-only for the application", async () => {
    const { shop, sale } = await sellOne();
    await cancel(sale.id, shop.user);
    await expectRefused(
      app.query(`update sale_cancellations set refunded_minor = 0 where sale_id = $1`, [sale.id]),
      { code: DENIED },
    );
    await expectRefused(app.query(`delete from sale_cancellations where sale_id = $1`, [sale.id]), {
      code: DENIED,
    });
  });
});
