import type { Response } from "supertest";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { startApp, TEST_ORIGIN } from "../support/app.js";
import { app as database, expectRefused, insertRow, newId, unique } from "../support/database.js";
import {
  cookieOf,
  createEnrolledOwner,
  createUser,
  fakeHasher,
  signIn,
  signInOwner,
} from "../support/iam.js";
import type { EnrolledOwner } from "../support/iam.js";
import { codeOf, PASSWORD } from "../support/users.js";

// Brands (API-CAT-01 to 03; SRS FR-CAT-001, 004, FR-GEN-010 to 012, 019; TC-CAT-01, 05, 06).
// A brand is created with an idempotency key, edited against the version the user loaded,
// switched off and never deleted. The list has one view for the sale form and one for the
// Products screen.

const BRANDS = "/api/v1/brands";
const server = await startApp({ overrides: [[PASSWORD_HASHER, fakeHasher()]] });
const passwordHash = `fake$${PASSWORD}`;

type Body = Readonly<Record<string, unknown>>;

const routes = (
  cookie: string,
): {
  list: (query?: string) => Promise<Response>;
  create: (body: Body, key?: string) => Promise<Response>;
  edit: (id: string, version: number | undefined, body: Body) => Promise<Response>;
} => ({
  list: (query = "") => server.http().get(`${BRANDS}${query}`).set("Cookie", cookie).then(),
  create: (body, key = newId()) =>
    server.http().post(BRANDS).set("Cookie", cookie).set("Idempotency-Key", key).send(body).then(),
  edit: (id, version, body) => {
    const request = server.http().patch(`${BRANDS}/${id}`).set("Cookie", cookie);
    return (version === undefined ? request : request.set("If-Match", `"${String(version)}"`))
      .send(body)
      .then();
  },
});

type Acting = { readonly owner: EnrolledOwner; readonly cookie: string };

const actingOwner = async (): Promise<Acting> => {
  const owner = await createEnrolledOwner({ passwordHash });
  return {
    owner,
    cookie: await signInOwner(server, owner, { password: PASSWORD, now: new Date() }),
  };
};

/** A signed-in staff user holding the given permissions. */
const staffCookie = async (permissions: readonly string[]): Promise<string> => {
  const staff = await createUser({ passwordHash, permissions });
  return cookieOf(await signIn(server, { login: staff.login, password: PASSWORD }));
};

const SELLER = ["sales.create"];
const BUYER = ["sales.create", "purchase.create"];

/** A name no other test uses. */
const newName = (): string => `Brand Zq${unique()}`;

type Row = Record<string, unknown>;

const brandRow = async (id: unknown): Promise<Row | undefined> =>
  (await database.query<Row>("select * from brands where id = $1", [id])).rows[0];

const brandsNamed = async (name: string): Promise<number> =>
  (
    await database.query<{ n: number }>(
      "select count(*)::int as n from brands where lower(btrim(name)) = lower(btrim($1))",
      [name],
    )
  ).rows[0]?.n ?? -1;

type Entry = {
  actor_id: string;
  action: string;
  reference: string;
  before: unknown;
  after: unknown;
};

const entriesOf = async (id: unknown): Promise<Entry[]> =>
  (
    await database.query<Entry>(
      "select actor_id, action, reference, before, after from audit_log where entity_id = $1 order by occurred_at, id",
      [id],
    )
  ).rows;

/** A brand written straight into the database. */
const insertBrand = async (name: string, change: Row = {}): Promise<string> => {
  const id = newId();
  await insertRow("brands", { id, name, ...change });
  return id;
};

type Item = Record<string, unknown>;
type Page = { items: Item[]; page: number; pageSize: number; total: number; summary: unknown };
const pageOf = (response: Response): Page => response.body as Page;
const idOf = (response: Response): string => String((response.body as Item)["id"]);

describe("POST /brands (API-CAT-02)", () => {
  it("creates an active brand at version 1 and answers with it", async () => {
    const { owner, cookie } = await actingOwner();
    const name = newName();

    const response = await routes(cookie).create({ name: `  ${name}  ` });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(String) as unknown,
      name,
      isActive: true,
      version: 1,
      modelCount: 0,
    });
    expect(await brandRow(idOf(response))).toMatchObject({
      name,
      is_active: true,
      version: 1,
      created_by: owner.id,
      updated_by: owner.id,
    });
  });

  it("writes the audit entry brand.create in the same change", async () => {
    const { owner, cookie } = await actingOwner();
    const name = newName();

    const response = await routes(cookie).create({ name });

    expect(await entriesOf(idOf(response))).toEqual([
      {
        actor_id: owner.id,
        action: "brand.create",
        reference: name,
        before: null,
        after: { name },
      },
    ]);
  });

  it.each([
    ["the same name", (name: string) => name],
    ["another letter case", (name: string) => name.toUpperCase()],
    ["spaces around it", (name: string) => `   ${name} `],
  ])("refuses a brand that exists, written with %s (TC-CAT-01)", async (_case, written) => {
    const { cookie } = await actingOwner();
    const name = newName();
    const first = await routes(cookie).create({ name });

    const second = await routes(cookie).create({ name: written(name) });

    expect(second.status).toBe(409);
    expect(codeOf(second)).toBe("BRAND_EXISTS");
    expect(await brandsNamed(name)).toBe(1);
    expect(await entriesOf(idOf(first))).toHaveLength(1);
  });

  it("refuses the name of a brand that is switched off: the name is still taken", async () => {
    const { cookie } = await actingOwner();
    const name = newName();
    await insertBrand(name, { is_active: false });

    expect(codeOf(await routes(cookie).create({ name }))).toBe("BRAND_EXISTS");
  });

  it("answers a repeated request with the first answer and creates nothing more", async () => {
    const { cookie } = await actingOwner();
    const name = newName();
    const key = newId();

    const first = await routes(cookie).create({ name }, key);
    const second = await routes(cookie).create({ name }, key);

    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(await brandsNamed(name)).toBe(1);
    expect(await entriesOf(idOf(first))).toHaveLength(1);
  });

  it("refuses the same key with another body", async () => {
    const { cookie } = await actingOwner();
    const key = newId();
    const other = newName();
    await routes(cookie).create({ name: newName() }, key);

    const second = await routes(cookie).create({ name: other }, key);

    expect(second.status).toBeGreaterThanOrEqual(400);
    expect(await brandsNamed(other)).toBe(0);
  });

  it("needs an idempotency key", async () => {
    const { cookie } = await actingOwner();
    const name = newName();

    const response = await server.http().post(BRANDS).set("Cookie", cookie).send({ name });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(await brandsNamed(name)).toBe(0);
  });

  it.each([
    ["no name", {}],
    ["an empty name", { name: "  " }],
    ["a name of 61 characters", { name: "x".repeat(61) }],
    ["a field it does not know", { name: "Some Brand", isActive: false }],
  ])("refuses %s with 422", async (_case, body) => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).create(body)).status).toBe(422);
  });

  it("creates one brand when the same name arrives twice at the same moment", async () => {
    const { cookie } = await actingOwner();
    const name = newName();

    const answers = await Promise.all([
      routes(cookie).create({ name }),
      routes(cookie).create({ name: name.toUpperCase() }),
    ]);

    expect(answers.map((answer) => answer.status).toSorted()).toEqual([201, 409]);
    expect(await brandsNamed(name)).toBe(1);
  });

  it("creates ten different brands at the same moment", async () => {
    const { cookie } = await actingOwner();
    const names = Array.from({ length: 10 }, newName);

    const answers = await Promise.all(names.map((name) => routes(cookie).create({ name })));

    expect(answers.map((answer) => answer.status)).toEqual(names.map(() => 201));
  });
});

describe("PATCH /brands/{id} (API-CAT-03)", () => {
  it("renames a brand, raises the version and says who did it", async () => {
    const { owner, cookie } = await actingOwner();
    const id = await insertBrand(newName());
    const name = newName();

    const response = await routes(cookie).edit(id, 1, { name: ` ${name} ` });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id, name, isActive: true, version: 2, modelCount: 0 });
    expect(response.headers["etag"]).toBe('"2"');
    expect(await brandRow(id)).toMatchObject({ name, version: 2, updated_by: owner.id });
  });

  it("audits only what changed", async () => {
    const { owner, cookie } = await actingOwner();
    const old = newName();
    const id = await insertBrand(old);
    const name = newName();

    await routes(cookie).edit(id, 1, { name, isActive: true });
    await routes(cookie).edit(id, 2, { isActive: false });

    expect(await entriesOf(id)).toEqual([
      {
        actor_id: owner.id,
        action: "brand.update",
        reference: name,
        before: { name: old },
        after: { name },
      },
      {
        actor_id: owner.id,
        action: "brand.update",
        reference: name,
        before: { isActive: true },
        after: { isActive: false },
      },
    ]);
  });

  it("switches a brand off and on again", async () => {
    const { cookie } = await actingOwner();
    const id = await insertBrand(newName());

    const off = await routes(cookie).edit(id, 1, { isActive: false });
    const on = await routes(cookie).edit(id, 2, { isActive: true });

    expect(off.body).toMatchObject({ isActive: false, version: 2 });
    expect(on.body).toMatchObject({ isActive: true, version: 3 });
  });

  it("switches off a brand that has models, and leaves the models as they are", async () => {
    const { cookie } = await actingOwner();
    const id = await insertBrand(newName());
    const model = newId();
    await insertRow("models", { id: model, brand_id: id, name: "A Model" });

    const response = await routes(cookie).edit(id, 1, { isActive: false });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ isActive: false, modelCount: 1 });
    const kept = await database.query<Row>("select is_active from models where id = $1", [model]);
    expect(kept.rows[0]).toEqual({ is_active: true });
  });

  it("writes nothing when nothing would change", async () => {
    const { cookie } = await actingOwner();
    const name = newName();
    const id = await insertBrand(name);

    const response = await routes(cookie).edit(id, 1, { name: `  ${name} `, isActive: true });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ name, version: 1 });
    expect(response.headers["etag"]).toBe('"1"');
    expect(await brandRow(id)).toMatchObject({ version: 1, updated_by: null });
    expect(await entriesOf(id)).toEqual([]);
  });

  it("lets a brand change the letter case of its own name", async () => {
    const { cookie } = await actingOwner();
    const name = newName();
    const id = await insertBrand(name);

    const response = await routes(cookie).edit(id, 1, { name: name.toUpperCase() });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ name: name.toUpperCase(), version: 2 });
  });

  it("refuses the name of another brand, whatever its letter case (TC-CAT-01)", async () => {
    const { cookie } = await actingOwner();
    const taken = newName();
    await insertBrand(taken);
    const name = newName();
    const id = await insertBrand(name);

    const response = await routes(cookie).edit(id, 1, { name: taken.toLowerCase() });

    expect(response.status).toBe(409);
    expect(codeOf(response)).toBe("BRAND_EXISTS");
    expect(await brandRow(id)).toMatchObject({ name, version: 1 });
    expect(await entriesOf(id)).toEqual([]);
  });

  it("needs If-Match", async () => {
    const { cookie } = await actingOwner();
    const id = await insertBrand(newName());

    const response = await routes(cookie).edit(id, undefined, { isActive: false });

    expect(codeOf(response)).toBe("IF_MATCH_REQUIRED");
    expect(await brandRow(id)).toMatchObject({ is_active: true, version: 1 });
  });

  it.each([
    ["an older version", 1],
    ["a version that does not exist yet", 3],
  ])("refuses an edit made against %s", async (_case, version) => {
    const { cookie } = await actingOwner();
    const id = await insertBrand(newName(), { version: 2 });

    const response = await routes(cookie).edit(id, version, { isActive: false });

    expect(response.status).toBe(412);
    expect(codeOf(response)).toBe("STALE_VERSION");
    expect(await brandRow(id)).toMatchObject({ is_active: true, version: 2 });
  });

  it("answers 404 for a brand that does not exist, and 422 for an ID that is none", async () => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).edit(newId(), 1, { isActive: false })).status).toBe(404);
    expect((await routes(cookie).edit("not-an-id", 1, { isActive: false })).status).toBe(422);
  });

  it.each([
    ["an empty body", {}],
    ["an empty name", { name: " " }],
    ["a field it does not know", { name: "Some Brand", version: 9 }],
  ])("refuses %s with 422", async (_case, body) => {
    const { cookie } = await actingOwner();
    const id = await insertBrand(newName());

    expect((await routes(cookie).edit(id, 1, body)).status).toBe(422);
    expect(await brandRow(id)).toMatchObject({ version: 1 });
  });

  it("lets one of two edits made against the same version through", async () => {
    const { cookie } = await actingOwner();
    const id = await insertBrand(newName());

    const answers = await Promise.all([
      routes(cookie).edit(id, 1, { name: newName() }),
      routes(cookie).edit(id, 1, { name: newName() }),
    ]);

    expect(answers.map((answer) => answer.status).toSorted()).toEqual([200, 412]);
    expect(await brandRow(id)).toMatchObject({ version: 2 });
    expect(await entriesOf(id)).toHaveLength(1);
  });
});

describe("GET /brands (API-CAT-01)", () => {
  /** Three brands that share a word no other test uses: two active, one switched off. */
  const seed = async (): Promise<{ word: string; alpha: string; beta: string; off: string }> => {
    const word = `Zq${unique()}`;
    return {
      word,
      beta: await insertBrand(`${word} beta`),
      alpha: await insertBrand(`${word} Alpha`),
      off: await insertBrand(`${word} Gone`, { is_active: false }),
    };
  };

  it("gives the Owner the catalog view: active brands by name, with version and model count", async () => {
    const { cookie } = await actingOwner();
    const { word, alpha, beta } = await seed();
    await insertRow("models", { id: newId(), brand_id: beta, name: "One" });
    await insertRow("models", { id: newId(), brand_id: beta, name: "Two", is_active: false });

    const response = await routes(cookie).list(`?q=${word}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      items: [
        { id: alpha, name: `${word} Alpha`, isActive: true, version: 1, modelCount: 0 },
        { id: beta, name: `${word} beta`, isActive: true, version: 1, modelCount: 2 },
      ],
      page: 1,
      pageSize: 25,
      total: 2,
      summary: {},
    });
  });

  it("shows brands that are switched off only when asked", async () => {
    const { cookie } = await actingOwner();
    const { word, off } = await seed();

    const without = pageOf(await routes(cookie).list(`?q=${word}&includeInactive=false`));
    const withThem = pageOf(await routes(cookie).list(`?q=${word}&includeInactive=true`));

    expect(without.total).toBe(2);
    expect(withThem.total).toBe(3);
    expect(withThem.items.find((item) => item["id"] === off)).toMatchObject({ isActive: false });
  });

  it("sorts by name in either direction, whatever the letter case", async () => {
    const { cookie } = await actingOwner();
    const { word } = await seed();
    const names = async (query: string): Promise<unknown[]> =>
      pageOf(await routes(cookie).list(`?q=${word}&includeInactive=true${query}`)).items.map(
        (item) => item["name"],
      );

    expect(await names("&sort=name")).toEqual([`${word} Alpha`, `${word} beta`, `${word} Gone`]);
    expect(await names("&sort=-name")).toEqual([`${word} Gone`, `${word} beta`, `${word} Alpha`]);
  });

  it("pages, and counts every match on every page", async () => {
    const { cookie } = await actingOwner();
    const { word, off } = await seed();
    const query = `?q=${word}&includeInactive=true&pageSize=2`;

    const second = pageOf(await routes(cookie).list(`${query}&page=2`));
    const beyond = pageOf(await routes(cookie).list(`${query}&page=3`));

    expect(second).toMatchObject({ page: 2, pageSize: 2, total: 3 });
    expect(second.items.map((item) => item["id"])).toEqual([off]);
    expect(beyond).toMatchObject({ items: [], total: 3 });
  });

  it("searches part of the name in any letter case, and takes % and _ as plain characters", async () => {
    const { cookie } = await actingOwner();
    const word = `Zq${unique()}`;
    const percent = await insertBrand(`${word} 100% Mobile`);
    await insertBrand(`${word} 100 Mobile`);
    const underscore = await insertBrand(`${word} a_b`);
    await insertBrand(`${word} axb`);
    const ids = async (q: string): Promise<unknown[]> =>
      pageOf(await routes(cookie).list(`?q=${encodeURIComponent(q)}`)).items.map(
        (item) => item["id"],
      );

    expect(await ids(`${word.toLowerCase()} 100% m`)).toEqual([percent]);
    expect(await ids(`${word} a_b`)).toEqual([underscore]);
    expect(await ids(`${word} nothing`)).toEqual([]);
  });

  it.each([
    "?sort=isActive",
    "?sort=modelCount",
    "?brandId=1",
    "?includeInactive=yes",
    "?page=0",
    "?page=1001",
    "?pageSize=101",
    `?q=${"x".repeat(101)}`,
  ])("refuses %s with 422", async (query) => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).list(query)).status).toBe(422);
  });

  it("gives a seller the names view: active brands, their ID and name, nothing more", async () => {
    const { word, alpha, beta } = await seed();
    const cookie = await staffCookie(SELLER);

    const response = await routes(cookie).list(`?q=${word}&sort=-name`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      items: [
        { id: beta, name: `${word} beta` },
        { id: alpha, name: `${word} Alpha` },
      ],
      page: 1,
      pageSize: 25,
      total: 2,
      summary: {},
    });
  });

  it("refuses includeInactive from a seller as it refuses any unknown parameter (FR-GEN-019)", async () => {
    const cookie = await staffCookie(SELLER);

    const hidden = await routes(cookie).list("?includeInactive=true");
    const alsoHidden = await routes(cookie).list("?includeInactive=false");
    const unknown = await routes(cookie).list("?noSuchThing=true");

    expect(hidden.status).toBe(422);
    expect(alsoHidden.status).toBe(422);
    expect(hidden.body).toEqual({
      ...(unknown.body as Body),
      requestId: (hidden.body as Body)["requestId"],
      errors: (hidden.body as Body)["errors"],
    });
    expect(codeOf(hidden)).toBe(codeOf(unknown));
  });

  it("gives staff with purchase entry the catalog view, inactive brands included when asked", async () => {
    const { word, off } = await seed();
    const cookie = await staffCookie(BUYER);

    const page = pageOf(await routes(cookie).list(`?q=${word}&includeInactive=true`));

    expect(page.total).toBe(3);
    expect(page.items.find((item) => item["id"] === off)).toEqual({
      id: off,
      name: `${word} Gone`,
      isActive: false,
      version: 1,
      modelCount: 0,
    });
  });

  it("gives the catalog view to purchase.create only together with sales.create", async () => {
    const cookie = await staffCookie(["purchase.create"]);

    expect((await routes(cookie).list()).status).toBe(403);
  });
});

describe("who may do what with brands (TC-CAT-06)", () => {
  it("needs a session for all three", async () => {
    const id = await insertBrand(newName());

    expect((await server.http().get(BRANDS)).status).toBe(401);
    expect((await routes("").create({ name: newName() })).status).toBe(401);
    expect((await routes("").edit(id, 1, { isActive: false })).status).toBe(401);
  });

  it.each([
    ["a seller", SELLER],
    ["staff with purchase entry", BUYER],
  ])("does not let %s create or edit a brand", async (_who, permissions) => {
    const cookie = await staffCookie(permissions);
    const id = await insertBrand(newName());
    const name = newName();

    const created = await routes(cookie).create({ name });
    const edited = await routes(cookie).edit(id, 1, { isActive: false });

    expect([created.status, codeOf(created)]).toEqual([403, "FORBIDDEN"]);
    expect([edited.status, codeOf(edited)]).toEqual([403, "FORBIDDEN"]);
    expect(await brandsNamed(name)).toBe(0);
    expect(await brandRow(id)).toMatchObject({ is_active: true, version: 1 });
  });

  it("does not let a user without sales.create read the list", async () => {
    const cookie = await staffCookie([]);

    const response = await routes(cookie).list();

    expect([response.status, codeOf(response)]).toEqual([403, "FORBIDDEN"]);
  });

  it("goes by the permission, not the role: catalog.manage lets staff create and edit", async () => {
    const cookie = await staffCookie(["sales.create", "catalog.manage"]);
    const name = newName();

    const created = await routes(cookie).create({ name });
    const edited = await routes(cookie).edit(idOf(created), 1, { isActive: false });

    expect(created.status).toBe(201);
    expect(edited.status).toBe(200);
  });

  it("refuses a change that comes from another origin", async () => {
    const { cookie } = await actingOwner();
    const id = await insertBrand(newName());
    const name = newName();

    const created = await server
      .http()
      .post(BRANDS)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.example")
      .set("Idempotency-Key", newId())
      .send({ name });
    const edited = await server
      .http()
      .patch(`${BRANDS}/${id}`)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.example")
      .set("If-Match", '"1"')
      .send({ isActive: false });

    expect(TEST_ORIGIN).not.toBe("https://elsewhere.example");
    expect(created.status).toBe(403);
    expect(edited.status).toBe(403);
    expect(await brandsNamed(name)).toBe(0);
    expect(await brandRow(id)).toMatchObject({ is_active: true });
  });
});

describe("a brand is never deleted (TC-CAT-05)", () => {
  it("has no route that deletes", async () => {
    const { cookie } = await actingOwner();
    const id = await insertBrand(newName());

    const response = await server.http().delete(`${BRANDS}/${id}`).set("Cookie", cookie);

    expect(response.status).toBe(404);
    expect(await brandRow(id)).toBeDefined();
  });

  it("cannot be deleted by the application's database role", async () => {
    const id = await insertBrand(newName());

    await expectRefused(database.query("delete from brands where id = $1", [id]), {
      code: "42501",
    });
  });
});
