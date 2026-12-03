import { randomBytes } from "node:crypto";

import type { Response } from "supertest";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { startApp } from "../support/app.js";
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
import { codeOf, fieldsOf, PASSWORD } from "../support/users.js";

// Product models (API-CAT-04 to 07; SRS FR-CAT-002, 004, FR-GEN-010 to 012; TC-CAT-01, 05, 06).
// A model belongs to a brand and its name is one model within that brand. It is created with an
// idempotency key, edited against the version the user loaded, switched off and never deleted.

const MODELS = "/api/v1/models";
const BRANDS = "/api/v1/brands";
const server = await startApp({ overrides: [[PASSWORD_HASHER, fakeHasher()]] });
const passwordHash = `fake$${PASSWORD}`;

type Body = Readonly<Record<string, unknown>>;

const routes = (
  cookie: string,
): {
  list: (query?: string) => Promise<Response>;
  read: (id: string) => Promise<Response>;
  create: (body: Body, key?: string) => Promise<Response>;
  edit: (id: string, version: number | undefined, body: Body) => Promise<Response>;
} => ({
  list: (query = "") => server.http().get(`${MODELS}${query}`).set("Cookie", cookie).then(),
  read: (id) => server.http().get(`${MODELS}/${id}`).set("Cookie", cookie).then(),
  create: (body, key = newId()) =>
    server.http().post(MODELS).set("Cookie", cookie).set("Idempotency-Key", key).send(body).then(),
  edit: (id, version, body) => {
    const request = server.http().patch(`${MODELS}/${id}`).set("Cookie", cookie);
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

/** Names no other test uses. */
const newName = (): string => `Model Zq${unique()}`;
const newBrandName = (): string => `Brand Zq${unique()}`;

type Row = Record<string, unknown>;

/** A brand written straight into the database. */
const insertBrand = async (change: Row = {}): Promise<{ id: string; name: string }> => {
  const brand = { id: newId(), name: newBrandName(), ...change };
  await insertRow("brands", brand);
  return { id: brand.id, name: brand.name };
};

/** A model written straight into the database. */
const insertModel = async (brandId: string, change: Row = {}): Promise<string> => {
  const id = newId();
  await insertRow("models", { id, brand_id: brandId, name: newName(), ...change });
  return id;
};

/** A stored file of the given purpose, as an upload would leave it. */
const insertFile = async (purpose = "product_image"): Promise<string> => {
  const id = newId();
  const isImage = purpose === "product_image" || purpose === "logo";
  await insertRow("files", {
    id,
    sha256: randomBytes(32),
    purpose,
    mime: isImage ? "image/png" : "text/csv",
    bytes: 10,
    storage_key: `test/${id}`,
  });
  return id;
};

const modelRow = async (id: unknown): Promise<Row | undefined> =>
  (await database.query<Row>("select * from models where id = $1", [id])).rows[0];

const modelsNamed = async (name: string): Promise<number> =>
  (
    await database.query<{ n: number }>(
      "select count(*)::int as n from models where lower(btrim(name)) = lower(btrim($1))",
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

type Item = Record<string, unknown>;
type Page = { items: Item[]; page: number; pageSize: number; total: number; summary: unknown };
const pageOf = (response: Response): Page => response.body as Page;
const idOf = (response: Response): string => String((response.body as Item)["id"]);
const idsOf = (response: Response): unknown[] => pageOf(response).items.map((item) => item["id"]);

describe("POST /models (API-CAT-05)", () => {
  it("creates an active model at version 1 and answers with it", async () => {
    const { owner, cookie } = await actingOwner();
    const brand = await insertBrand();
    const name = newName();

    const response = await routes(cookie).create({ brandId: brand.id, name: `  ${name} ` });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(String) as unknown,
      brand,
      name,
      notes: "",
      imageFileId: null,
      isActive: true,
      version: 1,
      variantCount: 0,
    });
    expect(await modelRow(idOf(response))).toMatchObject({
      brand_id: brand.id,
      name,
      notes: "",
      image_file_id: null,
      is_active: true,
      version: 1,
      created_by: owner.id,
      updated_by: owner.id,
    });
  });

  it("takes notes and a product image", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand();
    const image = await insertFile();

    const response = await routes(cookie).create({
      brandId: brand.id,
      name: newName(),
      notes: "  5G, dual SIM ",
      imageFileId: image,
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ notes: "5G, dual SIM", imageFileId: image });
  });

  it("writes the audit entry model.create in the same change", async () => {
    const { owner, cookie } = await actingOwner();
    const brand = await insertBrand();
    const name = newName();

    const response = await routes(cookie).create({ brandId: brand.id, name, notes: "note" });

    expect(await entriesOf(idOf(response))).toEqual([
      {
        actor_id: owner.id,
        action: "model.create",
        reference: name,
        before: null,
        after: { brand: brand.name, name, notes: "note", imageFileId: null },
      },
    ]);
  });

  it.each([
    ["the same name", (name: string) => name],
    ["another letter case", (name: string) => name.toUpperCase()],
    ["spaces around it", (name: string) => `  ${name}  `],
  ])(
    "refuses a model its brand already has, written with %s (TC-CAT-01)",
    async (_case, written) => {
      const { cookie } = await actingOwner();
      const brand = await insertBrand();
      const name = newName();
      await routes(cookie).create({ brandId: brand.id, name });

      const second = await routes(cookie).create({ brandId: brand.id, name: written(name) });

      expect(second.status).toBe(409);
      expect(codeOf(second)).toBe("MODEL_EXISTS");
      expect(await modelsNamed(name)).toBe(1);
    },
  );

  it("refuses the name of a model that is switched off: the name is still taken", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand();
    const name = newName();
    await insertModel(brand.id, { name, is_active: false });

    expect(codeOf(await routes(cookie).create({ brandId: brand.id, name }))).toBe("MODEL_EXISTS");
  });

  it("lets two brands each have a model of the same name", async () => {
    const { cookie } = await actingOwner();
    const [one, two] = [await insertBrand(), await insertBrand()];
    const name = newName();

    const first = await routes(cookie).create({ brandId: one.id, name });
    const second = await routes(cookie).create({ brandId: two.id, name });

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(await modelsNamed(name)).toBe(2);
  });

  it("refuses a brand that does not exist, on its field", async () => {
    const { cookie } = await actingOwner();
    const name = newName();

    const response = await routes(cookie).create({ brandId: newId(), name });

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual(["brandId"]);
    expect(await modelsNamed(name)).toBe(0);
  });

  it("refuses a brand that is switched off, on its field", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand({ is_active: false });
    const name = newName();

    const response = await routes(cookie).create({ brandId: brand.id, name });

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual(["brandId"]);
    expect(await modelsNamed(name)).toBe(0);
  });

  it("refuses an image that is not an uploaded product image, on its field", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand();
    const name = newName();

    for (const id of [await insertFile("logo"), await insertFile("import_source"), newId()]) {
      const response = await routes(cookie).create({ brandId: brand.id, name, imageFileId: id });

      expect(response.status, id).toBe(422);
      expect(fieldsOf(response)).toEqual(["imageFileId"]);
    }
    expect(await modelsNamed(name)).toBe(0);
  });

  it("answers a repeated request with the first answer and creates nothing more", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand();
    const body = { brandId: brand.id, name: newName() };
    const key = newId();

    const first = await routes(cookie).create(body, key);
    const second = await routes(cookie).create(body, key);

    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(await modelsNamed(body.name)).toBe(1);
    expect(await entriesOf(idOf(first))).toHaveLength(1);
  });

  it("needs an idempotency key", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand();
    const name = newName();

    const response = await server
      .http()
      .post(MODELS)
      .set("Cookie", cookie)
      .send({ brandId: brand.id, name });

    expect(codeOf(response)).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(await modelsNamed(name)).toBe(0);
  });

  it.each([
    ["no brand", { name: "A Model" }],
    ["no name", { brandId: newId() }],
    ["a name of 81 characters", { brandId: newId(), name: "x".repeat(81) }],
    ["notes of 501 characters", { brandId: newId(), name: "A Model", notes: "n".repeat(501) }],
    ["an image that is no ID", { brandId: newId(), name: "A Model", imageFileId: "a.png" }],
    ["a field it does not know", { brandId: newId(), name: "A Model", isActive: false }],
  ])("refuses %s with 422", async (_case, body) => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).create(body)).status).toBe(422);
  });

  it("creates one model when the same one arrives twice at the same moment", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand();
    const name = newName();

    const answers = await Promise.all([
      routes(cookie).create({ brandId: brand.id, name }),
      routes(cookie).create({ brandId: brand.id, name: name.toLowerCase() }),
    ]);

    expect(answers.map((answer) => answer.status).toSorted()).toEqual([201, 409]);
    expect(await modelsNamed(name)).toBe(1);
  });
});

describe("PATCH /models/{id} (API-CAT-07)", () => {
  it("renames a model, raises the version and says who did it", async () => {
    const { owner, cookie } = await actingOwner();
    const brand = await insertBrand();
    const id = await insertModel(brand.id);
    const name = newName();

    const response = await routes(cookie).edit(id, 1, { name: ` ${name} ` });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id,
      brand,
      name,
      notes: "",
      imageFileId: null,
      isActive: true,
      version: 2,
      variantCount: 0,
    });
    expect(response.headers["etag"]).toBe('"2"');
    expect(await modelRow(id)).toMatchObject({ name, version: 2, updated_by: owner.id });
  });

  it("changes the notes, the image and the switch, each alone", async () => {
    const { cookie } = await actingOwner();
    const id = await insertModel((await insertBrand()).id);
    const image = await insertFile();

    const notes = await routes(cookie).edit(id, 1, { notes: " Now with notes " });
    const pictured = await routes(cookie).edit(id, 2, { imageFileId: image });
    const off = await routes(cookie).edit(id, 3, { isActive: false });

    expect(notes.body).toMatchObject({ notes: "Now with notes", version: 2 });
    expect(pictured.body).toMatchObject({ imageFileId: image, version: 3 });
    expect(off.body).toMatchObject({ isActive: false, version: 4, imageFileId: image });
  });

  it("replaces an image and removes it with null, and keeps the old file", async () => {
    const { cookie } = await actingOwner();
    const [old, next] = [await insertFile(), await insertFile()];
    const id = await insertModel((await insertBrand()).id, { image_file_id: old });

    const replaced = await routes(cookie).edit(id, 1, { imageFileId: next });
    const removed = await routes(cookie).edit(id, 2, { imageFileId: null });

    expect(replaced.body).toMatchObject({ imageFileId: next });
    expect(removed.body).toMatchObject({ imageFileId: null, version: 3 });
    const kept = await database.query("select 1 from files where id = any($1)", [[old, next]]);
    expect(kept.rowCount).toBe(2);
  });

  it("refuses an image that is not an uploaded product image, and changes nothing", async () => {
    const { cookie } = await actingOwner();
    const id = await insertModel((await insertBrand()).id);

    for (const image of [await insertFile("logo"), newId()]) {
      const response = await routes(cookie).edit(id, 1, { imageFileId: image });

      expect(response.status).toBe(422);
      expect(fieldsOf(response)).toEqual(["imageFileId"]);
    }
    expect(await modelRow(id)).toMatchObject({ image_file_id: null, version: 1 });
  });

  it("audits only what changed, and a change of brand by the brands' names", async () => {
    const { owner, cookie } = await actingOwner();
    const [from, to] = [await insertBrand(), await insertBrand()];
    const old = newName();
    const id = await insertModel(from.id, { name: old });
    const name = newName();

    await routes(cookie).edit(id, 1, { name, notes: "" });
    await routes(cookie).edit(id, 2, { brandId: to.id, isActive: false });

    expect(await entriesOf(id)).toEqual([
      {
        actor_id: owner.id,
        action: "model.update",
        reference: name,
        before: { name: old },
        after: { name },
      },
      {
        actor_id: owner.id,
        action: "model.update",
        reference: name,
        before: { brand: from.name, isActive: true },
        after: { brand: to.name, isActive: false },
      },
    ]);
  });

  it("moves a model to another brand, and both brands count their models right", async () => {
    const { cookie } = await actingOwner();
    const [from, to] = [await insertBrand(), await insertBrand()];
    const id = await insertModel(from.id);

    const response = await routes(cookie).edit(id, 1, { brandId: to.id });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ brand: to, version: 2 });
    const brands = await server
      .http()
      .get(`${BRANDS}?q=${encodeURIComponent("Brand Zq")}&pageSize=100&includeInactive=true`)
      .set("Cookie", cookie);
    const counts = new Map(pageOf(brands).items.map((item) => [item["id"], item["modelCount"]]));
    // Other tests add brands too: only when both are on this page is the count checked here.
    if (counts.has(from.id) && counts.has(to.id)) {
      expect([counts.get(from.id), counts.get(to.id)]).toEqual([0, 1]);
    }
    const stored = await database.query<{ brand_id: string; n: number }>(
      "select brand_id, count(*)::int as n from models where brand_id = any($1) group by brand_id",
      [[from.id, to.id]],
    );
    expect(stored.rows).toEqual([{ brand_id: to.id, n: 1 }]);
  });

  it("refuses a move to a brand that already has the name (TC-CAT-01)", async () => {
    const { cookie } = await actingOwner();
    const [from, to] = [await insertBrand(), await insertBrand()];
    const name = newName();
    await insertModel(to.id, { name: name.toUpperCase() });
    const id = await insertModel(from.id, { name });

    const response = await routes(cookie).edit(id, 1, { brandId: to.id });

    expect(response.status).toBe(409);
    expect(codeOf(response)).toBe("MODEL_EXISTS");
    expect(await modelRow(id)).toMatchObject({ brand_id: from.id, version: 1 });
    expect(await entriesOf(id)).toEqual([]);
  });

  it("refuses a move to a brand that is switched off, or that does not exist", async () => {
    const { cookie } = await actingOwner();
    const from = await insertBrand();
    const off = await insertBrand({ is_active: false });
    const id = await insertModel(from.id);

    for (const brandId of [off.id, newId()]) {
      const response = await routes(cookie).edit(id, 1, { brandId });

      expect(response.status).toBe(422);
      expect(fieldsOf(response)).toEqual(["brandId"]);
    }
    expect(await modelRow(id)).toMatchObject({ brand_id: from.id, version: 1 });
  });

  it("lets a model of a switched-off brand be edited, also when its own brand is named", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand({ is_active: false });
    const id = await insertModel(brand.id);
    const name = newName();

    const renamed = await routes(cookie).edit(id, 1, { name });
    const same = await routes(cookie).edit(id, 2, { brandId: brand.id, notes: "kept" });

    expect(renamed.status).toBe(200);
    expect(same.status).toBe(200);
    expect(same.body).toMatchObject({ brand, name, notes: "kept", version: 3 });
  });

  it("refuses the name of a sibling, and lets a model change the case of its own name", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand();
    const taken = newName();
    await insertModel(brand.id, { name: taken });
    const name = newName();
    const id = await insertModel(brand.id, { name });

    const refused = await routes(cookie).edit(id, 1, { name: taken.toLowerCase() });
    const allowed = await routes(cookie).edit(id, 1, { name: name.toUpperCase() });

    expect([refused.status, codeOf(refused)]).toEqual([409, "MODEL_EXISTS"]);
    expect(allowed.status).toBe(200);
    expect(allowed.body).toMatchObject({ name: name.toUpperCase(), version: 2 });
  });

  it("writes nothing when nothing would change", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand();
    const name = newName();
    const id = await insertModel(brand.id, { name, notes: "as it is" });

    const response = await routes(cookie).edit(id, 1, {
      brandId: brand.id,
      name: ` ${name} `,
      notes: "as it is",
      imageFileId: null,
      isActive: true,
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ name, version: 1 });
    expect(response.headers["etag"]).toBe('"1"');
    expect(await modelRow(id)).toMatchObject({ version: 1, updated_by: null });
    expect(await entriesOf(id)).toEqual([]);
  });

  it("needs If-Match, and refuses a version that is not the present one", async () => {
    const { cookie } = await actingOwner();
    const id = await insertModel((await insertBrand()).id, { version: 2 });

    const without = await routes(cookie).edit(id, undefined, { isActive: false });
    const older = await routes(cookie).edit(id, 1, { isActive: false });
    const newer = await routes(cookie).edit(id, 3, { isActive: false });

    expect(codeOf(without)).toBe("IF_MATCH_REQUIRED");
    expect([older.status, codeOf(older)]).toEqual([412, "STALE_VERSION"]);
    expect([newer.status, codeOf(newer)]).toEqual([412, "STALE_VERSION"]);
    expect(await modelRow(id)).toMatchObject({ is_active: true, version: 2 });
  });

  it("answers 404 for a model that does not exist, and 422 for an ID that is none", async () => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).edit(newId(), 1, { isActive: false })).status).toBe(404);
    expect((await routes(cookie).edit("not-an-id", 1, { isActive: false })).status).toBe(422);
  });

  it.each([
    ["an empty body", {}],
    ["an empty name", { name: " " }],
    ["null for the brand", { brandId: null }],
    ["a field it does not know", { name: "Some Model", variantCount: 9 }],
  ])("refuses %s with 422", async (_case, body) => {
    const { cookie } = await actingOwner();
    const id = await insertModel((await insertBrand()).id);

    expect((await routes(cookie).edit(id, 1, body)).status).toBe(422);
    expect(await modelRow(id)).toMatchObject({ version: 1 });
  });

  it("switches off a model that has variants, and leaves the variants as they are", async () => {
    const { cookie } = await actingOwner();
    const id = await insertModel((await insertBrand()).id);
    const variant = newId();
    await insertRow("variants", {
      id: variant,
      model_id: id,
      storage: "128 GB",
      ram: "8 GB",
      color: "Black",
    });

    const response = await routes(cookie).edit(id, 1, { isActive: false });

    expect(response.body).toMatchObject({ isActive: false, variantCount: 1 });
    const kept = await database.query<Row>("select is_active from variants where id = $1", [
      variant,
    ]);
    expect(kept.rows[0]).toEqual({ is_active: true });
  });

  it("lets one of two edits made against the same version through", async () => {
    const { cookie } = await actingOwner();
    const id = await insertModel((await insertBrand()).id);

    const answers = await Promise.all([
      routes(cookie).edit(id, 1, { name: newName() }),
      routes(cookie).edit(id, 1, { notes: "the other edit" }),
    ]);

    expect(answers.map((answer) => answer.status).toSorted()).toEqual([200, 412]);
    expect(await modelRow(id)).toMatchObject({ version: 2 });
    expect(await entriesOf(id)).toHaveLength(1);
  });
});

describe("GET /models (API-CAT-04)", () => {
  type Seeded = {
    word: string;
    brandA: { id: string; name: string };
    brandB: { id: string; name: string };
    alpha: string;
    beta: string;
    gamma: string;
    off: string;
  };

  /**
   * Two brands and four models that share a word no other test uses: `alpha` and `off` under
   * the first brand, `beta` and `gamma` under the second; `off` is switched off.
   */
  const seed = async (): Promise<Seeded> => {
    const word = `Zq${unique()}`;
    const brandA = await insertBrand({ name: `${word} Aaa Brand` });
    const brandB = await insertBrand({ name: `${word} Bbb Brand` });
    return {
      word,
      brandA,
      brandB,
      gamma: await insertModel(brandB.id, { name: `${word} Gamma` }),
      alpha: await insertModel(brandA.id, { name: `${word} Alpha` }),
      beta: await insertModel(brandB.id, { name: `${word} beta` }),
      off: await insertModel(brandA.id, { name: `${word} Omega`, is_active: false }),
    };
  };

  it("lists the active models by name, with their brand and variant count", async () => {
    const { cookie } = await actingOwner();
    const { word, brandA, brandB, alpha, beta, gamma } = await seed();
    const image = await insertFile();
    await database.query("update models set image_file_id = $2, notes = 'n' where id = $1", [
      beta,
      image,
    ]);
    for (const [color, isActive] of [
      ["Black", true],
      ["Blue", false],
    ] as const) {
      await insertRow("variants", {
        id: newId(),
        model_id: beta,
        storage: "128 GB",
        ram: "8 GB",
        color,
        is_active: isActive,
      });
    }

    const response = await routes(cookie).list(`?q=${word}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      items: [
        {
          id: alpha,
          brand: brandA,
          name: `${word} Alpha`,
          notes: "",
          imageFileId: null,
          isActive: true,
          version: 1,
          variantCount: 0,
        },
        {
          id: beta,
          brand: brandB,
          name: `${word} beta`,
          notes: "n",
          imageFileId: image,
          isActive: true,
          version: 1,
          variantCount: 2,
        },
        {
          id: gamma,
          brand: brandB,
          name: `${word} Gamma`,
          notes: "",
          imageFileId: null,
          isActive: true,
          version: 1,
          variantCount: 0,
        },
      ],
      page: 1,
      pageSize: 25,
      total: 3,
      summary: {},
    });
  });

  it("shows models that are switched off only when asked", async () => {
    const { cookie } = await actingOwner();
    const { word, off } = await seed();

    const without = await routes(cookie).list(`?q=${word}&includeInactive=false`);
    const withThem = await routes(cookie).list(`?q=${word}&includeInactive=true`);

    expect(idsOf(without)).not.toContain(off);
    expect(pageOf(withThem).total).toBe(4);
    expect(idsOf(withThem)).toContain(off);
  });

  it("filters by brand, and gives nothing for a brand that does not exist", async () => {
    const { cookie } = await actingOwner();
    const { brandA, brandB, alpha, beta, gamma, off } = await seed();

    expect(idsOf(await routes(cookie).list(`?brandId=${brandB.id}`))).toEqual([beta, gamma]);
    expect(idsOf(await routes(cookie).list(`?brandId=${brandA.id}&includeInactive=true`))).toEqual([
      alpha,
      off,
    ]);
    expect(pageOf(await routes(cookie).list(`?brandId=${newId()}`))).toMatchObject({
      items: [],
      total: 0,
    });
  });

  it("sorts by name or by brand, in either direction", async () => {
    const { cookie } = await actingOwner();
    const { word, alpha, beta, gamma } = await seed();
    const sorted = async (sort: string): Promise<unknown[]> =>
      idsOf(await routes(cookie).list(`?q=${word}&sort=${sort}`));

    expect(await sorted("name")).toEqual([alpha, beta, gamma]);
    expect(await sorted("-name")).toEqual([gamma, beta, alpha]);
    // Within a brand, by the model's name.
    expect(await sorted("brand")).toEqual([alpha, beta, gamma]);
    expect(await sorted("-brand")).toEqual([beta, gamma, alpha]);
  });

  it("searches the model name and the brand name, with % and _ as plain characters", async () => {
    const { cookie } = await actingOwner();
    const { word, brandB, alpha, beta, gamma } = await seed();
    const odd = await insertModel(brandB.id, { name: `${word} 5%_x` });
    await insertModel(brandB.id, { name: `${word} 5aax` });
    const found = async (q: string): Promise<unknown[]> =>
      idsOf(await routes(cookie).list(`?q=${encodeURIComponent(q)}`));

    expect(await found(`${word.toLowerCase()} ALPHA`)).toEqual([alpha]);
    expect(await found(`${word} bbb`)).toEqual(expect.arrayContaining([beta, gamma, odd]));
    expect(await found(`${word} 5%_`)).toEqual([odd]);
    expect(await found(`${word} nothing`)).toEqual([]);
  });

  it("pages, and counts every match on every page", async () => {
    const { cookie } = await actingOwner();
    const { word, gamma } = await seed();
    const query = `?q=${word}&pageSize=2`;

    const second = pageOf(await routes(cookie).list(`${query}&page=2`));
    const beyond = pageOf(await routes(cookie).list(`${query}&page=3`));

    expect(second).toMatchObject({ page: 2, pageSize: 2, total: 3 });
    expect(second.items.map((item) => item["id"])).toEqual([gamma]);
    expect(beyond).toMatchObject({ items: [], total: 3 });
  });

  it.each([
    "?sort=variantCount",
    "?sort=isActive",
    "?brandId=samsung",
    "?includeInactive=yes",
    "?modelId=1",
    "?page=0",
    "?pageSize=101",
  ])("refuses %s with 422", async (query) => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).list(query)).status).toBe(422);
  });
});

describe("GET /models/{id} (API-CAT-06)", () => {
  it("gives one model with its version as ETag", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand();
    const name = newName();
    const id = await insertModel(brand.id, { name, notes: "about it", version: 4 });

    const response = await routes(cookie).read(id);

    expect(response.status).toBe(200);
    expect(response.headers["etag"]).toBe('"4"');
    expect(response.body).toEqual({
      id,
      brand,
      name,
      notes: "about it",
      imageFileId: null,
      isActive: true,
      version: 4,
      variantCount: 0,
      variants: [],
    });
  });

  it("shows a model that is switched off, and one whose brand is", async () => {
    const { cookie } = await actingOwner();
    const off = await insertModel((await insertBrand()).id, { is_active: false });
    const orphan = await insertModel((await insertBrand({ is_active: false })).id);

    expect((await routes(cookie).read(off)).body).toMatchObject({ id: off, isActive: false });
    expect((await routes(cookie).read(orphan)).status).toBe(200);
  });

  it("answers 404 for a model that does not exist, and 422 for an ID that is none", async () => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).read(newId())).status).toBe(404);
    expect((await routes(cookie).read("not-an-id")).status).toBe(422);
  });
});

describe("who may do what with models (TC-CAT-06)", () => {
  it("needs a session for all four", async () => {
    const brand = await insertBrand();
    const id = await insertModel(brand.id);

    expect((await routes("").list()).status).toBe(401);
    expect((await routes("").read(id)).status).toBe(401);
    expect((await routes("").create({ brandId: brand.id, name: newName() })).status).toBe(401);
    expect((await routes("").edit(id, 1, { isActive: false })).status).toBe(401);
  });

  it("refuses a seller all four: the Products screen is not theirs", async () => {
    const cookie = await staffCookie(SELLER);
    const brand = await insertBrand();
    const id = await insertModel(brand.id);
    const name = newName();

    const answers = [
      await routes(cookie).list(),
      await routes(cookie).read(id),
      await routes(cookie).create({ brandId: brand.id, name }),
      await routes(cookie).edit(id, 1, { isActive: false }),
    ];

    expect(answers.map((answer) => [answer.status, codeOf(answer)])).toEqual(
      answers.map(() => [403, "FORBIDDEN"]),
    );
    expect(await modelsNamed(name)).toBe(0);
    expect(await modelRow(id)).toMatchObject({ is_active: true, version: 1 });
  });

  it("lets staff with purchase entry read, and not create or edit", async () => {
    const cookie = await staffCookie(BUYER);
    const brand = await insertBrand();
    const id = await insertModel(brand.id);
    const name = newName();

    expect((await routes(cookie).list("?pageSize=1")).status).toBe(200);
    expect((await routes(cookie).read(id)).status).toBe(200);
    expect((await routes(cookie).create({ brandId: brand.id, name })).status).toBe(403);
    expect((await routes(cookie).edit(id, 1, { isActive: false })).status).toBe(403);
    expect(await modelsNamed(name)).toBe(0);
    expect(await modelRow(id)).toMatchObject({ is_active: true, version: 1 });
  });

  it("refuses a change that comes from another origin", async () => {
    const { cookie } = await actingOwner();
    const brand = await insertBrand();
    const id = await insertModel(brand.id);
    const name = newName();

    const created = await server
      .http()
      .post(MODELS)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.example")
      .set("Idempotency-Key", newId())
      .send({ brandId: brand.id, name });
    const edited = await server
      .http()
      .patch(`${MODELS}/${id}`)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.example")
      .set("If-Match", '"1"')
      .send({ isActive: false });

    expect([created.status, edited.status]).toEqual([403, 403]);
    expect(await modelsNamed(name)).toBe(0);
    expect(await modelRow(id)).toMatchObject({ is_active: true });
  });
});

describe("a model is never deleted (TC-CAT-05)", () => {
  it("has no route that deletes", async () => {
    const { cookie } = await actingOwner();
    const id = await insertModel((await insertBrand()).id);

    const response = await server.http().delete(`${MODELS}/${id}`).set("Cookie", cookie);

    expect(response.status).toBe(404);
    expect(await modelRow(id)).toBeDefined();
  });

  it("cannot be deleted by the application's database role", async () => {
    const id = await insertModel((await insertBrand()).id);

    await expectRefused(database.query("delete from models where id = $1", [id]), {
      code: "42501",
    });
  });
});
