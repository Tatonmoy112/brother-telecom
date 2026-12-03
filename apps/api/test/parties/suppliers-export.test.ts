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

// The CSV export of the supplier list (API-SUP-09; SRS FR-SUP-002, FR-RPT-002, 003; document 08
// §7 "Exports as built"; document 09 §3, §4; TC-SUP-05). The file holds every matching supplier,
// so these tests have a database of their own: its supplier table starts empty and the counts are
// exact. Every name, mobile and address here is invented.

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

const SUPPLIERS = "/api/v1/suppliers";
const EXPORT = `${SUPPLIERS}/export`;
const STEP_UP = "/api/v1/auth/step-up";
const STEP_MS = 30_000;
const BOM = "﻿";
const HEADER = "Supplier,Mobile,Address,Status\r\n";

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

let serial = 0;
/** A word no other test of this file uses: each test finds its own suppliers by it. */
const newTag = (): string => {
  serial += 1;
  return `Zqtag${String(serial)}x`;
};

let mobiles = 0;
/** An invented mobile no other supplier of this database has. */
const newMobile = (): string => {
  mobiles += 1;
  return `017${String(mobiles).padStart(8, "0")}`;
};

type Seed = Readonly<Record<string, unknown>>;
type Stored = { readonly id: string; readonly name: string; readonly phone: string };

/** A supplier written straight into the table; its address holds the tag. */
const supplier = async (tag: string, name: string, change: Seed = {}): Promise<Stored> => {
  const row = { id: newId(), name, phone: newMobile() };
  await insertRow(
    "suppliers",
    { ...row, code: `SUP-T${row.id.slice(-12)}`, address: `${tag} Road`, ...change },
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

/** The `supplier.export` entries this user caused, oldest first. */
const exportsBy = async (userId: string): Promise<Recorded[]> =>
  (
    await pool.query<Recorded>(
      "select entity_type, reference, after from audit_log where action = 'supplier.export' and actor_id = $1 order by occurred_at, id",
      [userId],
    )
  ).rows;

describe("GET /suppliers/export: the CSV file (API-SUP-09)", () => {
  it("sends the matching suppliers as a file, by name, and records the export", async () => {
    const tag = newTag();
    const exporter = await owner();
    const charlie = await supplier(tag, "Charlie Traders");
    const alpha = await supplier(tag, "alpha Telecom");
    const bravo = await supplier(tag, "Bravo Mobile", { is_active: false });
    await supplier(newTag(), "Another Supplier");

    const response = await download(exporter.cookie, { q: tag });

    expect(response.status).toBe(200);
    // The file begins with the three bytes a spreadsheet reads as "this is UTF-8".
    expect([...(response.body as Buffer).subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(textOf(response)).toBe(
      `${BOM}${HEADER}` +
        `alpha Telecom,${alpha.phone},${tag} Road,Active\r\n` +
        `Bravo Mobile,${bravo.phone},${tag} Road,Inactive\r\n` +
        `Charlie Traders,${charlie.phone},${tag} Road,Active\r\n`,
    );
    expect(response.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(response.headers["content-disposition"]).toBe(
      'attachment; filename="suppliers-2026-12-03.csv"',
    );
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(await exportsBy(exporter.id)).toEqual([
      { entity_type: "supplier", reference: "", after: { filters: { q: tag }, rows: 3 } },
    ]);
  });

  it("writes a mobile as it is stored, with its leading 0", async () => {
    const tag = newTag();
    const stored = await supplier(tag, "Zero Keeper");

    const [line] = linesOf(await download((await owner()).cookie, { q: tag }));

    expect(stored.phone).toMatch(/^01\d{9}$/);
    expect(line?.split(",")[1]).toBe(stored.phone);
  });

  it("applies the status, the search and the order asked for, and records them", async () => {
    const tag = newTag();
    const exporter = await owner();
    await supplier(tag, "Kept Alpha");
    await supplier(tag, "Kept Bravo");
    await supplier(tag, "Kept Gone", { is_active: false });
    await supplier(tag, "Other Name");
    const filters = { q: "KEPT", status: "active", sort: "-name" };

    const response = await download(exporter.cookie, filters);
    const inactive = await download(exporter.cookie, { q: tag, status: "inactive" });

    expect(linesOf(response).map((line) => line.split(",")[0])).toEqual([
      "Kept Bravo",
      "Kept Alpha",
    ]);
    expect(linesOf(inactive).map((line) => line.split(","))).toEqual([
      ["Kept Gone", expect.any(String), `${tag} Road`, "Inactive"],
    ]);
    expect((await exportsBy(exporter.id)).map((entry) => entry.after)).toEqual([
      { filters, rows: 2 },
      { filters: { q: tag, status: "inactive" }, rows: 1 },
    ]);
  });

  it("orders by code when asked, in either direction", async () => {
    const tag = newTag();
    const exporter = await owner();
    await supplier(tag, "Zulu", { code: "SUP-000902" });
    await supplier(tag, "Alpha", { code: "SUP-1000901" });
    await supplier(tag, "Mike", { code: "SUP-000903" });
    const names = async (sort: string): Promise<(string | undefined)[]> =>
      linesOf(await download(exporter.cookie, { q: tag, sort })).map((line) => line.split(",")[0]);

    expect(await names("code")).toEqual(["Zulu", "Mike", "Alpha"]);
    expect(await names("-code")).toEqual(["Alpha", "Mike", "Zulu"]);
  });

  it("finds a mobile typed with the country code, as the list does", async () => {
    const tag = newTag();
    const stored = await supplier(tag, "By Mobile");
    await supplier(tag, "Not This One");

    const response = await download((await owner()).cookie, { q: `+88${stored.phone}` });

    expect(linesOf(response)).toEqual([`By Mobile,${stored.phone},${tag} Road,Active`]);
  });

  it("holds only the four columns: no code, contact person or notes", async () => {
    const tag = newTag();
    await supplier(tag, "Quiet Supplier", {
      code: "SUP-000777",
      contact_person: "Mr Hidden",
      notes: "hidden note",
    });

    const text = textOf(await download((await owner()).cookie, { q: tag }));

    expect(text.split("\r\n")[0]).toBe(`${BOM}Supplier,Mobile,Address,Status`);
    expect(text).not.toContain("SUP-000777");
    expect(text).not.toContain("Hidden");
    expect(text).not.toContain("hidden");
  });

  it("keeps a Bangla name as it was typed", async () => {
    const tag = newTag();
    const stored = await supplier(tag, "জেডকিউ ট্রেডার্স");

    const response = await download((await owner()).cookie, { q: tag });

    expect(linesOf(response)).toEqual([`জেডকিউ ট্রেডার্স,${stored.phone},${tag} Road,Active`]);
  });

  it("escapes a formula, and quotes commas, quotes and line breaks (T-15)", async () => {
    const tag = newTag();
    const formula = await supplier(tag, "=cmd|' /C calc'!A0");
    const plus = await supplier(tag, "+Plus Traders");
    const minus = await supplier(tag, "-Minus Traders");
    const at = await supplier(tag, "@At Traders");
    const quoted = await supplier(tag, "Quoted Traders", {
      address: `12 "Old" ${tag} Road, Dhaka\nNear the market`,
    });

    const text = textOf(await download((await owner()).cookie, { q: tag }));

    expect(text).toBe(
      `${BOM}${HEADER}` +
        `'+Plus Traders,${plus.phone},${tag} Road,Active\r\n` +
        `'-Minus Traders,${minus.phone},${tag} Road,Active\r\n` +
        `'=cmd|' /C calc'!A0,${formula.phone},${tag} Road,Active\r\n` +
        `'@At Traders,${at.phone},${tag} Road,Active\r\n` +
        `Quoted Traders,${quoted.phone},"12 ""Old"" ${tag} Road, Dhaka\nNear the market",Active\r\n`,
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

  it("sends 2,500 suppliers complete and in order, read in several batches", async () => {
    await pool.query(
      `insert into suppliers (id, code, name, phone, address)
       select gen_random_uuid(), 'SUP-B' || n, 'Bulk ' || lpad(n::text, 5, '0'),
              '019' || lpad(n::text, 8, '0'), 'Zqbulk Road'
         from generate_series(1, 2500) as n`,
    );

    const response = await download((await owner()).cookie, { q: "Zqbulk" });

    const lines = linesOf(response);
    expect(lines).toHaveLength(2500);
    expect(lines.map((line) => line.split(",")[0])).toEqual(
      Array.from({ length: 2500 }, (_, index) => `Bulk ${String(index + 1).padStart(5, "0")}`),
    );
    expect(lines[2499]).toBe("Bulk 02500,01900002500,Zqbulk Road,Active");
  });
});

describe("GET /suppliers/export: who may take the file (TC-SUP-05)", () => {
  it("needs a session", async () => {
    const response = await download("");

    expect(response.status).toBe(401);
  });

  it.each([
    ["a seller", ["sales.create"]],
    ["staff with purchase entry", ["sales.create", "purchase.create"]],
    ["one who may edit suppliers but not see costs", ["sales.create", "catalog.manage"]],
  ])("refuses %s, also after the password was entered again", async (_who, permissions) => {
    const user = await staff(permissions);
    await server.http().post(STEP_UP).set("Cookie", user.cookie).send({ password: PASSWORD });

    const response = await download(user.cookie);

    expect(response.status).toBe(403);
    expect(problemOf(response)).toMatchObject({ code: "FORBIDDEN" });
    expect(response.headers["content-disposition"]).toBeUndefined();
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
    await supplier(tag, "For The Viewer");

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
    ["a status that is none", { status: "all" }],
    ["a sort by mobile", { sort: "phone" }],
    ["a filter it does not know", { includeInactive: "true" }],
  ])("answers 422 for %s, and records nothing", async (_case, query) => {
    const exporter = await owner();

    const response = await download(exporter.cookie, query);

    expect(response.status).toBe(422);
    expect(await exportsBy(exporter.id)).toEqual([]);
  });

  it("is not read as a supplier's ID, and reading the list records no export", async () => {
    const exporter = await owner();

    const file = await download(exporter.cookie, { q: newTag() });
    const list = await server.http().get(SUPPLIERS).set("Cookie", exporter.cookie);
    const one = await server.http().get(`${SUPPLIERS}/${newId()}`).set("Cookie", exporter.cookie);

    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect([list.status, one.status]).toEqual([200, 404]);
    expect(await exportsBy(exporter.id)).toHaveLength(1);
  });
});

describe("GET /suppliers/export: the limits (document 09 §4, SRS FR-RPT-002)", () => {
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
    expect((await server.http().get(SUPPLIERS).set("Cookie", busy.cookie)).status).toBe(200);
  });

  it("counts the exports of every list together", async () => {
    const tag = newTag();
    const busy = await owner();
    const auditFile = (): Promise<Response> =>
      server
        .http()
        .get("/api/v1/audit/export")
        .query({ action: "seed.nothing" })
        .set("Cookie", busy.cookie)
        .set("Sec-Fetch-Site", "same-origin")
        .responseType("blob");
    for (let sent = 1; sent <= 5; sent += 1) {
      expect((await download(busy.cookie, { q: tag })).status, `supplier ${String(sent)}`).toBe(
        200,
      );
      expect((await auditFile()).status, `audit ${String(sent)}`).toBe(200);
    }

    expect((await download(busy.cookie, { q: tag })).status).toBe(429);
    expect((await auditFile()).status).toBe(429);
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
      await supplier(atTheLimit, `Limit ${atTheLimit} ${String(row)}`);
    }
    for (let row = 1; row <= 6; row += 1) {
      await supplier(over, `Over ${over} ${String(row)}`);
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
