import type { Response } from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { applyMigrations } from "../../src/platform/db/migrate.js";
import { EXPORT_MAX_ROWS } from "../../src/platform/http/export.tokens.js";
import { startApp } from "../support/app.js";
import type { TestApp } from "../support/app.js";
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
import { openPool } from "../support/platform.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";
import { insertEnrolledOwner, PASSWORD } from "../support/users.js";

// The CSV export of the customer list (API-CUS-07; SRS FR-CUS-002, FR-RPT-002, 003; C-29;
// document 08 §7 "Exports as built"; document 09 §3, §4; TC-CUS-08). Everyone who sells reads the
// list on screen, and nobody but a holder of `cost.view` takes it away as a file. The file holds
// every matching customer, so these tests have a database of their own: its customer table starts
// empty and the counts are exact. Every name, mobile, address and email here is invented.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);

const pool = openPool({ max: 4, connectionString: own.appUrl });
// 04:00 UTC is 10:00 in the shop, on 3 December.
const clock = movableClock("2026-12-03T04:00:00.000Z");
const hasher = fakeHasher();
const env = { DATABASE_URL: own.appUrl, DATABASE_POOL_MAX: "6" };
const server = await startApp({
  env,
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, hasher],
  ],
});

const CUSTOMERS = "/api/v1/customers";
const EXPORT = `${CUSTOMERS}/export`;
const STEP_UP = "/api/v1/auth/step-up";
const STEP_MS = 30_000;
const BOM = "﻿";
const HEADER = "Customer,Mobile,Address,Status\r\n";

type Signed = { readonly id: string; readonly cookie: string };

/** A new Owner, signed in; by default one who has just entered the password again. */
const owner = async (hasReentered = true, on: TestApp = server): Promise<Signed> => {
  const created = await insertEnrolledOwner(pool);
  const ip = newAddress();
  // A later code for each sign-in: all Owners here share one clock.
  clock.advance(STEP_MS);
  const pendingToken = await pendingTokenOf(on, { login: created.login, password: PASSWORD, ip });
  const code = codeFor(created.secret, clock.now());
  const cookie = cookieOf(await verifyCode(on, { pendingToken, code, ip }));
  if (hasReentered) {
    await on.http().post(STEP_UP).set("Cookie", cookie).send({ password: PASSWORD });
  }
  return { id: created.id, cookie };
};

/** A signed-in staff user with the given permissions, who has not entered the password again. */
const staff = async (permissions: readonly string[]): Promise<Signed> => {
  const id = newId();
  const login = `staff.${id.slice(-12)}`;
  await insertRow(
    "users",
    {
      id,
      name: "A Staff User",
      login,
      password_hash: await hasher.hash(PASSWORD),
      role: "staff",
      must_change_password: false,
    },
    pool,
  );
  for (const permission of permissions) {
    await insertRow("user_permissions", { user_id: id, permission }, pool);
  }
  return { id, cookie: cookieOf(await signIn(server, { login, password: PASSWORD })) };
};

/** Everything a staff account can be given, but the one permission that opens an export. */
const ALL_BUT_COST_VIEW = [
  "sales.create",
  "purchase.create",
  "catalog.manage",
  "inventory.adjust",
  "sales.refund",
  "reports.view",
  "settings.manage",
  "users.manage",
];

let serial = 0;
/** A word no other test of this file uses: each test finds its own customers by it. */
const newTag = (): string => {
  serial += 1;
  return `Zqtag${String(serial)}x`;
};

let mobiles = 0;
/** An invented mobile no other customer of this database has. */
const newMobile = (): string => {
  mobiles += 1;
  return `017${String(mobiles).padStart(8, "0")}`;
};

type Seed = Readonly<Record<string, unknown>>;
type Stored = { readonly id: string; readonly name: string; readonly phone: string };

/** A customer written straight into the table; its address holds the tag. */
const customer = async (tag: string, name: string, change: Seed = {}): Promise<Stored> => {
  const row = { id: newId(), name, phone: newMobile() };
  await insertRow(
    "customers",
    { ...row, code: `CUS-T${row.id.slice(-12)}`, address: `${tag} Lane`, ...change },
    pool,
  );
  return row;
};

type Download = { readonly on?: TestApp; readonly site?: string | null };

/** Asks for the file as the application's own page does, and reads it as bytes. */
const download = (
  cookie: string,
  query: Record<string, string> = {},
  { on = server, site = "same-origin" }: Download = {},
): Promise<Response> => {
  const request = on.http().get(EXPORT).query(query).set("Cookie", cookie);
  return (site === null ? request : request.set("Sec-Fetch-Site", site)).responseType("blob");
};

const textOf = (response: Response): string => (response.body as Buffer).toString("utf8");
const problemOf = (response: Response): unknown => JSON.parse(textOf(response)) as unknown;

/** The data lines of a file, without the header and the empty end. */
const linesOf = (response: Response): string[] => textOf(response).split("\r\n").slice(1, -1);

type Recorded = { entity_type: string; reference: string; after: unknown };

/** The `customer.export` entries this user caused, oldest first. */
const exportsBy = async (userId: string): Promise<Recorded[]> =>
  (
    await pool.query<Recorded>(
      "select entity_type, reference, after from audit_log where action = 'customer.export' and actor_id = $1 order by occurred_at, id",
      [userId],
    )
  ).rows;

describe("GET /customers/export: the CSV file (API-CUS-07)", () => {
  it("sends the matching customers as a file, by name, and records the export", async () => {
    const tag = newTag();
    const exporter = await owner();
    const charlie = await customer(tag, "Charlie Khan");
    const alpha = await customer(tag, "alpha Rahman");
    const bravo = await customer(tag, "Bravo Islam", { is_active: false });
    await customer(newTag(), "Another Customer");

    const response = await download(exporter.cookie, { q: tag });

    expect(response.status).toBe(200);
    // The file begins with the three bytes a spreadsheet reads as "this is UTF-8".
    expect([...(response.body as Buffer).subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(textOf(response)).toBe(
      `${BOM}${HEADER}` +
        `alpha Rahman,${alpha.phone},${tag} Lane,Active\r\n` +
        `Bravo Islam,${bravo.phone},${tag} Lane,Inactive\r\n` +
        `Charlie Khan,${charlie.phone},${tag} Lane,Active\r\n`,
    );
    expect(response.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(response.headers["content-disposition"]).toBe(
      'attachment; filename="customers-2026-12-03.csv"',
    );
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(await exportsBy(exporter.id)).toEqual([
      { entity_type: "customer", reference: "", after: { filters: { q: tag }, rows: 3 } },
    ]);
  });

  it("writes a mobile as it is stored, with its leading 0", async () => {
    const tag = newTag();
    const stored = await customer(tag, "Zero Keeper");

    const [line] = linesOf(await download((await owner()).cookie, { q: tag }));

    expect(stored.phone).toMatch(/^01\d{9}$/);
    expect(line?.split(",")[1]).toBe(stored.phone);
  });

  it("applies the status, the search and the order asked for, and records them", async () => {
    const tag = newTag();
    const exporter = await owner();
    await customer(tag, "Kept Alpha");
    await customer(tag, "Kept Bravo");
    await customer(tag, "Kept Gone", { is_active: false });
    await customer(tag, "Other Name");
    const filters = { q: "KEPT", status: "active", sort: "-name" };

    const response = await download(exporter.cookie, filters);
    const inactive = await download(exporter.cookie, { q: tag, status: "inactive" });

    expect(linesOf(response).map((line) => line.split(",")[0])).toEqual([
      "Kept Bravo",
      "Kept Alpha",
    ]);
    expect(linesOf(inactive).map((line) => line.split(","))).toEqual([
      ["Kept Gone", expect.any(String), `${tag} Lane`, "Inactive"],
    ]);
    expect((await exportsBy(exporter.id)).map((entry) => entry.after)).toEqual([
      { filters, rows: 2 },
      { filters: { q: tag, status: "inactive" }, rows: 1 },
    ]);
  });

  it("orders by code when asked, in either direction", async () => {
    const tag = newTag();
    const exporter = await owner();
    await customer(tag, "Zulu", { code: "CUS-000902" });
    await customer(tag, "Alpha", { code: "CUS-1000901" });
    await customer(tag, "Mike", { code: "CUS-000903" });
    const names = async (sort: string): Promise<(string | undefined)[]> =>
      linesOf(await download(exporter.cookie, { q: tag, sort })).map((line) => line.split(",")[0]);

    expect(await names("code")).toEqual(["Zulu", "Mike", "Alpha"]);
    expect(await names("-code")).toEqual(["Alpha", "Mike", "Zulu"]);
  });

  it("has every customer of one name, each once", async () => {
    const tag = newTag();
    const stored = [
      await customer(tag, "Same Name"),
      await customer(tag, "Same Name"),
      await customer(tag, "same name"),
    ];

    const lines = linesOf(await download((await owner()).cookie, { q: tag }));

    expect(lines).toHaveLength(3);
    expect(lines.map((line) => line.split(",")[1]).sort()).toEqual(
      stored.map((one) => one.phone).sort(),
    );
  });

  it("finds a mobile typed with the country code, as the list does", async () => {
    const tag = newTag();
    const stored = await customer(tag, "By Mobile");
    await customer(tag, "Not This One");

    const response = await download((await owner()).cookie, { q: `+88${stored.phone}` });

    expect(linesOf(response)).toEqual([`By Mobile,${stored.phone},${tag} Lane,Active`]);
  });

  it("holds only the four columns: no code, email or notes", async () => {
    const tag = newTag();
    await customer(tag, "Quiet Customer", {
      code: "CUS-000777",
      email: "hidden.person@shop.example",
      notes: "hidden note",
    });

    const text = textOf(await download((await owner()).cookie, { q: tag }));

    expect(text.split("\r\n")[0]).toBe(`${BOM}Customer,Mobile,Address,Status`);
    expect(text).not.toContain("CUS-000777");
    expect(text).not.toContain("hidden");
    expect(text).not.toContain("shop.example");
  });

  it("keeps a Bangla name as it was typed", async () => {
    const tag = newTag();
    const stored = await customer(tag, "জেডকিউ ক্রেতা");

    const response = await download((await owner()).cookie, { q: tag });

    expect(linesOf(response)).toEqual([`জেডকিউ ক্রেতা,${stored.phone},${tag} Lane,Active`]);
  });

  it("escapes a formula, and quotes commas, quotes and line breaks (T-15)", async () => {
    const tag = newTag();
    const formula = await customer(tag, "=cmd|' /C calc'!A0");
    const plus = await customer(tag, "+Plus Khan");
    const minus = await customer(tag, "-Minus Khan");
    const at = await customer(tag, "@At Khan");
    const quoted = await customer(tag, "Quoted Khan", {
      address: `12 "Old" ${tag} Lane, Dhaka\nNear the market`,
    });

    const text = textOf(await download((await owner()).cookie, { q: tag }));

    expect(text).toBe(
      `${BOM}${HEADER}` +
        `'+Plus Khan,${plus.phone},${tag} Lane,Active\r\n` +
        `'-Minus Khan,${minus.phone},${tag} Lane,Active\r\n` +
        `'=cmd|' /C calc'!A0,${formula.phone},${tag} Lane,Active\r\n` +
        `'@At Khan,${at.phone},${tag} Lane,Active\r\n` +
        `Quoted Khan,${quoted.phone},"12 ""Old"" ${tag} Lane, Dhaka\nNear the market",Active\r\n`,
    );
  });

  it("sends only the header when nothing matches, and still records the export", async () => {
    const tag = newTag();
    const exporter = await owner();

    const response = await download(exporter.cookie, { q: tag });

    expect(response.status).toBe(200);
    expect(textOf(response)).toBe(`${BOM}${HEADER}`);
    expect((await exportsBy(exporter.id))[0]?.after).toEqual({ filters: { q: tag }, rows: 0 });
  });

  it("records no filters when none were given, and leaves an empty search out", async () => {
    const exporter = await owner();

    await download(exporter.cookie);
    await download(exporter.cookie, { q: "" });

    const entries = await exportsBy(exporter.id);
    expect(entries.map((entry) => (entry.after as { filters: unknown }).filters)).toEqual([{}, {}]);
  });

  it("sends 2,500 customers complete and in order, read in several batches", async () => {
    await pool.query(
      `insert into customers (id, code, name, phone, address)
       select gen_random_uuid(), 'CUS-B' || n, 'Bulk ' || lpad(n::text, 5, '0'),
              '019' || lpad(n::text, 8, '0'), 'Zqbulk Lane'
         from generate_series(1, 2500) as n`,
    );

    const response = await download((await owner()).cookie, { q: "Zqbulk" });

    const lines = linesOf(response);
    expect(lines).toHaveLength(2500);
    expect(lines.map((line) => line.split(",")[0])).toEqual(
      Array.from({ length: 2500 }, (_, index) => `Bulk ${String(index + 1).padStart(5, "0")}`),
    );
    expect(lines[2499]).toBe("Bulk 02500,01900002500,Zqbulk Lane,Active");
  });
});

describe("GET /customers/export: a redacted customer (FR-CUS-005)", () => {
  const REDACTED = {
    address: "",
    is_active: false,
    redacted_at: new Date("2026-11-01T06:00:00.000Z"),
    redaction_reason: "Zqreason asked by phone",
  };

  it("is in the file as Redacted, with nothing where the address was", async () => {
    const tag = newTag();
    const kept = await customer(tag, `Alpha ${tag}`);
    const redacted = await customer(tag, `Bravo ${tag}`, REDACTED);
    const off = await customer(tag, `Charlie ${tag}`, { is_active: false });

    const response = await download((await owner()).cookie, { q: tag, sort: "name" });

    expect(linesOf(response)).toEqual([
      `Alpha ${tag},${kept.phone},${tag} Lane,Active`,
      `Bravo ${tag},${redacted.phone},,Redacted`,
      `Charlie ${tag},${off.phone},${tag} Lane,Inactive`,
    ]);
  });

  it("never holds the reason of the redaction", async () => {
    const tag = newTag();
    await customer(tag, `Gone ${tag}`, REDACTED);

    const text = textOf(await download((await owner()).cookie, { q: tag }));

    expect(text).toContain(`Gone ${tag}`);
    expect(text).not.toContain("Zqreason");
  });

  it("goes with the inactive customers of the status filter", async () => {
    const tag = newTag();
    const exporter = await owner();
    await customer(tag, `Gone ${tag}`, REDACTED);
    await customer(tag, `Here ${tag}`);

    const active = await download(exporter.cookie, { q: tag, status: "active" });
    const inactive = await download(exporter.cookie, { q: tag, status: "inactive" });

    expect(linesOf(active).map((line) => line.split(",")[0])).toEqual([`Here ${tag}`]);
    expect(linesOf(inactive).map((line) => line.split(",")[3])).toEqual(["Redacted"]);
  });
});

describe("GET /customers/export: who may take the file (TC-CUS-08, C-29)", () => {
  it("needs a session", async () => {
    const response = await download("");

    expect(response.status).toBe(401);
  });

  it.each([
    ["a seller, who reads the list on screen", ["sales.create"]],
    ["staff with purchase entry", ["sales.create", "purchase.create"]],
    ["staff with every permission but cost.view", ALL_BUT_COST_VIEW],
  ])("refuses %s, also after the password was entered again", async (_who, permissions) => {
    const tag = newTag();
    const user = await staff(permissions);
    await customer(tag, `Listed ${tag}`);
    await server.http().post(STEP_UP).set("Cookie", user.cookie).send({ password: PASSWORD });

    const list = await server.http().get(CUSTOMERS).query({ q: tag }).set("Cookie", user.cookie);
    const response = await download(user.cookie, { q: tag });

    expect(list.status).toBe(200);
    expect(response.status).toBe(403);
    expect(problemOf(response)).toMatchObject({ code: "FORBIDDEN" });
    expect(response.headers["content-disposition"]).toBeUndefined();
    expect(textOf(response)).not.toContain(`Listed ${tag}`);
    expect(await exportsBy(user.id)).toEqual([]);
  });

  it("refuses an Owner who has not entered the password again, and records nothing", async () => {
    const exporter = await owner(false);

    const response = await download(exporter.cookie);

    expect([response.status, response.headers["content-type"]]).toEqual([
      403,
      "application/problem+json; charset=utf-8",
    ]);
    expect(problemOf(response)).toMatchObject({ code: "STEP_UP_REQUIRED" });
    expect(await exportsBy(exporter.id)).toEqual([]);
  });

  it("asks a holder of cost.view for the password again, and then sends the file", async () => {
    const tag = newTag();
    const viewer = await staff(["sales.create", "cost.view"]);
    await customer(tag, "For The Viewer");

    const before = await download(viewer.cookie, { q: tag });
    await server.http().post(STEP_UP).set("Cookie", viewer.cookie).send({ password: PASSWORD });
    const after = await download(viewer.cookie, { q: tag });

    expect(problemOf(before)).toMatchObject({ code: "STEP_UP_REQUIRED" });
    expect(after.status).toBe(200);
    expect(linesOf(after)).toHaveLength(1);
    expect(await exportsBy(viewer.id)).toHaveLength(1);
  });

  it("asks for the password again once ten minutes have passed", async () => {
    const exporter = await owner();
    clock.advance(10 * 60_000);

    const response = await download(exporter.cookie);

    expect(problemOf(response)).toMatchObject({ code: "STEP_UP_REQUIRED" });
    expect(await exportsBy(exporter.id)).toEqual([]);
  });

  it.each([
    ["no Sec-Fetch-Site header", null],
    ["a request from another site", "cross-site"],
    ["a request from a sister site", "same-site"],
  ])("refuses %s, and records nothing", async (_name, site) => {
    const exporter = await owner();

    const response = await download(exporter.cookie, {}, { site });

    expect(response.status).toBe(403);
    expect(problemOf(response)).toMatchObject({ code: "FORBIDDEN" });
    expect(await exportsBy(exporter.id)).toEqual([]);
  });

  it.each([
    ["a page", { page: "2" }],
    ["a page size", { pageSize: "10" }],
    ["a status that is none", { status: "redacted" }],
    ["a sort by mobile", { sort: "phone" }],
    ["a filter it does not know", { includeInactive: "true" }],
  ])("answers 422 for %s, and records nothing", async (_case, query) => {
    const exporter = await owner();

    const response = await download(exporter.cookie, query);

    expect(response.status).toBe(422);
    expect(await exportsBy(exporter.id)).toEqual([]);
  });

  it("is not read as a customer's ID, and reading the list records no export", async () => {
    const exporter = await owner();

    const file = await download(exporter.cookie, { q: newTag() });
    const list = await server.http().get(CUSTOMERS).set("Cookie", exporter.cookie);
    const one = await server.http().get(`${CUSTOMERS}/${newId()}`).set("Cookie", exporter.cookie);

    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect([list.status, one.status]).toEqual([200, 404]);
    expect(await exportsBy(exporter.id)).toHaveLength(1);
  });
});

describe("GET /customers/export: the limits (document 09 §4, SRS FR-RPT-002)", () => {
  it("allows ten exports in ten minutes to one user, and refuses the eleventh", async () => {
    const tag = newTag();
    const busy = await owner();
    const other = await owner();
    for (let sent = 1; sent <= 10; sent += 1) {
      expect((await download(busy.cookie, { q: tag })).status, String(sent)).toBe(200);
    }

    const eleventh = await download(busy.cookie, { q: tag });

    expect(eleventh.status).toBe(429);
    expect(problemOf(eleventh)).toMatchObject({ code: "RATE_LIMITED" });
    expect(await exportsBy(busy.id)).toHaveLength(10);
    expect((await download(other.cookie, { q: tag })).status).toBe(200);
    // The limit is on exports: the same user still reads the list.
    expect((await server.http().get(CUSTOMERS).set("Cookie", busy.cookie)).status).toBe(200);
  });

  it("counts the exports of customers and of suppliers together", async () => {
    const tag = newTag();
    const busy = await owner();
    const supplierFile = (): Promise<Response> =>
      server
        .http()
        .get("/api/v1/suppliers/export")
        .query({ q: tag })
        .set("Cookie", busy.cookie)
        .set("Sec-Fetch-Site", "same-origin")
        .responseType("blob");
    for (let sent = 1; sent <= 5; sent += 1) {
      expect((await download(busy.cookie, { q: tag })).status, `customer ${String(sent)}`).toBe(
        200,
      );
      expect((await supplierFile()).status, `supplier ${String(sent)}`).toBe(200);
    }

    expect((await download(busy.cookie, { q: tag })).status).toBe(429);
    expect((await supplierFile()).status).toBe(429);
  });

  it("refuses more rows than the limit before sending anything, and never cuts short", async () => {
    const small = await startApp({
      env,
      overrides: [
        [CLOCK, clock],
        [PASSWORD_HASHER, hasher],
        [EXPORT_MAX_ROWS, 5],
      ],
    });
    const exporter = await owner(true, small);
    const [atTheLimit, over] = [newTag(), newTag()];
    for (let row = 1; row <= 5; row += 1) {
      await customer(atTheLimit, `Limit ${atTheLimit} ${String(row)}`);
    }
    for (let row = 1; row <= 6; row += 1) {
      await customer(over, `Over ${over} ${String(row)}`);
    }

    const allowed = await download(exporter.cookie, { q: atTheLimit }, { on: small });
    const refused = await download(exporter.cookie, { q: over }, { on: small });

    expect(allowed.status).toBe(200);
    expect(linesOf(allowed)).toHaveLength(5);
    expect([refused.status, refused.headers["content-type"]]).toEqual([
      422,
      "application/problem+json; charset=utf-8",
    ]);
    expect(problemOf(refused)).toMatchObject({ code: "EXPORT_TOO_LARGE" });
    expect(refused.headers["content-disposition"]).toBeUndefined();
    expect(await exportsBy(exporter.id)).toHaveLength(1);
  });
});
