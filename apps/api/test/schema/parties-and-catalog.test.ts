import { describe, expect, it } from "vitest";

import { app, expectRefused, insertUser, newId, newMobile, unique } from "../support/database.js";

const UNIQUE = "23505";
const CHECK = "23514";
const DENIED = "42501";

const insertSupplierNamed = (name: string, phone: string, user: string): Promise<unknown> =>
  app.query(
    `insert into suppliers (id, code, name, phone, address, created_by)
     values ($1, $2, $3, $4, 'Mirpur, Dhaka', $5)`,
    [newId(), `SUP-${unique()}`, name, phone, user],
  );

describe("suppliers (document 06 §4.3)", () => {
  it("stores a supplier and edits it with the version check", async () => {
    const user = await insertUser({ role: "owner" });
    const name = `Rahman Traders ${unique()}`;
    await insertSupplierNamed(name, newMobile(), user);

    const stale = await app.query(
      `update suppliers set notes = 'x', version = version + 1 where name = $1 and version = 7`,
      [name],
    );
    const fresh = await app.query(
      `update suppliers set notes = 'x', version = version + 1 where name = $1 and version = 1`,
      [name],
    );
    expect([stale.rowCount, fresh.rowCount]).toEqual([0, 1]);
  });

  // The opening-stock import finds a supplier by name, so a name is one supplier (C-33).
  it("treats names that differ only in case or outer spaces as the same supplier", async () => {
    const user = await insertUser({ role: "owner" });
    const name = `Karim Mobile ${unique()}`;
    await insertSupplierNamed(name, newMobile(), user);

    for (const variation of [name.toUpperCase(), `  ${name} `]) {
      await expectRefused(insertSupplierNamed(variation, newMobile(), user), {
        code: UNIQUE,
        constraint: "suppliers_name_uq",
      });
    }
  });

  it("refuses a second supplier with the same mobile", async () => {
    const user = await insertUser({ role: "owner" });
    const phone = newMobile();
    await insertSupplierNamed(`A ${unique()}`, phone, user);
    await expectRefused(insertSupplierNamed(`B ${unique()}`, phone, user), {
      code: UNIQUE,
      constraint: "suppliers_phone_uq",
    });
  });

  it.each([
    ["a mobile that is not normalised", "+8801712345678"],
    ["a mobile with a prefix that is not an operator", "01212345678"],
    ["a mobile that is too short", "0171234567"],
  ])("refuses %s", async (_name, phone) => {
    const user = await insertUser({ role: "owner" });
    await expectRefused(insertSupplierNamed(`S ${unique()}`, phone, user), {
      code: CHECK,
      constraint: "suppliers_phone_ck",
    });
  });

  it("refuses a blank address", async () => {
    const user = await insertUser({ role: "owner" });
    await expectRefused(
      app.query(
        `insert into suppliers (id, code, name, phone, address, created_by) values ($1, $2, $3, $4, '   ', $5)`,
        [newId(), `SUP-${unique()}`, `S ${unique()}`, newMobile(), user],
      ),
      { code: CHECK, constraint: "suppliers_address_ck" },
    );
  });

  it("cannot be deleted by the application: a supplier is deactivated", async () => {
    await expectRefused(app.query(`delete from suppliers`), { code: DENIED });
  });
});

describe("customers (document 06 §4.3)", () => {
  const insertCustomer = async (phone = newMobile(), name = "Rahim Uddin"): Promise<string> => {
    const id = newId();
    await app.query(
      `insert into customers (id, code, name, phone, email, address, notes)
       values ($1, $2, $3, $4, 'rahim@example.com', 'Uttara, Dhaka', 'prefers calls')`,
      [id, `CUS-${unique()}`, name, phone],
    );
    return id;
  };

  it("allows two customers with the same name", async () => {
    await insertCustomer(newMobile(), "Same Name");
    await insertCustomer(newMobile(), "Same Name");
  });

  it("refuses a second customer with the same mobile", async () => {
    const phone = newMobile();
    await insertCustomer(phone);
    await expectRefused(insertCustomer(phone), { code: UNIQUE, constraint: "customers_phone_uq" });
  });

  it("refuses a blank address while the record is not redacted", async () => {
    const id = await insertCustomer();
    await expectRefused(app.query(`update customers set address = '' where id = $1`, [id]), {
      code: CHECK,
      constraint: "customers_address_ck",
    });
  });

  const REDACT = `address = '', email = null, notes = '', is_active = false, redacted_at = now(),
                  redaction_reason = 'Asked by the customer'`;

  it("can be redacted: address, email and notes cleared, name and mobile kept", async () => {
    const id = await insertCustomer();
    await app.query(`update customers set ${REDACT} where id = $1`, [id]);
    const { rows } = await app.query(
      `select name, address, email, notes, is_active from customers where id = $1`,
      [id],
    );
    expect(rows[0]).toEqual({
      name: "Rahim Uddin",
      address: "",
      email: null,
      notes: "",
      is_active: false,
    });
  });

  it.each([
    ["is still active", REDACT.replace("is_active = false", "is_active = true")],
    ["still has an email", REDACT.replace("email = null", "email = 'kept@example.com'")],
    ["still has notes", REDACT.replace("notes = ''", "notes = 'kept'")],
    ["has no reason", REDACT.replace("'Asked by the customer'", "null")],
    ["has a blank reason", REDACT.replace("'Asked by the customer'", "'  '")],
  ])("refuses a redaction that %s", async (_name, change) => {
    const id = await insertCustomer();
    await expectRefused(app.query(`update customers set ${change} where id = $1`, [id]), {
      code: CHECK,
      constraint: "customers_redaction_ck",
    });
  });

  it("cannot be deleted by the application", async () => {
    await expectRefused(app.query(`delete from customers`), { code: DENIED });
  });
});

describe("catalog: brands, models, variants (document 06 §4.4)", () => {
  const insertBrand = async (name: string, user: string): Promise<string> => {
    const id = newId();
    await app.query(`insert into brands (id, name, created_by) values ($1, $2, $3)`, [
      id,
      name,
      user,
    ]);
    return id;
  };
  const insertModel = async (brand: string, name: string, user: string): Promise<string> => {
    const id = newId();
    await app.query(`insert into models (id, brand_id, name, created_by) values ($1, $2, $3, $4)`, [
      id,
      brand,
      name,
      user,
    ]);
    return id;
  };
  type Attributes = {
    storage?: string;
    ram?: string;
    color?: string;
    region?: string;
    code?: string | null;
  };
  const insertVariantOf = (
    model: string,
    user: string,
    attributes: Attributes = {},
  ): Promise<unknown> =>
    app.query(
      `insert into variants (id, model_id, storage, ram, color, region, code, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        newId(),
        model,
        attributes.storage ?? "256 GB",
        attributes.ram ?? "8 GB",
        attributes.color ?? "Silver",
        attributes.region ?? "",
        attributes.code ?? null,
        user,
      ],
    );

  it("refuses a brand name that differs only in case or outer spaces", async () => {
    const user = await insertUser({ role: "owner" });
    const name = `Apple ${unique()}`;
    await insertBrand(name, user);
    await expectRefused(insertBrand(` ${name.toLowerCase()} `, user), {
      code: UNIQUE,
      constraint: "brands_name_uq",
    });
  });

  it("allows one model name under two brands, and refuses it twice under one", async () => {
    const user = await insertUser({ role: "owner" });
    const [first, second] = [
      await insertBrand(`B1 ${unique()}`, user),
      await insertBrand(`B2 ${unique()}`, user),
    ];
    await insertModel(first, "Note 15", user);
    await insertModel(second, "Note 15", user);
    await expectRefused(insertModel(first, "note 15", user), {
      code: UNIQUE,
      constraint: "models_brand_name_uq",
    });
  });

  it("refuses a variant combination that differs only in case", async () => {
    const user = await insertUser({ role: "owner" });
    const model = await insertModel(await insertBrand(`B ${unique()}`, user), "Model", user);
    await insertVariantOf(model, user, { color: "Silver", region: "Global" });
    await expectRefused(insertVariantOf(model, user, { color: "SILVER", region: "global" }), {
      code: UNIQUE,
      constraint: "variants_combination_uq",
    });
  });

  // An empty region is a value like any other: "no region" is one variant, not many.
  it("treats an empty region as a value, so it cannot repeat", async () => {
    const user = await insertUser({ role: "owner" });
    const model = await insertModel(await insertBrand(`B ${unique()}`, user), "Model", user);
    await insertVariantOf(model, user);
    await expectRefused(insertVariantOf(model, user), {
      code: UNIQUE,
      constraint: "variants_combination_uq",
    });
    await insertVariantOf(model, user, { region: "Global" });
  });

  it("refuses an attribute stored with outer spaces", async () => {
    const user = await insertUser({ role: "owner" });
    const model = await insertModel(await insertBrand(`B ${unique()}`, user), "Model", user);
    await expectRefused(insertVariantOf(model, user, { color: " Blue" }), {
      code: CHECK,
      constraint: "variants_trimmed_ck",
    });
  });

  it("keeps a variant code unique ignoring case, and only when one is given", async () => {
    const user = await insertUser({ role: "owner" });
    const model = await insertModel(await insertBrand(`B ${unique()}`, user), "Model", user);
    const code = `A${unique()}`;
    await insertVariantOf(model, user, { color: "Red", code });
    await insertVariantOf(model, user, { color: "Green" });
    await insertVariantOf(model, user, { color: "Blue" });
    await expectRefused(insertVariantOf(model, user, { color: "Pink", code: code.toLowerCase() }), {
      code: UNIQUE,
      constraint: "variants_code_uq",
    });
  });

  it("refuses a negative suggested price", async () => {
    const user = await insertUser({ role: "owner" });
    const model = await insertModel(await insertBrand(`B ${unique()}`, user), "Model", user);
    await expectRefused(
      app.query(
        `insert into variants (id, model_id, storage, ram, color, suggested_price_minor, created_by)
         values ($1, $2, '1 TB', '16 GB', 'Black', -1, $3)`,
        [newId(), model, user],
      ),
      { code: CHECK, constraint: "variants_suggested_price_ck" },
    );
  });

  it("cannot be deleted by the application", async () => {
    for (const table of ["brands", "models", "variants"]) {
      await expectRefused(app.query(`delete from ${table}`), { code: DENIED });
    }
  });
});
