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
import { codeOf, insertEnrolledOwner, PASSWORD } from "../support/users.js";

// The audit history and its export (SRS FR-AUD-004; document 07 API-AUD-01 to 03; document 09 §4,
// §5 and §7; TC-AUD-04). The history is shop-wide, so these tests have a database of their own.
//
// In that database the trigger that stamps an entry with the database's clock is switched off,
// so a test can place entries at chosen moments, such as either side of midnight in the shop.
// Nothing else is changed: the entries the application writes still get the time of writing.

const own = await createPreparedDatabase();
await applyMigrations(own.migratorUrl, MIGRATIONS_FOLDER);
afterAll(own.drop);
{
  const owner = openPool({ max: 1, connectionString: own.migratorUrl });
  await owner.query("alter table audit_log disable trigger audit_log_set_time");
}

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

const AUDIT = "/api/v1/audit";
const EXPORT = `${AUDIT}/export`;
const STEP_MS = 30_000;
const BOM = "﻿";
const HEADER = "Date and time,Action,Reference,User,Reason\r\n";

type Signed = { readonly id: string; readonly login: string; readonly cookie: string };

/** A new Owner, signed in; by default one who has just entered the password again. */
const owner = async (hasReentered = true, on: TestApp = server): Promise<Signed> => {
  const created = await insertEnrolledOwner(pool, { name: `Owner ${newId().slice(-6)}` });
  const ip = newAddress();
  // A later code for each sign-in: all Owners here share one clock.
  clock.advance(STEP_MS);
  const pendingToken = await pendingTokenOf(on, { login: created.login, password: PASSWORD, ip });
  const code = codeFor(created.secret, clock.now());
  const cookie = cookieOf(await verifyCode(on, { pendingToken, code, ip }));
  if (hasReentered) {
    await on.http().post("/api/v1/auth/step-up").set("Cookie", cookie).send({ password: PASSWORD });
  }
  return { id: created.id, login: created.login, cookie };
};

/** A signed-in seller, who may not read the history. */
const staff = async (): Promise<Signed> => {
  const id = newId();
  const login = `staff.${id.slice(-12)}`;
  await insertRow(
    "users",
    {
      id,
      name: "A Seller",
      login,
      password_hash: await hasher.hash(PASSWORD),
      role: "staff",
      must_change_password: false,
    },
    pool,
  );
  await insertRow("user_permissions", { user_id: id, permission: "sales.create" }, pool);
  return { id, login, cookie: cookieOf(await signIn(server, { login, password: PASSWORD })) };
};

let serial = 0;
/** An action no other test uses: each test finds its own entries by it. */
const newAction = (): string => {
  serial += 1;
  return `seed.case${String(serial)}x`;
};

type Seed = Readonly<Record<string, unknown>>;

/** Writes one entry straight into the table and gives its ID. */
const entry = async (action: string, at: string, change: Seed = {}): Promise<string> => {
  const id = newId();
  await insertRow(
    "audit_log",
    {
      id,
      occurred_at: at,
      actor_id: null,
      action,
      entity_type: "test",
      entity_id: null,
      reference: "",
      reason: "",
      before: null,
      after: null,
      request_id: "seeded",
      ip: null,
      ...change,
    },
    pool,
  );
  return id;
};

type Actor = { id: string; name: string; login: string };
type Item = {
  id: string;
  occurredAt: string;
  action: string;
  entityType: string;
  entityId: string | null;
  reference: string;
  reason: string;
  actor: Actor | null;
};
type Page = { items: Item[]; page: number; pageSize: number; total: number; summary: object };

const list = (cookie: string, query: Record<string, string> = {}): Promise<Response> =>
  server.http().get(AUDIT).query(query).set("Cookie", cookie);

const pageOf = async (cookie: string, query: Record<string, string>): Promise<Page> => {
  const response = await list(cookie, query);
  expect(response.status).toBe(200);
  return response.body as Page;
};

const idsOf = async (cookie: string, query: Record<string, string>): Promise<string[]> =>
  (await pageOf(cookie, query)).items.map((item) => item.id);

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

/** The `audit.export` entries this user caused, oldest first. */
const exportsBy = async (userId: string): Promise<{ after: unknown; reference: string }[]> => {
  const found = await pool.query<{ after: unknown; reference: string }>(
    "select after, reference from audit_log where action = 'audit.export' and actor_id = $1 order by occurred_at, id",
    [userId],
  );
  return found.rows;
};

const reader = await owner();

describe("GET /audit: the list (API-AUD-01)", () => {
  it("lists the entries newest first, with who did each", async () => {
    const action = newAction();
    const old = await entry(action, "2025-01-10T04:00:00.000Z", { reference: "BT-1001" });
    const byOwner = await entry(action, "2025-01-10T05:00:00.000Z", {
      actor_id: reader.id,
      entity_id: reader.id,
      entity_type: "user",
      reference: reader.login,
      reason: "asked by the owner",
      before: { name: "Old" },
      after: { name: "New" },
      ip: "10.1.2.3",
    });
    const newest = await entry(action, "2025-01-10T06:00:00.000Z");

    const page = await pageOf(reader.cookie, { action });

    expect(page.items.map((item) => item.id)).toEqual([newest, byOwner, old]);
    expect(page).toMatchObject({ page: 1, pageSize: 25, total: 3, summary: {} });
    expect(page.items[1]).toEqual({
      id: byOwner,
      occurredAt: "2025-01-10T05:00:00.000Z",
      action,
      entityType: "user",
      entityId: reader.id,
      reference: reader.login,
      reason: "asked by the owner",
      actor: {
        id: reader.id,
        name: expect.stringMatching(/^Owner /) as string,
        login: reader.login,
      },
    });
  });

  it("shows an entry nobody signed in wrote with no actor", async () => {
    const action = newAction();
    await entry(action, "2025-01-11T04:00:00.000Z");

    expect((await pageOf(reader.cookie, { action })).items[0]?.actor).toBeNull();
  });

  it("carries no values and no address in the list", async () => {
    const action = newAction();
    await entry(action, "2025-01-12T04:00:00.000Z", {
      before: { costMinor: "100" },
      after: { costMinor: "200" },
      ip: "10.9.9.9",
    });

    const response = await list(reader.cookie, { action });

    expect(response.text).not.toContain("costMinor");
    expect(response.text).not.toContain("10.9.9.9");
    expect(response.text).not.toContain("seeded");
  });

  it("gives the pages one after another, and the total on each", async () => {
    const action = newAction();
    const ids: string[] = [];
    for (let hour = 1; hour <= 5; hour += 1) {
      ids.push(await entry(action, `2025-01-13T0${String(hour)}:00:00.000Z`));
    }
    const newestFirst = ids.toReversed();

    const pages = await Promise.all(
      ["1", "2", "3", "4"].map((page) => pageOf(reader.cookie, { action, pageSize: "2", page })),
    );

    expect(pages.map((page) => page.items.map((item) => item.id))).toEqual([
      newestFirst.slice(0, 2),
      newestFirst.slice(2, 4),
      newestFirst.slice(4),
      [],
    ]);
    expect(pages.map((page) => page.total)).toEqual([5, 5, 5, 5]);
    expect(await pageOf(reader.cookie, { action, page: "1000" })).toMatchObject({
      items: [],
      total: 5,
    });
  });

  it("keeps entries of the same instant in one order across pages", async () => {
    const action = newAction();
    const ids = await Promise.all(
      Array.from({ length: 4 }, () => entry(action, "2025-01-14T04:00:00.000Z")),
    );

    const seen: string[] = [];
    for (const page of ["1", "2", "3", "4"]) {
      seen.push(...(await idsOf(reader.cookie, { action, pageSize: "1", page })));
    }

    expect(seen).toEqual(ids.toSorted().toReversed());
  });

  it("sorts oldest first when asked", async () => {
    const action = newAction();
    const first = await entry(action, "2025-01-15T04:00:00.000Z");
    const second = await entry(action, "2025-01-15T05:00:00.000Z");

    expect(await idsOf(reader.cookie, { action, sort: "occurredAt" })).toEqual([first, second]);
    expect(await idsOf(reader.cookie, { action, sort: "-occurredAt" })).toEqual([second, first]);
  });

  it("takes `from` and `to` as days of the shop, both included", async () => {
    const action = newAction();
    // Midnight in the shop is 18:00 UTC of the day before.
    const lastOfThe9th = await entry(action, "2025-03-09T17:59:59.999Z");
    const firstOfThe10th = await entry(action, "2025-03-09T18:00:00.000Z");
    const lastOfThe10th = await entry(action, "2025-03-10T17:59:59.999Z");
    const firstOfThe11th = await entry(action, "2025-03-10T18:00:00.000Z");
    const oldestFirst = { action, sort: "occurredAt" };

    expect(
      await idsOf(reader.cookie, { ...oldestFirst, from: "2025-03-10", to: "2025-03-10" }),
    ).toEqual([firstOfThe10th, lastOfThe10th]);
    expect(await idsOf(reader.cookie, { ...oldestFirst, from: "2025-03-10" })).toEqual([
      firstOfThe10th,
      lastOfThe10th,
      firstOfThe11th,
    ]);
    expect(await idsOf(reader.cookie, { ...oldestFirst, to: "2025-03-09" })).toEqual([
      lastOfThe9th,
    ]);
    expect(
      await idsOf(reader.cookie, { ...oldestFirst, from: "2025-03-09", to: "2025-03-11" }),
    ).toHaveLength(4);
  });

  it("filters by one action exactly", async () => {
    const action = newAction();
    const wanted = await entry(action, "2025-01-16T04:00:00.000Z");
    await entry(`${action}tra`, "2025-01-16T04:00:00.000Z");

    expect(await idsOf(reader.cookie, { action })).toEqual([wanted]);
  });

  it("filters by the user who acted; an ID nobody has gives nothing", async () => {
    const action = newAction();
    const other = await insertEnrolledOwner(pool);
    const mine = await entry(action, "2025-01-17T04:00:00.000Z", { actor_id: reader.id });
    await entry(action, "2025-01-17T05:00:00.000Z", { actor_id: other.id });
    await entry(action, "2025-01-17T06:00:00.000Z");

    expect(await idsOf(reader.cookie, { action, actorId: reader.id })).toEqual([mine]);
    expect(await pageOf(reader.cookie, { action, actorId: newId() })).toMatchObject({
      items: [],
      total: 0,
    });
  });

  it("searches the reference, the reason and the action, whatever the letter case", async () => {
    const action = newAction();
    const byReference = await entry(action, "2025-01-18T04:00:00.000Z", { reference: "BT-7781" });
    const byReason = await entry(action, "2025-01-18T05:00:00.000Z", {
      reason: "Customer changed her mind",
    });
    await entry(action, "2025-01-18T06:00:00.000Z", { reference: "BT-9000" });

    expect(await idsOf(reader.cookie, { action, q: "bt-778" })).toEqual([byReference]);
    expect(await idsOf(reader.cookie, { action, q: "CHANGED HER" })).toEqual([byReason]);
    expect(await idsOf(reader.cookie, { q: action.toUpperCase() })).toHaveLength(3);
    expect(await idsOf(reader.cookie, { action, q: "nothing like this" })).toEqual([]);
  });

  it("treats % and _ in a search as the characters they are", async () => {
    const action = newAction();
    const percent = await entry(action, "2025-01-19T04:00:00.000Z", { reference: "100% sure" });
    await entry(action, "2025-01-19T05:00:00.000Z", { reference: "1000 sure" });
    const underscore = await entry(action, "2025-01-19T06:00:00.000Z", { reference: "a_b" });
    await entry(action, "2025-01-19T07:00:00.000Z", { reference: "axb" });

    expect(await idsOf(reader.cookie, { action, q: "100%" })).toEqual([percent]);
    expect(await idsOf(reader.cookie, { action, q: "a_b" })).toEqual([underscore]);
    expect(await idsOf(reader.cookie, { action, q: "%" })).toEqual([percent]);
  });

  it("applies every filter together", async () => {
    const action = newAction();
    const match = { actor_id: reader.id, reference: "BT-5000" };
    const wanted = await entry(action, "2025-02-02T04:00:00.000Z", match);
    await entry(action, "2025-02-03T04:00:00.000Z", match);
    await entry(action, "2025-02-02T04:00:00.000Z", { ...match, actor_id: null });
    await entry(action, "2025-02-02T04:00:00.000Z", { ...match, reference: "BT-6000" });
    await entry(newAction(), "2025-02-02T04:00:00.000Z", match);

    const ids = await idsOf(reader.cookie, {
      action,
      actorId: reader.id,
      q: "5000",
      from: "2025-02-02",
      to: "2025-02-02",
    });

    expect(ids).toEqual([wanted]);
  });

  it("answers 422 for a range that ends before it begins, and for an unknown parameter", async () => {
    const backwards = await list(reader.cookie, { from: "2025-02-02", to: "2025-02-01" });
    const unknown = await list(reader.cookie, { entityType: "sale" });

    expect([backwards.status, codeOf(backwards)]).toEqual([422, "VALIDATION_FAILED"]);
    expect(unknown.status).toBe(422);
  });

  it("shows what the application itself wrote: the sign-in of the reader", async () => {
    const page = await pageOf(reader.cookie, { actorId: reader.id, action: "auth.login" });

    expect(page.total).toBe(1);
    expect(page.items[0]?.actor?.login).toBe(reader.login);
  });
});

describe("GET /audit/{id}: one entry (API-AUD-02)", () => {
  it("gives the entry with its values, its request and its address", async () => {
    const action = newAction();
    const id = await entry(action, "2025-01-20T04:00:00.000Z", {
      actor_id: reader.id,
      entity_type: "settings",
      reference: "Brother Telecom",
      reason: "new name",
      before: { name: "Old", nested: { a: 1 } },
      after: { name: "New", nested: { a: 2 } },
      request_id: "req-detail-1",
      ip: "10.1.2.3",
    });

    const response = await server.http().get(`${AUDIT}/${id}`).set("Cookie", reader.cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id,
      occurredAt: "2025-01-20T04:00:00.000Z",
      action,
      entityType: "settings",
      entityId: null,
      reference: "Brother Telecom",
      reason: "new name",
      actor: { id: reader.id, name: expect.any(String) as string, login: reader.login },
      before: { name: "Old", nested: { a: 1 } },
      after: { name: "New", nested: { a: 2 } },
      requestId: "req-detail-1",
      ip: "10.1.2.3",
    });
  });

  it("gives an entry without values, actor or address", async () => {
    const id = await entry(newAction(), "2025-01-20T05:00:00.000Z");

    const response = await server.http().get(`${AUDIT}/${id}`).set("Cookie", reader.cookie);

    expect(response.body).toMatchObject({ id, actor: null, before: null, after: null, ip: null });
  });

  it("answers 404 for an ID no entry has, and 422 for what is no ID", async () => {
    const unknown = await server.http().get(`${AUDIT}/${newId()}`).set("Cookie", reader.cookie);
    const wrong = await server.http().get(`${AUDIT}/not-an-id`).set("Cookie", reader.cookie);

    expect([unknown.status, codeOf(unknown)]).toEqual([404, "NOT_FOUND"]);
    expect(wrong.status).toBe(422);
  });
});

describe("who may read the history (TC-AUD-04)", () => {
  it("refuses all three without a session", async () => {
    const id = await entry(newAction(), "2025-01-21T04:00:00.000Z");

    const responses = await Promise.all(
      [AUDIT, `${AUDIT}/${id}`, EXPORT].map((path) =>
        server.http().get(path).set("Sec-Fetch-Site", "same-origin"),
      ),
    );

    expect(responses.map((response) => response.status)).toEqual([401, 401, 401]);
  });

  it("refuses all three to a seller", async () => {
    const seller = await staff();
    const id = await entry(newAction(), "2025-01-21T05:00:00.000Z");

    const responses = await Promise.all(
      [AUDIT, `${AUDIT}/${id}`, EXPORT].map((path) =>
        server.http().get(path).set("Cookie", seller.cookie).set("Sec-Fetch-Site", "same-origin"),
      ),
    );

    expect(responses.map((response) => [response.status, codeOf(response)])).toEqual([
      [403, "FORBIDDEN"],
      [403, "FORBIDDEN"],
      [403, "FORBIDDEN"],
    ]);
    expect(await exportsBy(seller.id)).toEqual([]);
  });

  it("writes nothing to the history when the list or an entry is read", async () => {
    const id = await entry(newAction(), "2025-01-21T06:00:00.000Z");
    const count = async (): Promise<number> =>
      (await pool.query<{ n: number }>("select count(*)::int as n from audit_log")).rows[0]?.n ?? 0;
    const before = await count();

    await list(reader.cookie);
    await server.http().get(`${AUDIT}/${id}`).set("Cookie", reader.cookie);

    expect(await count()).toBe(before);
  });
});

describe("GET /audit/export: the CSV file (API-AUD-03)", () => {
  it("sends the matching entries as a file, in the list's order, and records the export", async () => {
    const action = newAction();
    const exporter = await owner();
    await entry(action, "2025-04-01T04:05:06.000Z", { reference: "BT-1001", reason: "first" });
    await entry(action, "2025-04-01T18:30:00.000Z", {
      actor_id: exporter.id,
      reference: "BT-1002",
    });
    await entry(newAction(), "2025-04-01T05:00:00.000Z", { reference: "another action" });
    const name = (await pageOf(exporter.cookie, { action })).items[0]?.actor?.name ?? "";

    const response = await download(exporter.cookie, { action });

    expect(response.status).toBe(200);
    // The file begins with the three bytes a spreadsheet reads as "this is UTF-8".
    expect([...(response.body as Buffer).subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(textOf(response)).toBe(
      `${BOM}${HEADER}` +
        `2025-04-02 00:30:00,${action},BT-1002,${name},\r\n` +
        `2025-04-01 10:05:06,${action},BT-1001,,first\r\n`,
    );
    expect(response.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(response.headers["content-disposition"]).toBe(
      'attachment; filename="audit-history-2026-12-03.csv"',
    );
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(await exportsBy(exporter.id)).toEqual([
      { reference: "", after: { filters: { action }, rows: 2 } },
    ]);
  });

  it("applies the filters and the order asked for, and records them", async () => {
    const action = newAction();
    const exporter = await owner();
    await entry(action, "2025-04-03T04:00:00.000Z", { reference: "kept one" });
    await entry(action, "2025-04-03T05:00:00.000Z", { reference: "kept two" });
    await entry(action, "2025-04-03T06:00:00.000Z", { reference: "left out" });
    await entry(action, "2025-04-05T04:00:00.000Z", { reference: "kept, wrong day" });
    const filters = { action, q: "KEPT", from: "2025-04-03", to: "2025-04-03" };

    const response = await download(exporter.cookie, { ...filters, sort: "occurredAt" });

    const lines = textOf(response).split("\r\n");
    expect(lines.slice(1, -1).map((line) => line.split(",")[2])).toEqual(["kept one", "kept two"]);
    expect((await exportsBy(exporter.id))[0]?.after).toEqual({
      filters: { ...filters, sort: "occurredAt" },
      rows: 2,
    });
  });

  it("escapes a formula, and quotes commas, quotes and line breaks", async () => {
    const action = newAction();
    await entry(action, "2025-04-04T04:00:00.000Z", {
      reference: "=cmd|' /C calc'!A0",
      reason: 'said "hi", then\nleft',
    });
    await entry(action, "2025-04-04T03:00:00.000Z", { reference: "+8801711000000", reason: "@x" });

    const text = textOf(await download((await owner()).cookie, { action }));

    expect(text).toBe(
      `${BOM}${HEADER}` +
        `2025-04-04 10:00:00,${action},'=cmd|' /C calc'!A0,,"said ""hi"", then\nleft"\r\n` +
        `2025-04-04 09:00:00,${action},'+8801711000000,,'@x\r\n`,
    );
  });

  it("sends only the header when nothing matches, and still records the export", async () => {
    const action = newAction();
    const exporter = await owner();

    const response = await download(exporter.cookie, { action });

    expect(response.status).toBe(200);
    expect(textOf(response)).toBe(`${BOM}${HEADER}`);
    expect((await exportsBy(exporter.id))[0]?.after).toEqual({ filters: { action }, rows: 0 });
  });

  it("does not contain the entry of the export itself", async () => {
    const exporter = await owner();
    const filters = { action: "audit.export", actorId: exporter.id };

    const first = textOf(await download(exporter.cookie, filters));
    const second = textOf(await download(exporter.cookie, filters));

    expect(first).toBe(`${BOM}${HEADER}`);
    expect(second.split("\r\n")).toHaveLength(3);
  });

  it("sends 2,500 entries complete and in order, read in several batches", async () => {
    const action = newAction();
    await pool.query(
      `insert into audit_log (id, occurred_at, action, entity_type, reference, request_id)
       select gen_random_uuid(), timestamptz '2025-06-01T00:00:00Z' + make_interval(secs => n),
              $1, 'test', 'R' || n, 'seeded'
         from generate_series(1, 2500) as n`,
      [action],
    );

    const response = await download((await owner()).cookie, { action });

    const lines = textOf(response).split("\r\n").slice(1, -1);
    expect(lines).toHaveLength(2500);
    expect(lines.map((line) => line.split(",")[2])).toEqual(
      Array.from({ length: 2500 }, (_, index) => `R${String(2500 - index)}`),
    );
  });

  it("refuses an Owner who has not entered the password again, and records nothing", async () => {
    const exporter = await owner(false);

    const response = await download(exporter.cookie);

    expect([response.status, response.headers["content-type"]]).toEqual([
      403,
      "application/problem+json; charset=utf-8",
    ]);
    expect(JSON.parse(textOf(response))).toMatchObject({ code: "STEP_UP_REQUIRED" });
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
    expect(JSON.parse(textOf(response))).toMatchObject({ code: "FORBIDDEN" });
    expect(await exportsBy(exporter.id)).toEqual([]);
  });

  it("answers 422 for a filter it cannot read, and for paging", async () => {
    const exporter = await owner();

    const backwards = await download(exporter.cookie, { from: "2025-02-02", to: "2025-02-01" });
    const paged = await download(exporter.cookie, { page: "2" });

    expect([backwards.status, paged.status]).toEqual([422, 422]);
    expect(await exportsBy(exporter.id)).toEqual([]);
  });

  it("allows ten exports in ten minutes to one user, and refuses the eleventh", async () => {
    const action = newAction();
    const busy = await owner();
    const other = await owner();
    for (let sent = 1; sent <= 10; sent += 1) {
      expect((await download(busy.cookie, { action })).status, String(sent)).toBe(200);
    }

    const eleventh = await download(busy.cookie, { action });

    expect(eleventh.status).toBe(429);
    expect(JSON.parse(textOf(eleventh))).toMatchObject({ code: "RATE_LIMITED" });
    expect(await exportsBy(busy.id)).toHaveLength(10);
    expect((await download(other.cookie, { action })).status).toBe(200);
    // The limit is on exports: the same user still reads the list.
    expect((await list(busy.cookie, { action })).status).toBe(200);
  });
});

describe("GET /audit/export: the largest export (SRS FR-RPT-002)", () => {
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
    const [atTheLimit, over] = [newAction(), newAction()];
    for (let row = 1; row <= 5; row += 1) {
      await entry(atTheLimit, `2025-05-01T0${String(row)}:00:00.000Z`);
    }
    for (let row = 1; row <= 6; row += 1) {
      await entry(over, `2025-05-02T0${String(row)}:00:00.000Z`);
    }

    const allowed = await download(exporter.cookie, { action: atTheLimit }, { on: small });
    const refused = await download(exporter.cookie, { action: over }, { on: small });

    expect(allowed.status).toBe(200);
    expect(textOf(allowed).split("\r\n")).toHaveLength(7);
    expect([refused.status, refused.headers["content-type"]]).toEqual([
      422,
      "application/problem+json; charset=utf-8",
    ]);
    expect(JSON.parse(textOf(refused))).toMatchObject({ code: "EXPORT_TOO_LARGE" });
    expect(refused.headers["content-disposition"]).toBeUndefined();
    expect(await exportsBy(exporter.id)).toHaveLength(1);
  });
});
