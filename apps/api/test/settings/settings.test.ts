import { randomBytes } from "node:crypto";

import sharp from "sharp";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { STORAGE } from "../../src/modules/files/files.tokens.js";
import { createMemoryStorage } from "../../src/modules/files/services/memory-storage.js";
import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import type { Database } from "../../src/platform/db/database.js";
import { DATABASE } from "../../src/platform/db/db.module.js";
import { applyMigrations } from "../../src/platform/db/migrate.js";
import { nextInvoice } from "../../src/platform/numbering/numbering.js";
import { startApp } from "../support/app.js";
import { insertRow, newId } from "../support/database.js";
import {
  codeFor,
  cookieOf,
  fakeHasher,
  movableClock,
  newAddress,
  pendingTokenOf,
  signIn,
  verifyCode,
} from "../support/iam.js";
import { gate, openPool } from "../support/platform.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";
import { codeOf, insertEnrolledOwner, PASSWORD } from "../support/users.js";

// The settings module (SRS §12, FR-SET-001 to 004, FR-SAL-019; document 07 API-SET-01 to 05;
// document 08 §5; TC-SET-02, 03, 04, 06, 07). There is one settings row and one invoice counter,
// and other tests read the shop's name, so these tests have a database of their own.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);

const pool = openPool({ max: 4, connectionString: own.appUrl });
// 04:00 UTC is 10:00 in the shop.
const clock = movableClock("2026-12-03T04:00:00.000Z");
const server = await startApp({
  env: { DATABASE_URL: own.appUrl, DATABASE_POOL_MAX: "6" },
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, fakeHasher()],
    [STORAGE, createMemoryStorage()],
  ],
});
const SETTINGS = "/api/v1/settings";
const LOOKUPS = "/api/v1/lookups";
const STEP_MS = 30_000;

type Signed = { readonly id: string; readonly login: string; readonly cookie: string };

/** An Owner who has just entered the password again, as the settings screen asks. */
const owner = async (hasReentered = true): Promise<Signed> => {
  const created = await insertEnrolledOwner(pool);
  const ip = newAddress();
  // A later code for each sign-in: all Owners here share one clock.
  clock.advance(STEP_MS);
  const pendingToken = await pendingTokenOf(server, {
    login: created.login,
    password: PASSWORD,
    ip,
  });
  const code = codeFor(created.secret, clock.now());
  const cookie = cookieOf(await verifyCode(server, { pendingToken, code, ip }));
  if (hasReentered) {
    await server.http().post("/api/v1/auth/step-up").set("Cookie", cookie).send({
      password: PASSWORD,
    });
  }
  return { id: created.id, login: created.login, cookie };
};

const staff = async (permissions: readonly string[]): Promise<Signed> => {
  const id = newId();
  const login = `staff.${id.slice(-12)}`;
  await insertRow(
    "users",
    {
      id,
      name: "A Seller",
      login,
      password_hash: `fake$${PASSWORD}`,
      role: "staff",
      must_change_password: false,
    },
    pool,
  );
  for (const permission of permissions) {
    await insertRow("user_permissions", { user_id: id, permission }, pool);
  }
  const cookie = cookieOf(await signIn(server, { login, password: PASSWORD }));
  await server.http().post("/api/v1/auth/step-up").set("Cookie", cookie).send({
    password: PASSWORD,
  });
  return { id, login, cookie };
};

type Settings = {
  version: number;
  business: Record<string, unknown>;
  invoicing: Record<string, unknown>;
  inventory: {
    lowStockThreshold: number;
    agingDays: number[];
    suggestions: Record<string, string[]>;
  };
};

const read = async (cookie: string): Promise<Settings> =>
  (await server.http().get(SETTINGS).set("Cookie", cookie)).body as Settings;

type Section = "business" | "invoicing" | "inventory";

const patch = (cookie: string, section: Section, version: number | undefined, body: object) => {
  const request = server.http().patch(`${SETTINGS}/${section}`).set("Cookie", cookie);
  return (version === undefined ? request : request.set("If-Match", `"${String(version)}"`)).send(
    body,
  );
};

/** Saves a change against the current version, whatever it is. */
const save = async (cookie: string, section: Section, body: object) =>
  patch(cookie, section, (await read(cookie)).version, body);

type Row = Record<string, unknown>;

const auditOf = async (action: string): Promise<Row[]> => {
  const result = await pool.query<Row>(
    "select actor_id, action, entity_type, before, after from audit_log where action = $1 order by occurred_at, id",
    [action],
  );
  return result.rows;
};

const counter = async (): Promise<{ prefix: string; next_value: bigint }> => {
  const result = await pool.query<{ prefix: string; next_value: bigint }>(
    "select prefix, next_value from document_counters",
  );
  return result.rows[0] ?? { prefix: "", next_value: 0n };
};

/** A sale that used this invoice number: only what the settings check reads matters. */
const insertSaleNumbered = async (
  user: string,
  prefix: string,
  sequence: number,
): Promise<void> => {
  const customer = newId();
  await insertRow(
    "customers",
    {
      id: customer,
      code: `CUS-${String(sequence).padStart(6, "0")}`,
      name: "Test Customer",
      phone: `017${String(sequence).padStart(8, "0")}`,
      address: "Dhaka",
      created_by: user,
    },
    pool,
  );
  await insertRow(
    "sales",
    {
      id: newId(),
      invoice_prefix: prefix,
      invoice_seq: sequence,
      invoice_no: `${prefix}-${String(sequence).padStart(5, "0")}`,
      sold_on: "2026-12-01",
      sold_by: user,
      customer_id: customer,
      customer_name: "Test Customer",
      customer_phone: "01700000000",
      customer_address: "Dhaka",
      business_snapshot: "{}",
      subtotal_minor: 100,
      discount_minor: 0,
      total_minor: 100,
      status: "completed",
      created_by: user,
    },
    pool,
  );
};

describe("GET /settings (API-SET-01)", () => {
  it("gives the three sections as seeded, with the version", async () => {
    const { cookie } = await owner();

    const response = await server.http().get(SETTINGS).set("Cookie", cookie);

    expect(response.status).toBe(200);
    expect(response.headers["etag"]).toBe('"1"');
    expect(response.body).toEqual({
      version: 1,
      business: {
        name: "Brother Telecom",
        phone: "",
        address: "",
        logoFileId: null,
        currency: "BDT",
        timezone: "Asia/Dhaka",
      },
      invoicing: {
        invoicePrefix: "BT",
        nextInvoiceNumber: 1001,
        warrantyText: "",
        termsText: "",
        staffPriceLimitPercent: 0,
      },
      inventory: {
        lowStockThreshold: 3,
        agingDays: [30, 60, 90],
        suggestions: {
          storage: ["64 GB", "128 GB", "256 GB", "512 GB", "1 TB"],
          ram: ["6 GB", "8 GB", "12 GB", "16 GB"],
          color: ["Silver", "Black", "Blue", "White", "Titanium"],
          region: ["Global", "Indian", "USA", "Japanese", "Chinese"],
        },
      },
    });
  });

  it("is for settings.manage (TC-SET-07): staff are refused, a session is needed", async () => {
    const seller = await staff(["sales.create", "purchase.create", "users.manage"]);
    const manager = await staff(["settings.manage"]);

    const refused = await server.http().get(SETTINGS).set("Cookie", seller.cookie);

    expect(refused.status).toBe(403);
    expect(codeOf(refused)).toBe("FORBIDDEN");
    expect((await server.http().get(SETTINGS)).status).toBe(401);
    expect((await server.http().get(SETTINGS).set("Cookie", manager.cookie)).status).toBe(200);
  });
});

describe("PATCH /settings/business (API-SET-02)", () => {
  it("saves name, phone and address, raises the version and answers with all settings", async () => {
    const { id, cookie } = await owner();
    const before = await read(cookie);

    const response = await patch(cookie, "business", before.version, {
      name: "  Brother Telecom Dhaka ",
      phone: "01711000000",
      address: "12 Example Road",
    });

    expect(response.status).toBe(200);
    expect(response.headers["etag"]).toBe(`"${String(before.version + 1)}"`);
    expect(response.body).toMatchObject({
      version: before.version + 1,
      business: { name: "Brother Telecom Dhaka", phone: "01711000000", address: "12 Example Road" },
      invoicing: before.invoicing,
      inventory: before.inventory,
    });
    const row = await pool.query<Row>("select name, updated_by, version from business_settings");
    expect(row.rows[0]).toEqual({
      name: "Brother Telecom Dhaka",
      updated_by: id,
      version: before.version + 1,
    });
  });

  it("audits only what changed, and by whom", async () => {
    const { id, cookie } = await owner();
    await save(cookie, "business", { name: "Audit One", phone: "1", address: "A" });
    const { version } = await read(cookie);

    await patch(cookie, "business", version, { name: "Audit Two", phone: "1" });

    const audit = (await auditOf("settings.business")).at(-1);
    expect(audit).toEqual({
      actor_id: id,
      action: "settings.business",
      entity_type: "settings",
      before: { name: "Audit One" },
      after: { name: "Audit Two" },
    });
  });

  it("lets phone and address be emptied, and not the name", async () => {
    const { cookie } = await owner();
    await save(cookie, "business", { phone: "01711000000", address: "Somewhere" });

    const emptied = await save(cookie, "business", { phone: "", address: "" });
    const nameless = await save(cookie, "business", { name: "" });

    expect(emptied.body).toMatchObject({ business: { phone: "", address: "" } });
    expect(nameless.status).toBe(422);
  });

  it("writes nothing when the values are what they already were", async () => {
    const { cookie } = await owner();
    await save(cookie, "business", { name: "Same Name" });
    const before = await read(cookie);
    const audits = (await auditOf("settings.business")).length;

    const response = await patch(cookie, "business", before.version, { name: " Same Name " });

    expect(response.status).toBe(200);
    expect((response.body as Settings).version).toBe(before.version);
    expect((await auditOf("settings.business")).length).toBe(audits);
  });

  it.each([
    ["nothing", {}],
    ["a currency", { name: "Shop", currency: "USD" }],
    ["a time zone", { timezone: "UTC" }],
    ["payment methods (TC-SET-03)", { name: "Shop", paymentMethods: ["cash", "bank"] }],
    ["a logo that is no ID", { logoFileId: "logo.png" }],
  ])("refuses a body with %s, and changes nothing", async (_name, body) => {
    const { cookie } = await owner();
    const before = await read(cookie);

    const response = await patch(cookie, "business", before.version, body);

    expect(response.status).toBe(422);
    expect(await read(cookie)).toEqual(before);
  });
});

describe("the version and the password window, for every section (TC-SET-06, FR-GEN-020)", () => {
  const edits: [Section, object][] = [
    ["business", { name: "Guarded Name" }],
    ["invoicing", { warrantyText: "Guarded warranty" }],
    ["inventory", { lowStockThreshold: 7 }],
  ];

  it.each(edits)("%s: needs If-Match, and the current version", async (section, body) => {
    const { cookie } = await owner();
    const before = await read(cookie);

    const missing = await patch(cookie, section, undefined, body);
    const ahead = await patch(cookie, section, before.version + 1, body);
    const stale = await patch(cookie, section, before.version + 100, body);

    expect(missing.status).toBe(428);
    expect(codeOf(missing)).toBe("IF_MATCH_REQUIRED");
    expect(ahead.status).toBe(412);
    expect(codeOf(ahead)).toBe("STALE_VERSION");
    expect(stale.status).toBe(412);
    expect(await read(cookie)).toEqual(before);
  });

  it.each(edits)("%s: needs the password entered again lately", async (section, body) => {
    const { cookie } = await owner(false);
    const before = await read(cookie);

    const refused = await patch(cookie, section, before.version, body);
    await server.http().post("/api/v1/auth/step-up").set("Cookie", cookie).send({
      password: PASSWORD,
    });
    const allowed = await patch(cookie, section, before.version, body);

    expect(refused.status).toBe(403);
    expect(codeOf(refused)).toBe("STEP_UP_REQUIRED");
    expect(allowed.status).toBe(200);
  });

  it.each(edits)(
    "%s: refused to staff, who are not asked for a password",
    async (section, body) => {
      const seller = await staff(["sales.create"]);
      const { cookie } = await owner();
      const before = await read(cookie);

      const response = await patch(seller.cookie, section, before.version, body);

      expect(response.status).toBe(403);
      expect(codeOf(response)).toBe("FORBIDDEN");
      expect(await read(cookie)).toEqual(before);
    },
  );

  it("is one version for all sections: an edit of one makes the others' stale", async () => {
    const { cookie } = await owner();
    const { version } = await read(cookie);

    const first = await patch(cookie, "inventory", version, { lowStockThreshold: 11 });
    const second = await patch(cookie, "business", version, { name: "Too Late" });

    expect(first.status).toBe(200);
    expect(second.status).toBe(412);
  });

  it("lets one of two edits of the same version win", async () => {
    const { cookie } = await owner();
    const { version } = await read(cookie);

    const responses = await Promise.all([
      patch(cookie, "business", version, { phone: "111" }),
      patch(cookie, "business", version, { phone: "222" }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 412]);
    expect((await read(cookie)).version).toBe(version + 1);
  });
});

describe("PATCH /settings/invoicing: texts and the staff price limit (API-SET-03)", () => {
  it("saves the warranty text, the terms and the limit", async () => {
    const { cookie } = await owner();

    const response = await save(cookie, "invoicing", {
      warrantyText: " 7 days replacement ",
      termsText: "Goods once sold are not returned.\nKeep this invoice.",
      staffPriceLimitPercent: 5,
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      invoicing: {
        warrantyText: "7 days replacement",
        termsText: "Goods once sold are not returned.\nKeep this invoice.",
        staffPriceLimitPercent: 5,
      },
    });
  });

  it("accepts a limit of 0 and of 100, and no other end", async () => {
    const { cookie } = await owner();

    expect((await save(cookie, "invoicing", { staffPriceLimitPercent: 100 })).status).toBe(200);
    expect((await save(cookie, "invoicing", { staffPriceLimitPercent: 0 })).status).toBe(200);
    expect((await save(cookie, "invoicing", { staffPriceLimitPercent: 101 })).status).toBe(422);
    expect((await save(cookie, "invoicing", { staffPriceLimitPercent: -1 })).status).toBe(422);
  });

  it("audits them as invoice terms, never as a change of the invoice numbers", async () => {
    const { id, cookie } = await owner();
    await save(cookie, "invoicing", { warrantyText: "Old warranty", staffPriceLimitPercent: 1 });
    const numbering = (await auditOf("settings.invoicing")).length;

    await save(cookie, "invoicing", { warrantyText: "New warranty", staffPriceLimitPercent: 1 });

    expect((await auditOf("settings.invoice_terms")).at(-1)).toEqual({
      actor_id: id,
      action: "settings.invoice_terms",
      entity_type: "settings",
      before: { warrantyText: "Old warranty" },
      after: { warrantyText: "New warranty" },
    });
    expect((await auditOf("settings.invoicing")).length).toBe(numbering);
  });
});

describe("PATCH /settings/invoicing: the prefix and the next number (TC-SET-02, FR-SAL-019)", () => {
  it("saves a new prefix and number, and the next invoice uses them", async () => {
    const { cookie } = await owner();

    const response = await save(cookie, "invoicing", {
      invoicePrefix: "shop-a",
      nextInvoiceNumber: 50,
    });
    const database = server.app.get<Database>(DATABASE);
    const issued = await database.transaction((tx) => nextInvoice(tx));

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      invoicing: { invoicePrefix: "SHOP-A", nextInvoiceNumber: 50 },
    });
    expect(issued).toMatchObject({ prefix: "SHOP-A", sequence: 50n, invoiceNo: "SHOP-A-00050" });
    expect(await counter()).toEqual({ prefix: "SHOP-A", next_value: 51n });
  });

  it("writes the audit entry the nightly check reads, with the old and new prefix and number", async () => {
    const { id, cookie } = await owner();
    await save(cookie, "invoicing", { invoicePrefix: "AUD", nextInvoiceNumber: 10 });

    await save(cookie, "invoicing", { nextInvoiceNumber: 25, termsText: "With the number" });

    expect((await auditOf("settings.invoicing")).at(-1)).toEqual({
      actor_id: id,
      action: "settings.invoicing",
      entity_type: "settings",
      before: { invoicePrefix: "AUD", nextInvoiceNumber: 10 },
      after: { invoicePrefix: "AUD", nextInvoiceNumber: 25 },
    });
    expect((await auditOf("settings.invoice_terms")).at(-1)).toMatchObject({
      after: { termsText: "With the number" },
    });
  });

  it("refuses a number already used with that prefix, and one above the highest is accepted", async () => {
    const { id, cookie } = await owner();
    await insertSaleNumbered(id, "USED", 120);
    await insertSaleNumbered(id, "USED", 80);
    const before = await read(cookie);

    const below = await save(cookie, "invoicing", {
      invoicePrefix: "USED",
      nextInvoiceNumber: 100,
    });
    const equal = await save(cookie, "invoicing", {
      invoicePrefix: "USED",
      nextInvoiceNumber: 120,
    });
    const untouched = await read(cookie);
    const above = await save(cookie, "invoicing", {
      invoicePrefix: "USED",
      nextInvoiceNumber: 121,
    });

    expect(below.status).toBe(409);
    expect(codeOf(below)).toBe("INVOICE_NUMBER_IN_USE");
    expect(codeOf(equal)).toBe("INVOICE_NUMBER_IN_USE");
    expect(untouched).toEqual(before);
    expect(above.status).toBe(200);
  });

  it("checks the number that is kept when only the prefix changes", async () => {
    const { id, cookie } = await owner();
    await insertSaleNumbered(id, "KEPT", 900);
    await save(cookie, "invoicing", { invoicePrefix: "OTHER", nextInvoiceNumber: 5 });

    const refused = await save(cookie, "invoicing", { invoicePrefix: "KEPT" });
    const fresh = await save(cookie, "invoicing", { invoicePrefix: "NEVER" });

    expect(codeOf(refused)).toBe("INVOICE_NUMBER_IN_USE");
    expect(fresh.status).toBe(200);
    expect(fresh.body).toMatchObject({
      invoicing: { invoicePrefix: "NEVER", nextInvoiceNumber: 5 },
    });
  });

  it("lets the number be moved back, as far as the numbers used allow", async () => {
    const { id, cookie } = await owner();
    await insertSaleNumbered(id, "BACK", 10);
    await save(cookie, "invoicing", { invoicePrefix: "BACK", nextInvoiceNumber: 500 });

    const back = await save(cookie, "invoicing", { nextInvoiceNumber: 11 });

    expect(back.status).toBe(200);
    expect(await counter()).toEqual({ prefix: "BACK", next_value: 11n });
  });

  it("waits for a sale that is taking a number, and no number is issued twice", async () => {
    const { cookie } = await owner();
    await save(cookie, "invoicing", { invoicePrefix: "RACE", nextInvoiceNumber: 1 });
    const { version } = await read(cookie);
    const database = server.app.get<Database>(DATABASE);
    const hold = gate();
    const taken = gate();

    const sale = database.transaction(async (tx) => {
      const number = await nextInvoice(tx);
      taken.open();
      await hold.opened;
      return number;
    });
    await taken.opened;
    const change = patch(cookie, "invoicing", version, { nextInvoiceNumber: 700 }).then(
      (response) => response,
    );
    hold.open();
    const [issued, response] = await Promise.all([sale, change]);

    expect(issued.sequence).toBe(1n);
    expect(response.status).toBe(200);
    expect(await counter()).toEqual({ prefix: "RACE", next_value: 700n });
  });
});

describe("PATCH /settings/inventory (API-SET-04, TC-SET-04)", () => {
  it("saves the threshold and the three boundaries", async () => {
    const { cookie } = await owner();

    const response = await save(cookie, "inventory", {
      lowStockThreshold: 0,
      agingDays: [15, 45, 120],
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      inventory: { lowStockThreshold: 0, agingDays: [15, 45, 120] },
    });
  });

  it.each([
    ["boundaries that do not increase", { agingDays: [30, 90, 60] }],
    ["two equal boundaries", { agingDays: [30, 30, 90] }],
    ["a boundary of zero", { agingDays: [0, 60, 90] }],
    ["two boundaries", { agingDays: [30, 60] }],
    ["a threshold below zero", { lowStockThreshold: -1 }],
    ["a value twice in a list, in another letter case", { suggestions: { color: ["Red", "red"] } }],
    ["a list that does not exist", { suggestions: { size: ["Large"] } }],
  ])("refuses %s, and changes nothing", async (_name, body) => {
    const { cookie } = await owner();
    const before = await read(cookie);

    const response = await patch(cookie, "inventory", before.version, body);

    expect(response.status).toBe(422);
    expect(await read(cookie)).toEqual(before);
  });

  it("replaces one list as a whole, in the order given, and leaves the others", async () => {
    const { cookie } = await owner();
    const before = await read(cookie);

    const response = await patch(cookie, "inventory", before.version, {
      suggestions: { color: [" Green ", "Black", "Rose Gold"] },
    });

    const after = (response.body as Settings).inventory.suggestions;
    expect(after["color"]).toEqual(["Green", "Black", "Rose Gold"]);
    expect(after["storage"]).toEqual(before.inventory.suggestions["storage"]);
    expect(after["ram"]).toEqual(before.inventory.suggestions["ram"]);
    expect(after["region"]).toEqual(before.inventory.suggestions["region"]);
    const rows = await pool.query<{ value: string; sort_order: number }>(
      "select value, sort_order from attribute_values where list = 'color' order by sort_order",
    );
    expect(rows.rows).toEqual([
      { value: "Green", sort_order: 1 },
      { value: "Black", sort_order: 2 },
      { value: "Rose Gold", sort_order: 3 },
    ]);
  });

  it("lets a list be emptied, and keeps fifty values in their order", async () => {
    const { cookie } = await owner();
    const fifty = Array.from({ length: 50 }, (_, index) => `Value ${String(50 - index)}`);

    const emptied = await save(cookie, "inventory", { suggestions: { region: [] } });
    const filled = await save(cookie, "inventory", { suggestions: { region: fifty } });

    expect((emptied.body as Settings).inventory.suggestions["region"]).toEqual([]);
    expect((filled.body as Settings).inventory.suggestions["region"]).toEqual(fifty);
  });

  it("audits the change with the lists as they were and as they are", async () => {
    const { id, cookie } = await owner();
    await save(cookie, "inventory", { lowStockThreshold: 4, suggestions: { ram: ["4 GB"] } });

    await save(cookie, "inventory", {
      lowStockThreshold: 4,
      suggestions: { ram: ["4 GB", "8 GB"] },
    });

    expect((await auditOf("settings.inventory")).at(-1)).toEqual({
      actor_id: id,
      action: "settings.inventory",
      entity_type: "settings",
      before: { suggestions: { ram: ["4 GB"] } },
      after: { suggestions: { ram: ["4 GB", "8 GB"] } },
    });
  });

  it("writes nothing when the lists and numbers are what they already were", async () => {
    const { cookie } = await owner();
    await save(cookie, "inventory", { agingDays: [10, 20, 30], suggestions: { ram: ["8 GB"] } });
    const before = await read(cookie);
    const audits = (await auditOf("settings.inventory")).length;

    const response = await patch(cookie, "inventory", before.version, {
      agingDays: [10, 20, 30],
      suggestions: { ram: [" 8 GB "] },
    });

    expect((response.body as Settings).version).toBe(before.version);
    expect((await auditOf("settings.inventory")).length).toBe(audits);
    expect(await read(cookie)).toEqual(before);
  });
});

describe("PATCH /settings/business: the logo (TC-SET-01)", () => {
  /** Uploads a picture nobody else has, and gives the new file's ID. */
  const uploadImage = async (cookie: string, purpose = "logo"): Promise<string> => {
    const bytes = await sharp(randomBytes(16 * 16 * 3), {
      raw: { width: 16, height: 16, channels: 3 },
    })
      .png()
      .toBuffer();
    const response = await server
      .http()
      .post("/api/v1/files")
      .set("Cookie", cookie)
      .field("purpose", purpose)
      .attach("file", bytes, "logo.png");
    expect(response.status).toBe(201);
    return (response.body as { fileId: string }).fileId;
  };

  it("sets a logo, shows it with the settings, and removes it with null", async () => {
    const { cookie } = await owner();
    const logo = await uploadImage(cookie);

    const set = await save(cookie, "business", { logoFileId: logo });
    const shown = await read(cookie);
    const removed = await save(cookie, "business", { logoFileId: null });

    expect(set.status).toBe(200);
    expect(shown.business["logoFileId"]).toBe(logo);
    expect(removed.body).toMatchObject({ business: { logoFileId: null } });
  });

  it("refuses an ID that is not an uploaded logo, on its field, and changes nothing", async () => {
    const { cookie } = await owner();
    const productImage = await uploadImage(cookie, "product_image");
    const importFile = newId();
    await insertRow(
      "files",
      {
        id: importFile,
        sha256: randomBytes(32),
        purpose: "import_source",
        mime: "text/csv",
        bytes: 10,
        storage_key: `imports/${importFile}.csv`,
      },
      pool,
    );
    const before = await read(cookie);

    for (const id of [productImage, importFile, newId()]) {
      const response = await patch(cookie, "business", before.version, { logoFileId: id });

      expect(response.status, id).toBe(422);
      expect((response.body as { errors: { path: string }[] }).errors.map((e) => e.path)).toEqual([
        "logoFileId",
      ]);
    }
    expect(await read(cookie)).toEqual(before);
  });

  it("audits the old and the new logo, and writes nothing when it is set again", async () => {
    const { id, cookie } = await owner();
    const first = await uploadImage(cookie);
    const second = await uploadImage(cookie);
    await save(cookie, "business", { logoFileId: first });

    await save(cookie, "business", { logoFileId: second });
    const before = await read(cookie);
    const again = await patch(cookie, "business", before.version, { logoFileId: second });

    expect((await auditOf("settings.business")).at(-1)).toEqual({
      actor_id: id,
      action: "settings.business",
      entity_type: "settings",
      before: { logoFileId: first },
      after: { logoFileId: second },
    });
    expect((again.body as Settings).version).toBe(before.version);
  });

  it("leaves a replaced logo readable: an old invoice keeps the logo it was issued with", async () => {
    const { cookie } = await owner();
    const old = await uploadImage(cookie);
    await save(cookie, "business", { logoFileId: old });
    await save(cookie, "business", { logoFileId: await uploadImage(cookie) });

    const response = await server
      .http()
      .get(`/api/v1/files/${old}`)
      .set("Cookie", cookie)
      .set("Sec-Fetch-Site", "same-origin");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("image/png");
  });
});

describe("GET /lookups (API-SET-05)", () => {
  it("gives every signed-in user the business name, the lists and today's business date", async () => {
    const { cookie } = await owner();
    const seller = await staff(["sales.create"]);
    await save(cookie, "business", { name: "Lookup Shop" });
    await save(cookie, "inventory", { suggestions: { color: ["Only Black"] } });
    const settings = await read(cookie);

    const response = await server.http().get(LOOKUPS).set("Cookie", seller.cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      businessName: "Lookup Shop",
      suggestions: settings.inventory.suggestions,
      today: clock.today(),
    });
    expect(
      (response.body as { suggestions: Record<string, string[]> }).suggestions["color"],
    ).toEqual(["Only Black"]);
  });

  it("needs a session, and gives nothing else of the settings", async () => {
    const seller = await staff(["sales.create"]);

    const response = await server.http().get(LOOKUPS).set("Cookie", seller.cookie);

    expect((await server.http().get(LOOKUPS)).status).toBe(401);
    expect(Object.keys(response.body as object).sort()).toEqual([
      "businessName",
      "suggestions",
      "today",
    ]);
  });

  it("changes the date when the shop's day changes, at 18:00 UTC", async () => {
    const day = clock.now().toISOString().slice(0, 10);
    clock.advance(new Date(`${day}T17:59:59.000Z`).getTime() - clock.now().getTime());
    // Signed in only now: an earlier session would have run out on the way to the evening.
    const seller = await staff(["sales.create"]);
    const todayOf = async (): Promise<unknown> =>
      ((await server.http().get(LOOKUPS).set("Cookie", seller.cookie)).body as { today: string })
        .today;

    const before = await todayOf();
    clock.advance(2000);
    const after = await todayOf();

    expect(before).toBe(day);
    expect(after).not.toBe(day);
    expect(after).toBe(clock.today());
  });
});

describe("GET /lookups: the values used on variants (FR-CAT-007)", () => {
  type Lists = Record<"storage" | "ram" | "color" | "region", string[]>;

  // Other tests of this file expect the lists as the settings hold them.
  afterEach(async () => {
    await pool.query("update variants set is_active = false where is_active");
  });

  const listsFor = async (cookie: string): Promise<Lists> =>
    ((await server.http().get(LOOKUPS).set("Cookie", cookie)).body as { suggestions: Lists })
      .suggestions;

  const insertModel = async (change: Row = {}): Promise<string> => {
    const brandId = newId();
    const modelId = newId();
    await insertRow("brands", { id: brandId, name: `Brand ${brandId}`, ...change }, pool);
    await insertRow(
      "models",
      { id: modelId, brand_id: brandId, name: `Model ${modelId}`, ...change },
      pool,
    );
    return modelId;
  };

  const insertVariant = async (modelId: string, change: Row = {}): Promise<void> => {
    await insertRow(
      "variants",
      { id: newId(), model_id: modelId, storage: "256 GB", ram: "8 GB", color: "Black", ...change },
      pool,
    );
  };

  /** The four lists as the Owner keeps them, the same in every test. */
  const keep = async (cookie: string): Promise<Lists> => {
    const lists = {
      storage: ["128 GB", "256 GB"],
      ram: ["8 GB", "12 GB"],
      color: ["Silver", "Black"],
      region: ["Global"],
    };
    await save(cookie, "inventory", { suggestions: lists });
    return lists;
  };

  it("adds a colour used on a variant after the colours of the settings", async () => {
    const { cookie } = await owner();
    const kept = await keep(cookie);
    await insertVariant(await insertModel(), { color: "Zq Teal" });

    const lists = await listsFor(cookie);

    expect(lists.color).toEqual(["Silver", "Black", "Zq Teal"]);
    expect(lists.storage).toEqual(kept.storage);
    expect(lists.ram).toEqual(kept.ram);
    expect(lists.region).toEqual(kept.region);
  });

  it("adds to each of the four lists the values of its own field", async () => {
    const { cookie } = await owner();
    await keep(cookie);
    await insertVariant(await insertModel(), {
      storage: "1 TB",
      ram: "24 GB",
      color: "Zq Coral",
      region: "Zq Land",
    });

    expect(await listsFor(cookie)).toEqual({
      storage: ["128 GB", "256 GB", "1 TB"],
      ram: ["8 GB", "12 GB", "24 GB"],
      color: ["Silver", "Black", "Zq Coral"],
      region: ["Global", "Zq Land"],
    });
  });

  it("adds nothing to the regions for a variant without a region", async () => {
    const { cookie } = await owner();
    const kept = await keep(cookie);
    await insertVariant(await insertModel(), { region: "" });

    expect((await listsFor(cookie)).region).toEqual(kept.region);
  });

  it("shows a value once when the settings and a variant both have it, as the settings spell it", async () => {
    const { cookie } = await owner();
    await save(cookie, "inventory", { suggestions: { color: ["Rose Gold"] } });
    const modelId = await insertModel();
    await insertVariant(modelId, { color: "rose gold" });
    await insertVariant(modelId, { color: "ROSE GOLD", ram: "12 GB" });

    expect((await listsFor(cookie)).color).toEqual(["Rose Gold"]);
  });

  it("shows a value once when variants spell it differently or use it many times", async () => {
    const { cookie } = await owner();
    await save(cookie, "inventory", { suggestions: { color: [] } });
    const first = await insertModel();
    const second = await insertModel();
    await insertVariant(first, { color: "zq mint" });
    await insertVariant(second, { color: "Zq Mint" });
    await insertVariant(second, { color: "Zq Mint", storage: "512 GB" });

    expect((await listsFor(cookie)).color).toEqual(["Zq Mint"]);
  });

  it("orders the added values as text, after the list of the settings in its own order", async () => {
    const { cookie } = await owner();
    await save(cookie, "inventory", { suggestions: { color: ["Zq Z first", "Zq A second"] } });
    const modelId = await insertModel();
    await insertVariant(modelId, { color: "zq cyan" });
    await insertVariant(modelId, { color: "Zq Amber" });
    await insertVariant(modelId, { color: "zq blue" });

    expect((await listsFor(cookie)).color).toEqual([
      "Zq Z first",
      "Zq A second",
      "Zq Amber",
      "zq blue",
      "zq cyan",
    ]);
  });

  it("leaves out the values of a variant that is switched off", async () => {
    const { cookie } = await owner();
    const kept = await keep(cookie);
    await insertVariant(await insertModel(), { color: "Zq Off", is_active: false });

    expect((await listsFor(cookie)).color).toEqual(kept.color);
  });

  it("follows a variant as it is created, switched off, switched on and renamed", async () => {
    const { cookie } = await owner();
    await keep(cookie);
    const modelId = await insertModel();
    const edit = async (id: string, version: number, body: object): Promise<number> => {
      const response = await server
        .http()
        .patch(`/api/v1/variants/${id}`)
        .set("Cookie", cookie)
        .set("If-Match", `"${String(version)}"`)
        .send(body);
      return response.status;
    };
    const colours = async (): Promise<string[]> => (await listsFor(cookie)).color;

    const created = await server
      .http()
      .post("/api/v1/variants")
      .set("Cookie", cookie)
      .set("Idempotency-Key", newId())
      .send({ modelId, storage: "256 GB", ram: "8 GB", color: "Zq Plum" });
    const id = String((created.body as { id: unknown }).id);
    const afterCreate = await colours();
    const off = await edit(id, 1, { isActive: false });
    const afterOff = await colours();
    const on = await edit(id, 2, { isActive: true });
    const afterOn = await colours();
    const renamed = await edit(id, 3, { color: "Zq Grape" });
    const afterRename = await colours();

    expect([created.status, off, on, renamed]).toEqual([201, 200, 200, 200]);
    expect(afterCreate).toEqual(["Silver", "Black", "Zq Plum"]);
    expect(afterOff).toEqual(["Silver", "Black"]);
    expect(afterOn).toEqual(["Silver", "Black", "Zq Plum"]);
    expect(afterRename).toEqual(["Silver", "Black", "Zq Grape"]);
  });

  it("counts an active variant whose model and brand are switched off", async () => {
    const { cookie } = await owner();
    await keep(cookie);
    await insertVariant(await insertModel({ is_active: false }), { color: "Zq Orphan" });

    expect((await listsFor(cookie)).color).toEqual(["Silver", "Black", "Zq Orphan"]);
  });

  it("gives a seller, who may not read the catalog, the same lists as the Owner", async () => {
    const { cookie } = await owner();
    await keep(cookie);
    await insertVariant(await insertModel(), { color: "Zq Shared", region: "Zq Region" });
    const seller = await staff(["sales.create"]);

    const forSeller = await server.http().get(LOOKUPS).set("Cookie", seller.cookie);
    const catalog = await server.http().get("/api/v1/variants").set("Cookie", seller.cookie);

    expect(catalog.status).toBe(403);
    expect(forSeller.status).toBe(200);
    expect((forSeller.body as { suggestions: Lists }).suggestions).toEqual(await listsFor(cookie));
    expect(Object.keys(forSeller.body as object).sort()).toEqual([
      "businessName",
      "suggestions",
      "today",
    ]);
    expect(Object.keys((forSeller.body as { suggestions: Lists }).suggestions).sort()).toEqual([
      "color",
      "ram",
      "region",
      "storage",
    ]);
  });

  it("still needs a session when variants have values", async () => {
    await insertVariant(await insertModel(), { color: "Zq Hidden" });

    const response = await server.http().get(LOOKUPS);

    expect(response.status).toBe(401);
    expect(JSON.stringify(response.body)).not.toContain("Zq Hidden");
  });

  it("keeps the settings screen to the Owner's own lists, and saves none of the variants' values", async () => {
    const { cookie } = await owner();
    const kept = await keep(cookie);
    await insertVariant(await insertModel(), { color: "Zq Stray", ram: "Zq Ram" });

    const shown = await read(cookie);
    const saved = await save(cookie, "inventory", { suggestions: { color: ["Black", "White"] } });
    const stored = await pool.query(
      "select value from attribute_values where value in ('Zq Stray', 'Zq Ram')",
    );

    expect(shown.inventory.suggestions).toEqual(kept);
    expect(saved.status).toBe(200);
    expect((saved.body as Settings).inventory.suggestions["color"]).toEqual(["Black", "White"]);
    expect((saved.body as Settings).inventory.suggestions["ram"]).toEqual(kept.ram);
    expect(stored.rows).toEqual([]);
    expect((await listsFor(cookie)).color).toEqual(["Black", "White", "Zq Stray"]);
  });

  it("writes no audit entry and changes no version when the lists are read", async () => {
    const { cookie } = await owner();
    await keep(cookie);
    await insertVariant(await insertModel(), { color: "Zq Quiet" });
    const count = async (): Promise<unknown> =>
      (await pool.query("select count(*)::int as n from audit_log")).rows[0];
    const before = { audit: await count(), version: (await read(cookie)).version };

    await listsFor(cookie);
    await listsFor(cookie);

    expect({ audit: await count(), version: (await read(cookie)).version }).toEqual(before);
  });
});
