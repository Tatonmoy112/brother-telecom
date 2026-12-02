import { afterAll, describe, expect, it } from "vitest";

import { createDatabase } from "../../src/platform/db/database.js";
import { applyMigrations } from "../../src/platform/db/migrate.js";
import { classifyDatabaseError } from "../../src/platform/errors/database-error.js";
import { toProblem } from "../../src/platform/errors/to-problem.js";
import { nextCode, nextInvoice, reserveCodes } from "../../src/platform/numbering/numbering.js";
import type { InvoiceNumber } from "../../src/platform/numbering/numbering.js";
import { insertSale, insertShop } from "../support/database.js";
import { gate, openPool, setLocal } from "../support/platform.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";

// Document 06 §4.2 and document 08 §1.2.
//
// The invoice counter is one row. These tests move it about, so they have a database of their own:
// in the shared test database other tests read that row and would see it change under them.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);

const pool = openPool({ max: 4, connectionString: own.appUrl });
const db = createDatabase(pool);
/** The schema owner, for the one test that needs a state the application role cannot create. */
const owner = openPool({ max: 1, connectionString: own.migratorUrl });

// The code sequences take no lock and are shared safely, so those tests use the shared database.
const shared = createDatabase(openPool({ max: 4 }));

const counter = async (): Promise<{ prefix: string; next: bigint }> => {
  const result = await pool.query<{ prefix: string; next: bigint }>(
    "select prefix, next_value as next from document_counters where key = 'invoice'",
  );
  const row = result.rows[0];
  if (row === undefined) {
    throw new Error("the invoice counter is not seeded");
  }
  return row;
};

/** What Settings does in M1: the application role may change the prefix and the next number. */
const setCounter = async (prefix: string, next: bigint): Promise<void> => {
  await pool.query(
    "update document_counters set prefix = $1, next_value = $2 where key = 'invoice'",
    [prefix, next],
  );
};

describe("nextInvoice", () => {
  it("starts where the seed put it: BT-01001", async () => {
    await setCounter("BT", 1001n);

    const number = await db.transaction(nextInvoice);

    expect(number).toEqual({ prefix: "BT", sequence: 1001n, invoiceNo: "BT-01001" });
    expect((await counter()).next).toBe(1002n);
  });

  it("gives the next number to the next sale", async () => {
    await setCounter("BT", 2000n);

    const first = await db.transaction(nextInvoice);
    const second = await db.transaction(nextInvoice);

    expect([first.invoiceNo, second.invoiceNo]).toEqual(["BT-02000", "BT-02001"]);
  });

  it("gives the number back when the sale rolls back: no gap", async () => {
    await setCounter("BT", 3000n);

    await db
      .transaction(async (tx) => {
        expect((await nextInvoice(tx)).sequence).toBe(3000n);
        throw new Error("the sale failed after taking its number");
      })
      .catch(() => undefined);
    const next = await db.transaction(nextInvoice);

    expect(next.sequence).toBe(3000n);
  });

  it("issues forty sales at once forty consecutive numbers, none twice (FR-SAL-018)", async () => {
    await setCounter("BT", 5000n);

    const numbers = await Promise.all(
      Array.from({ length: 40 }, () => db.transaction(nextInvoice)),
    );

    const sequences = numbers.map((number) => number.sequence).sort((a, b) => Number(a - b));
    expect(sequences).toEqual(
      Array.from({ length: 40 }, (_unused, index) => 5000n + BigInt(index)),
    );
    expect((await counter()).next).toBe(5040n);
  });

  it("leaves no gap when every third of thirty sales at once fails", async () => {
    await setCounter("BT", 6000n);

    const outcomes = await Promise.allSettled(
      Array.from({ length: 30 }, (_unused, index) =>
        db.transaction(async (tx) => {
          const number = await nextInvoice(tx);
          if (index % 3 === 0) {
            throw new Error("this sale fails");
          }
          return number.sequence;
        }),
      ),
    );

    const issued = outcomes
      .filter((outcome) => outcome.status === "fulfilled")
      .map((outcome) => outcome.value)
      .sort((a, b) => Number(a - b));
    expect(issued).toEqual(Array.from({ length: 20 }, (_unused, index) => 6000n + BigInt(index)));
    expect((await counter()).next).toBe(6020n);
  });

  it("makes a second sale wait for the first, and answer BUSY if the first never ends", async () => {
    await setCounter("BT", 7000n);
    const holding = gate();
    const release = gate();
    const first = db.transaction(async (tx) => {
      const number = await nextInvoice(tx);
      holding.open();
      await release.opened;
      return number;
    });
    await holding.opened;

    const refused = await db
      .transaction(async (tx) => {
        await setLocal(tx, "lock_timeout", "200ms");
        return nextInvoice(tx);
      })
      .catch((error: unknown) => error);
    release.open();

    expect(classifyDatabaseError(refused)?.kind).toBe("lock_timeout");
    expect(toProblem(refused, "req").problem.code).toBe("BUSY");
    expect((await first).sequence).toBe(7000n);
    // The refused sale took no number.
    expect((await db.transaction(nextInvoice)).sequence).toBe(7001n);
  });

  it("prints number 100000 in full: five digits is a minimum", async () => {
    await setCounter("BT", 99_999n);

    const last = await db.transaction(nextInvoice);
    const over = await db.transaction(nextInvoice);

    expect([last.invoiceNo, over.invoiceNo]).toEqual(["BT-99999", "BT-100000"]);
  });

  it("uses a prefix changed in Settings from the next sale on", async () => {
    await setCounter("SHOP-2027", 1n);

    expect(await db.transaction(nextInvoice)).toEqual({
      prefix: "SHOP-2027",
      sequence: 1n,
      invoiceNo: "SHOP-2027-00001",
    });
  });

  it("prints numbers the database accepts on a sale, at five digits and beyond", async () => {
    const shop = await insertShop(2);
    const numbers: InvoiceNumber[] = [];
    await setCounter(`T${String(process.pid % 100_000)}`, 99_999n);
    await db.transaction(async (tx) => {
      numbers.push(await nextInvoice(tx));
    });
    await db.transaction(async (tx) => {
      numbers.push(await nextInvoice(tx));
    });

    // The sales go into the shared database, whose check on `invoice_no` is the same migration.
    for (const [index, number] of numbers.entries()) {
      const sale = await insertSale({
        user: shop.user,
        customer: shop.customer,
        lines: [{ device: shop.devices[index] ?? "", price: 100 }],
        header: {
          invoice_prefix: number.prefix,
          invoice_seq: number.sequence,
          invoice_no: number.invoiceNo,
        },
      });
      expect(sale.id).toBeDefined();
    }
    expect(numbers.map((number) => number.sequence)).toEqual([99_999n, 100_000n]);
  });

  it("fails loudly if the counter's width is not the one the database check prints", async () => {
    await owner.query("update document_counters set pad_width = 7 where key = 'invoice'");
    try {
      await expect(db.transaction(nextInvoice)).rejects.toThrow(/pad_width/);
    } finally {
      await owner.query("update document_counters set pad_width = 5 where key = 'invoice'");
    }
  });
});

describe("nextCode", () => {
  it.each([
    ["supplier", /^SUP-\d{6,}$/],
    ["customer", /^CUS-\d{6,}$/],
    ["device", /^DEV-\d{6,}$/],
    ["purchase", /^PUR-\d{6,}$/],
    ["payment", /^PAY-\d{6,}$/],
    ["customer_return", /^RET-\d{6,}$/],
    ["supplier_return", /^SR-\d{6,}$/],
    ["adjustment", /^ADJ-\d{6,}$/],
    ["verification", /^VER-\d{6,}$/],
    ["import", /^IMP-\d{6,}$/],
    ["opening", /^OPN-\d{6,}$/],
  ] as const)("gives a %s code from its own sequence", async (kind, shape) => {
    const [first, second] = await shared.transaction(async (tx) => [
      await nextCode(tx, kind),
      await nextCode(tx, kind),
    ]);

    expect(first).toMatch(shape);
    expect(second).toMatch(shape);
    expect(second > first).toBe(true);
  });

  it("never gives the same code to two commands at once", async () => {
    const codes = await Promise.all(
      Array.from({ length: 60 }, () => shared.transaction((tx) => nextCode(tx, "adjustment"))),
    );

    expect(new Set(codes).size).toBe(60);
  });

  it("leaves a gap when a command rolls back, which is accepted for these codes", async () => {
    const before = await shared.transaction((tx) => nextCode(tx, "verification"));
    await shared
      .transaction(async (tx) => {
        await nextCode(tx, "verification");
        throw new Error("rolled back");
      })
      .catch(() => undefined);
    const after = await shared.transaction((tx) => nextCode(tx, "verification"));

    const numberOf = (code: string): number => Number(code.slice(4));
    // Only invoice numbers are gapless (FR-GEN-016). A sequence takes no lock, by design.
    expect(numberOf(after) - numberOf(before)).toBeGreaterThanOrEqual(2);
  });

  it("does not make a command wait while another holds its code", async () => {
    const holding = gate();
    const release = gate();
    const first = shared.transaction(async (tx) => {
      await nextCode(tx, "import");
      holding.open();
      await release.opened;
    });
    await holding.opened;

    const second = await shared.transaction(async (tx) => {
      await setLocal(tx, "lock_timeout", "200ms");
      return nextCode(tx, "import");
    });
    release.open();
    await first;

    expect(second).toMatch(/^IMP-/);
  });
});

describe("reserveCodes", () => {
  it("takes a run of codes in one statement, in order", async () => {
    const codes = await shared.transaction((tx) => reserveCodes(tx, "device", 5));

    expect(codes).toHaveLength(5);
    expect([...codes].sort()).toEqual(codes);
    expect(new Set(codes).size).toBe(5);
  });

  it("takes five thousand at once, the largest import", async () => {
    const codes = await shared.transaction((tx) => reserveCodes(tx, "device", 5000));

    expect(codes).toHaveLength(5000);
    expect(new Set(codes).size).toBe(5000);
    expect(codes.every((code) => /^DEV-\d{6,}$/.test(code))).toBe(true);
  });

  it("never gives one code to two reservations made at once", async () => {
    const runs = await Promise.all(
      Array.from({ length: 8 }, () => shared.transaction((tx) => reserveCodes(tx, "device", 250))),
    );

    expect(new Set(runs.flat()).size).toBe(2000);
  });

  it.each([0, -1, 1.5, 5001, Number.NaN, Number.POSITIVE_INFINITY])(
    "refuses to reserve %s codes",
    async (count) => {
      await expect(shared.transaction((tx) => reserveCodes(tx, "device", count))).rejects.toThrow(
        RangeError,
      );
    },
  );

  it("takes one", async () => {
    expect(await shared.transaction((tx) => reserveCodes(tx, "opening", 1))).toHaveLength(1);
  });
});
