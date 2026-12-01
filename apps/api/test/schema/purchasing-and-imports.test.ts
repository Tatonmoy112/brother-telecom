import { describe, expect, it } from "vitest";

import {
  app,
  expectRefused,
  insertPurchase,
  insertPurchasedDevice,
  insertSupplier,
  insertUser,
  newId,
  unique,
} from "../support/database.js";

const UNIQUE = "23505";
const CHECK = "23514";
const FOREIGN_KEY = "23503";
const DENIED = "42501";
const GENERATED = "428C9";

const VOID = `voided_at = now(), voided_by = created_by, void_reason = 'Entered by mistake'`;

describe("purchases (document 06 §4.6)", () => {
  const insertPurchaseWith = async (
    overrides: Partial<{
      supplier: string;
      bill: string;
      subtotal: number;
      total: number;
      extra: string;
    }>,
  ): Promise<string> => {
    const user = await insertUser({ role: "owner" });
    const id = newId();
    const [extraColumns, extraValues] = overrides.extra?.split("=") ?? ["", ""];
    await app.query(
      `insert into purchases (id, purchase_no, supplier_id, purchased_on, bill_no, subtotal_minor, total_minor,
                              created_by${extraColumns ? `, ${extraColumns}` : ""})
       values ($1, $2, $3, '2026-11-20', $4, $5, $6, $7${extraValues ? `, ${extraValues}` : ""})`,
      [
        id,
        `PUR-${unique()}`,
        overrides.supplier ?? (await insertSupplier(user)),
        overrides.bill ?? `BILL-${unique()}`,
        overrides.subtotal ?? 9_500_000,
        overrides.total ?? overrides.subtotal ?? 9_500_000,
        user,
      ],
    );
    return id;
  };

  it("refuses the same bill number twice for one supplier, ignoring case and spaces", async () => {
    const user = await insertUser({ role: "owner" });
    const supplier = await insertSupplier(user);
    const bill = `Bill-${unique()}`;
    await insertPurchaseWith({ supplier, bill });
    await expectRefused(insertPurchaseWith({ supplier, bill: ` ${bill.toUpperCase()} ` }), {
      code: UNIQUE,
      constraint: "purchases_supplier_bill_uq",
    });
  });

  it("allows the same bill number for another supplier", async () => {
    const bill = `Bill-${unique()}`;
    await insertPurchaseWith({ bill });
    await insertPurchaseWith({ bill });
  });

  // Edge-case review E2-01: a voided purchase can be entered again with its bill number.
  it("allows the bill number again once the first purchase is voided", async () => {
    const user = await insertUser({ role: "owner" });
    const supplier = await insertSupplier(user);
    const bill = `Bill-${unique()}`;
    const first = await insertPurchaseWith({ supplier, bill });
    await app.query(`update purchases set ${VOID} where id = $1 and voided_at is null`, [first]);
    await insertPurchaseWith({ supplier, bill });
  });

  it.each([
    [
      "a total that is not the subtotal",
      { subtotal: 9_500_000, total: 9_000_000 },
      "purchases_total_ck",
    ],
    ["a subtotal of zero", { subtotal: 0, total: 0 }, "purchases_subtotal_ck"],
    [
      "a discount, which version 1 does not have",
      { extra: "discount_minor=100", total: 9_499_900 },
      "purchases_discount_ck",
    ],
    [
      "an extra cost, which version 1 does not have",
      { extra: "incidental_minor=100", total: 9_500_100 },
      "purchases_incidental_ck",
    ],
  ] as const)("refuses %s", async (_name, overrides, constraint) => {
    await expectRefused(insertPurchaseWith(overrides), { code: CHECK, constraint });
  });

  it.each([
    ["a void without a reason", "voided_at = now(), voided_by = created_by"],
    ["a void without a user", "voided_at = now(), void_reason = 'x'"],
    ["a void with a blank reason", "voided_at = now(), voided_by = created_by, void_reason = '  '"],
    ["a reason without a void", "void_reason = 'x'"],
  ])("refuses %s", async (_name, change) => {
    const id = await insertPurchaseWith({});
    await expectRefused(app.query(`update purchases set ${change} where id = $1`, [id]), {
      code: CHECK,
      constraint: "purchases_void_ck",
    });
  });

  it("lets the application void a purchase but never edit or delete one", async () => {
    const id = await insertPurchaseWith({});
    await expectRefused(
      app.query(`update purchases set total_minor = 1, subtotal_minor = 1 where id = $1`, [id]),
      {
        code: DENIED,
      },
    );
    await expectRefused(app.query(`update purchases set bill_no = 'x' where id = $1`, [id]), {
      code: DENIED,
    });
    await expectRefused(app.query(`delete from purchases where id = $1`, [id]), { code: DENIED });
  });
});

describe("purchase_lines", () => {
  const addLine = (purchase: string, device: string, lineNo = 1): Promise<unknown> =>
    app.query(
      `insert into purchase_lines (id, purchase_id, line_no, device_id, rate_minor, target_price_minor)
       values ($1, $2, $3, $4, 9500000, 11000000)`,
      [newId(), purchase, lineNo, device],
    );

  it("is written after its device: purchase, device, then line", async () => {
    const { purchase, device } = await insertPurchasedDevice();
    await addLine(purchase, device);
  });

  // Database review DB-02: the original design inserted lines first, which this refuses.
  it("cannot be written before its device exists", async () => {
    const user = await insertUser({ role: "owner" });
    const purchase = await insertPurchase(await insertSupplier(user), user);
    await expectRefused(addLine(purchase, newId()), {
      code: FOREIGN_KEY,
      constraint: "purchase_lines_device_purchase_fk",
    });
  });

  it("cannot point at a device of another purchase", async () => {
    const [first, second] = [await insertPurchasedDevice(), await insertPurchasedDevice()];
    await expectRefused(addLine(first.purchase, second.device), {
      code: FOREIGN_KEY,
      constraint: "purchase_lines_device_purchase_fk",
    });
  });

  it("holds a device on one line only, and a line number once per purchase", async () => {
    const { purchase, device } = await insertPurchasedDevice();
    await addLine(purchase, device, 1);
    await expectRefused(addLine(purchase, device, 2), {
      code: UNIQUE,
      constraint: "purchase_lines_device_uq",
    });
  });

  it("is append-only for the application", async () => {
    await expectRefused(app.query(`update purchase_lines set rate_minor = 1`), { code: DENIED });
    await expectRefused(app.query(`delete from purchase_lines`), { code: DENIED });
  });
});

describe("supplier_returns", () => {
  type Overrides = Partial<{
    amount: number;
    cost: number;
    supplier: string;
    from: string;
    reason: string;
  }>;
  const returnDevice = async (
    base: Awaited<ReturnType<typeof insertPurchasedDevice>>,
    overrides: Overrides = {},
  ): Promise<string> => {
    const id = newId();
    await app.query(
      `insert into supplier_returns (id, return_no, device_id, purchase_id, supplier_id, returned_on, amount_minor,
                                     cost_minor, settlement, reason, from_status, created_by)
       values ($1, $2, $3, $4, $5, '2026-11-22', $6, $7, 'refund', $8, $9, $10)`,
      [
        id,
        `SR-${unique()}`,
        base.device,
        base.purchase,
        overrides.supplier ?? base.supplier,
        overrides.amount ?? 9_500_000,
        overrides.cost ?? 9_500_000,
        overrides.reason ?? "Dead on arrival",
        overrides.from ?? "in_stock",
        base.user,
      ],
    );
    return id;
  };

  it("computes the stock loss of a refund below cost", async () => {
    const id = await returnDevice(await insertPurchasedDevice(), { amount: 8_000_000 });
    const { rows } = await app.query(`select loss_minor from supplier_returns where id = $1`, [id]);
    expect(rows[0]).toEqual({ loss_minor: 1_500_000n });
  });

  it("has no loss for a refund at cost", async () => {
    const id = await returnDevice(await insertPurchasedDevice());
    const { rows } = await app.query(`select loss_minor from supplier_returns where id = $1`, [id]);
    expect(rows[0]).toEqual({ loss_minor: 0n });
  });

  it("does not let anyone write the computed loss", async () => {
    const base = await insertPurchasedDevice();
    await expectRefused(
      app.query(
        `insert into supplier_returns (id, return_no, device_id, supplier_id, returned_on, amount_minor, cost_minor,
                                       loss_minor, settlement, reason, from_status, created_by)
         values ($1, 'SR-X', $2, $3, '2026-11-22', 1, 2, 999, 'refund', 'x', 'in_stock', $4)`,
        [newId(), base.device, base.supplier, base.user],
      ),
      { code: GENERATED },
    );
  });

  it.each([
    ["a refund above cost", { amount: 9_500_001 }, "supplier_returns_amount_ck"],
    ["a refund of zero", { amount: 0 }, "supplier_returns_amount_ck"],
    ["a blank reason", { reason: " " }, "supplier_returns_reason_ck"],
    [
      "a status before the return that the phone cannot have had",
      { from: "sold" },
      "supplier_returns_from_status_ck",
    ],
  ] as const)("refuses %s", async (_name, overrides, constraint) => {
    await expectRefused(returnDevice(await insertPurchasedDevice(), overrides), {
      code: CHECK,
      constraint,
    });
  });

  it("refuses a return to a supplier other than the purchase's", async () => {
    const base = await insertPurchasedDevice();
    await expectRefused(returnDevice(base, { supplier: await insertSupplier(base.user) }), {
      code: FOREIGN_KEY,
      constraint: "supplier_returns_purchase_supplier_fk",
    });
  });

  it("allows one return in force per phone, and another after the first is voided", async () => {
    const base = await insertPurchasedDevice();
    const first = await returnDevice(base);
    await expectRefused(returnDevice(base), {
      code: UNIQUE,
      constraint: "supplier_returns_device_uq",
    });

    await app.query(`update supplier_returns set ${VOID} where id = $1 and voided_at is null`, [
      first,
    ]);
    await returnDevice(base);
  });

  it("lets the application void a return but never edit or delete one", async () => {
    const id = await returnDevice(await insertPurchasedDevice());
    await expectRefused(
      app.query(`update supplier_returns set amount_minor = 1 where id = $1`, [id]),
      {
        code: DENIED,
      },
    );
    await expectRefused(app.query(`delete from supplier_returns where id = $1`, [id]), {
      code: DENIED,
    });
  });
});

describe("import_batches (document 06 §4.9)", () => {
  const insertBatch = async (
    overrides: Partial<{ kind: string; status: string; sha: Buffer; user: string }> = {},
  ): Promise<string> => {
    const id = newId();
    await app.query(
      `insert into import_batches (id, batch_no, kind, file_name, file_sha256, status, started_at, row_count, created_by)
       values ($1, $2, $3, 'stock.xlsx', $4, $5, now(), 3, $6)`,
      [
        id,
        `IMP-${unique()}`,
        overrides.kind ?? "opening_stock",
        overrides.sha ?? Buffer.from(id),
        overrides.status ?? "validated",
        overrides.user ?? (await insertUser({ role: "owner" })),
      ],
    );
    return id;
  };
  const markImported = (id: string): Promise<unknown> =>
    app.query(
      `update import_batches set status = 'imported', opening_no = $2, completed_at = now(), success_count = 3,
              total_cost_minor = 28500000 where id = $1`,
      [id, `OPN-${unique()}`],
    );
  const VOID_BATCH = `status = 'voided', voided_at = now(), voided_by = created_by, void_reason = 'Wrong file'`;

  it("keeps every attempt: a dry run, a failure and an import", async () => {
    await insertBatch({ status: "validated" });
    await insertBatch({ status: "failed" });
    await markImported(await insertBatch());
  });

  it("refuses the same file imported twice, and names the constraint when the status changes", async () => {
    const sha = Buffer.from(newId());
    await markImported(await insertBatch({ sha }));
    const second = await insertBatch({ sha });
    await expectRefused(markImported(second), {
      code: UNIQUE,
      constraint: "import_batches_imported_file_uq",
    });
  });

  it("lets a dry run of the same file be repeated any number of times", async () => {
    const sha = Buffer.from(newId());
    await insertBatch({ sha });
    await insertBatch({ sha });
    await insertBatch({ sha, status: "failed" });
  });

  // Edge-case review E4-02: an import that was undone does not block the corrected file, or the same one.
  it("accepts the same file again after the first import is undone", async () => {
    const sha = Buffer.from(newId());
    const first = await insertBatch({ sha });
    await markImported(first);
    await app.query(`update import_batches set ${VOID_BATCH} where id = $1`, [first]);
    await markImported(await insertBatch({ sha }));
  });

  it("refuses an opening-stock number on a batch that was not imported as opening stock", async () => {
    const dryRun = await insertBatch();
    await expectRefused(
      app.query(`update import_batches set opening_no = 'OPN-1' where id = $1`, [dryRun]),
      {
        code: CHECK,
        constraint: "import_batches_opening_no_ck",
      },
    );
  });

  it.each([
    ["an undo of a supplier import", "suppliers", VOID_BATCH],
    ["the status voided without the void details", "opening_stock", "status = 'voided'"],
    [
      "void details without the status",
      "opening_stock",
      "voided_at = now(), voided_by = created_by, void_reason = 'x'",
    ],
    ["an undo with a blank reason", "opening_stock", VOID_BATCH.replace("'Wrong file'", "' '")],
  ])("refuses %s", async (_name, kind, change) => {
    const id = await insertBatch({ kind, status: "imported" });
    await expectRefused(app.query(`update import_batches set ${change} where id = $1`, [id]), {
      code: CHECK,
      constraint: "import_batches_void_ck",
    });
  });

  it("refuses a kind and a status outside the lists", async () => {
    await expectRefused(insertBatch({ kind: "invoices" }), {
      code: CHECK,
      constraint: "import_batches_kind_ck",
    });
    await expectRefused(insertBatch({ status: "half_done" }), {
      code: CHECK,
      constraint: "import_batches_status_ck",
    });
  });

  it("lets the application change only the outcome of a batch, never what was uploaded", async () => {
    const id = await insertBatch();
    for (const change of [
      "file_name = 'other.xlsx'",
      "kind = 'customers'",
      "row_count = 99",
      "counted_on = '2026-01-01'",
    ]) {
      await expectRefused(app.query(`update import_batches set ${change} where id = $1`, [id]), {
        code: DENIED,
      });
    }
    await expectRefused(app.query(`delete from import_batches where id = $1`, [id]), {
      code: DENIED,
    });
  });
});
