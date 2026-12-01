import { describe, expect, it } from "vitest";

import { app, expectRefused, migrator, newId } from "../support/database.js";

const UNIQUE = "23505";
const CHECK = "23514";
const NOT_NULL = "23502";
const DENIED = "42501";

/** Runs a statement that must fail inside a transaction, so the seeded rows are never left changed. */
const refusedThenRolledBack = async (
  sql: string,
  expected: { code: string; constraint?: string },
): Promise<void> => {
  const client = await app.connect();
  try {
    await client.query("begin");
    await expectRefused(client.query(sql), expected);
  } finally {
    await client.query("rollback");
    client.release();
  }
};

describe("business_settings (document 06 §4.2)", () => {
  it("is seeded with one row and the documented defaults", async () => {
    const { rows } = await app.query(
      `select id, currency, timezone, low_stock_threshold, staff_price_limit_percent,
              aging_days_1, aging_days_2, aging_days_3, version
         from business_settings`,
    );
    expect(rows).toEqual([
      {
        id: true,
        currency: "BDT",
        timezone: "Asia/Dhaka",
        low_stock_threshold: 3,
        staff_price_limit_percent: 0,
        aging_days_1: 30,
        aging_days_2: 60,
        aging_days_3: 90,
        version: 1,
      },
    ]);
  });

  it("can be edited by the application with the version check", async () => {
    const client = await app.connect();
    try {
      await client.query("begin");
      const stale = await client.query(
        `update business_settings set low_stock_threshold = 5, version = version + 1 where version = 999`,
      );
      const fresh = await client.query(
        `update business_settings set low_stock_threshold = 5, version = version + 1 where version = 1`,
      );
      expect([stale.rowCount, fresh.rowCount]).toEqual([0, 1]);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  it("can never have a second row, even from the schema owner", async () => {
    await expectRefused(
      migrator.query(
        `insert into business_settings (id, name, currency, timezone, warranty_text, terms_text)
         values (false, 'Second shop', 'BDT', 'Asia/Dhaka', '', '')`,
      ),
      { code: CHECK, constraint: "business_settings_single_row_ck" },
    );
    await expectRefused(
      migrator.query(
        `insert into business_settings (id, name, currency, timezone, warranty_text, terms_text)
         values (true, 'Second shop', 'BDT', 'Asia/Dhaka', '', '')`,
      ),
      { code: UNIQUE, constraint: "business_settings_pkey" },
    );
  });

  it.each([
    ["boundaries that are equal", "aging_days_1 = 60", "business_settings_aging_ck"],
    ["boundaries out of order", "aging_days_3 = 45", "business_settings_aging_ck"],
    ["a boundary of zero", "aging_days_1 = 0", "business_settings_aging_ck"],
    [
      "a price limit of 101 percent",
      "staff_price_limit_percent = 101",
      "business_settings_price_limit_ck",
    ],
    [
      "a negative price limit",
      "staff_price_limit_percent = -1",
      "business_settings_price_limit_ck",
    ],
    ["a negative stock threshold", "low_stock_threshold = -1", "business_settings_low_stock_ck"],
    ["another currency", "currency = 'USD'", "business_settings_currency_ck"],
    ["another time zone", "timezone = 'UTC'", "business_settings_timezone_ck"],
  ])("refuses %s", async (_name, change, constraint) => {
    await refusedThenRolledBack(`update business_settings set ${change}`, {
      code: CHECK,
      constraint,
    });
  });

  // An array column would let a null element slip past a comparison; three columns cannot (E-review DB-21).
  it("refuses a missing aging boundary", async () => {
    await refusedThenRolledBack(`update business_settings set aging_days_2 = null`, {
      code: NOT_NULL,
    });
  });

  it("cannot be inserted or deleted by the application", async () => {
    await expectRefused(app.query(`delete from business_settings`), { code: DENIED });
    await expectRefused(
      app.query(
        `insert into business_settings (id, name, currency, timezone, warranty_text, terms_text)
         values (true, 'x', 'BDT', 'Asia/Dhaka', '', '')`,
      ),
      { code: DENIED },
    );
  });
});

describe("document_counters: the gapless invoice counter", () => {
  it("is seeded with the invoice row", async () => {
    const { rows } = await app.query(
      `select key, prefix, next_value, pad_width from document_counters`,
    );
    expect(rows).toEqual([{ key: "invoice", prefix: "BT", next_value: 1001n, pad_width: 5 }]);
  });

  it("gives a number back when the transaction that took it rolls back", async () => {
    const client = await app.connect();
    try {
      await client.query("begin");
      const taken = await client.query<{ value: bigint }>(
        `update document_counters set next_value = next_value + 1 where key = 'invoice'
         returning next_value - 1 as value`,
      );
      expect(taken.rows[0]?.value).toBe(1001n);
      await client.query("rollback");
    } finally {
      client.release();
    }
    const { rows } = await app.query<{ next_value: bigint }>(
      `select next_value from document_counters`,
    );
    expect(rows[0]?.next_value).toBe(1001n);
  });

  it.each([
    ["a lower-case prefix", "prefix = 'bt'", "document_counters_prefix_ck"],
    ["a prefix with a space", "prefix = 'B T'", "document_counters_prefix_ck"],
    ["a prefix of eleven characters", "prefix = 'ABCDEFGHIJK'", "document_counters_prefix_ck"],
    ["an empty prefix", "prefix = ''", "document_counters_prefix_ck"],
    ["a next number of zero", "next_value = 0", "document_counters_next_value_ck"],
  ])("refuses %s", async (_name, change, constraint) => {
    await refusedThenRolledBack(`update document_counters set ${change}`, {
      code: CHECK,
      constraint,
    });
  });

  it("has no other counter: every other code comes from a sequence", async () => {
    await expectRefused(
      migrator.query(
        `insert into document_counters (key, prefix, next_value, pad_width) values ('purchase', 'PUR', 1, 6)`,
      ),
      { code: CHECK, constraint: "document_counters_key_ck" },
    );
  });

  it("cannot be inserted, deleted or have its width changed by the application", async () => {
    await expectRefused(app.query(`delete from document_counters`), { code: DENIED });
    await expectRefused(app.query(`update document_counters set pad_width = 3`), { code: DENIED });
  });
});

describe("code sequences (document 06 §4.2)", () => {
  const SEQUENCES = [
    "supplier_code_seq",
    "customer_code_seq",
    "device_code_seq",
    "purchase_no_seq",
    "payment_no_seq",
    "customer_return_no_seq",
    "supplier_return_no_seq",
    "adjustment_no_seq",
    "verification_no_seq",
    "import_no_seq",
    "opening_no_seq",
  ];

  it("exist, exactly these eleven", async () => {
    const { rows } = await app.query<{ name: string }>(
      `select sequencename as name from pg_sequences
        where schemaname = 'public' and sequencename not like '__drizzle%' order by 1`,
    );
    expect(rows.map((row) => row.name)).toEqual([...SEQUENCES].sort());
  });

  it.each(SEQUENCES)("%s gives the application increasing numbers", async (sequence) => {
    const { rows } = await app.query<{ first: bigint; second: bigint }>(
      `select nextval($1::regclass) as first, nextval($1::regclass) as second`,
      [sequence],
    );
    expect(rows[0]?.second).toBe((rows[0]?.first ?? 0n) + 1n);
  });

  it("reserves a whole range in one statement, as a purchase does for its phones", async () => {
    const { rows } = await app.query<{ value: bigint }>(
      `select nextval('device_code_seq') as value from generate_series(1, 200)`,
    );
    const values = rows.map((row) => row.value);
    expect(new Set(values).size).toBe(200);
    expect(values.at(-1)).toBe((values[0] ?? 0n) + 199n);
  });

  it("cannot be reset by the application", async () => {
    await expectRefused(app.query(`select setval('purchase_no_seq', 1)`), { code: DENIED });
    await expectRefused(app.query(`alter sequence purchase_no_seq restart`), { code: DENIED });
  });
});

describe("attribute_values: the suggestion lists", () => {
  it("are seeded with the four lists", async () => {
    const { rows } = await app.query<{ list: string; count: bigint }>(
      `select list, count(*) as count from attribute_values group by list order by list`,
    );
    expect(rows).toEqual([
      { list: "color", count: 5n },
      { list: "ram", count: 4n },
      { list: "region", count: 5n },
      { list: "storage", count: 5n },
    ]);
  });

  it("can be replaced as a whole list by the application", async () => {
    const client = await app.connect();
    try {
      await client.query("begin");
      await client.query(`delete from attribute_values where list = 'ram'`);
      await client.query(
        `insert into attribute_values (id, list, value, sort_order) values ($1, 'ram', '24 GB', 1)`,
        [newId()],
      );
      const { rows } = await client.query(`select value from attribute_values where list = 'ram'`);
      expect(rows).toEqual([{ value: "24 GB" }]);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  it.each([
    [
      "the same value in another case",
      `values ($1, 'color', 'BLACK', 9)`,
      { code: UNIQUE, constraint: "attribute_values_list_value_uq" },
    ],
    [
      "a value with spaces around it",
      `values ($1, 'color', ' Green ', 9)`,
      { code: CHECK, constraint: "attribute_values_value_ck" },
    ],
    [
      "an empty value",
      `values ($1, 'color', '', 9)`,
      { code: CHECK, constraint: "attribute_values_value_ck" },
    ],
    [
      "a list that does not exist",
      `values ($1, 'size', 'Large', 9)`,
      { code: CHECK, constraint: "attribute_values_list_ck" },
    ],
  ])("refuses %s", async (_name, values, expected) => {
    await expectRefused(
      app.query(`insert into attribute_values (id, list, value, sort_order) ${values}`, [newId()]),
      expected,
    );
  });
});
