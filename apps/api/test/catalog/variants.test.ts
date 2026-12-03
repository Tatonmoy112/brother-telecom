import type { Response } from "supertest";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import { startApp } from "../support/app.js";
import { app as database, expectRefused, insertRow, newId, unique } from "../support/database.js";
import {
  cookieOf,
  createEnrolledOwner,
  createUser,
  fakeHasher,
  movableClock,
  signIn,
  signInOwner,
} from "../support/iam.js";
import type { EnrolledOwner } from "../support/iam.js";
import { codeOf, fieldsOf, PASSWORD } from "../support/users.js";

// Product variants (API-CAT-08 to 10; SRS FR-CAT-003, 008, C-02; TC-CAT-02, 03, 05, 06). A
// variant is one combination of a model, ROM, RAM, colour and region. Changing what a variant is
// renames every phone of it, so such an edit asks for the password again; changing its code, its
// suggested price or its switch does not.

const VARIANTS = "/api/v1/variants";
const MODELS = "/api/v1/models";
const MINUTE = 60_000;
const clock = movableClock(new Date().toISOString());
const server = await startApp({
  overrides: [
    [CLOCK, clock],
    [PASSWORD_HASHER, fakeHasher()],
  ],
});
const passwordHash = `fake$${PASSWORD}`;

type Body = Readonly<Record<string, unknown>>;

const routes = (
  cookie: string,
): {
  list: (query?: string) => Promise<Response>;
  create: (body: Body, key?: string) => Promise<Response>;
  edit: (id: string, version: number | undefined, body: Body) => Promise<Response>;
  model: (id: string) => Promise<Response>;
  /** Enters the password again in this session. */
  stepUp: () => Promise<Response>;
} => ({
  list: (query = "") => server.http().get(`${VARIANTS}${query}`).set("Cookie", cookie).then(),
  create: (body, key = newId()) =>
    server
      .http()
      .post(VARIANTS)
      .set("Cookie", cookie)
      .set("Idempotency-Key", key)
      .send(body)
      .then(),
  edit: (id, version, body) => {
    const request = server.http().patch(`${VARIANTS}/${id}`).set("Cookie", cookie);
    return (version === undefined ? request : request.set("If-Match", `"${String(version)}"`))
      .send(body)
      .then();
  },
  model: (id) => server.http().get(`${MODELS}/${id}`).set("Cookie", cookie).then(),
  stepUp: () =>
    server
      .http()
      .post("/api/v1/auth/step-up")
      .set("Cookie", cookie)
      .send({ password: PASSWORD })
      .then(),
});

type Acting = { readonly owner: EnrolledOwner; readonly cookie: string };

/** A signed-in Owner who has not entered the password again. */
const actingOwner = async (): Promise<Acting> => {
  const owner = await createEnrolledOwner({ passwordHash });
  return {
    owner,
    cookie: await signInOwner(server, owner, { password: PASSWORD, now: clock.now() }),
  };
};

/** A signed-in Owner whose password was entered again just now. */
const steppedUpOwner = async (): Promise<Acting> => {
  const acting = await actingOwner();
  expect((await routes(acting.cookie).stepUp()).status).toBe(204);
  return acting;
};

const staffCookie = async (permissions: readonly string[]): Promise<string> => {
  const staff = await createUser({ passwordHash, permissions });
  return cookieOf(await signIn(server, { login: staff.login, password: PASSWORD }));
};

const SELLER = ["sales.create"];
const BUYER = ["sales.create", "purchase.create"];

type Row = Record<string, unknown>;
type Named = { readonly id: string; readonly name: string };
type Family = { readonly brand: Named; readonly model: Named };

/** A brand and a model under it, with names no other test uses. */
const insertModel = async (change: Row = {}, brandId?: string): Promise<Family> => {
  const brand = { id: brandId ?? newId(), name: `Brand Zq${unique()}` };
  if (brandId === undefined) {
    await insertRow("brands", brand);
  }
  const model = { id: newId(), name: `Model Zq${unique()}` };
  await insertRow("models", { ...model, brand_id: brand.id, ...change });
  return { brand, model };
};

const ATTRIBUTES = { storage: "256 GB", ram: "8 GB", color: "Black" };

/** A variant written straight into the database. */
const insertVariant = async (modelId: string, change: Row = {}): Promise<string> => {
  const id = newId();
  await insertRow("variants", { id, model_id: modelId, ...ATTRIBUTES, ...change });
  return id;
};

/** A code no other test uses. */
const newCode = (): string => `ZQ-${unique()}`;

const variantRow = async (id: unknown): Promise<Row | undefined> =>
  (await database.query<Row>("select * from variants where id = $1", [id])).rows[0];

const variantsOf = async (modelId: string): Promise<number> =>
  (
    await database.query<{ n: number }>(
      "select count(*)::int as n from variants where model_id = $1",
      [modelId],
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

describe("POST /variants (API-CAT-09)", () => {
  it("creates an active variant at version 1 and answers with it", async () => {
    const { owner, cookie } = await actingOwner();
    const { brand, model } = await insertModel();

    const response = await routes(cookie).create({
      modelId: model.id,
      storage: " 256 GB ",
      ram: "8 GB",
      color: " Black",
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(String) as unknown,
      model,
      brand,
      storage: "256 GB",
      ram: "8 GB",
      color: "Black",
      region: "",
      code: null,
      suggestedPriceMinor: 0,
      isActive: true,
      version: 1,
    });
    expect(await variantRow(idOf(response))).toMatchObject({
      model_id: model.id,
      storage: "256 GB",
      region: "",
      code: null,
      suggested_price_minor: 0n,
      is_active: true,
      version: 1,
      created_by: owner.id,
      updated_by: owner.id,
    });
  });

  it("takes a region, a code and a suggested price, and needs no password again", async () => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();
    const code = newCode();

    const response = await routes(cookie).create({
      modelId: model.id,
      ...ATTRIBUTES,
      region: " Global ",
      code: ` ${code} `,
      suggestedPriceMinor: 4_500_000,
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ region: "Global", code, suggestedPriceMinor: 4_500_000 });
    expect(await variantRow(idOf(response))).toMatchObject({ suggested_price_minor: 4_500_000n });
  });

  it("writes the audit entry variant.create, named by the code or by the description", async () => {
    const { owner, cookie } = await actingOwner();
    const { model } = await insertModel();
    const code = newCode();

    const coded = await routes(cookie).create({
      modelId: model.id,
      ...ATTRIBUTES,
      region: "Global",
      code,
      suggestedPriceMinor: 100,
    });
    const plain = await routes(cookie).create({ modelId: model.id, ...ATTRIBUTES });

    expect(await entriesOf(idOf(coded))).toEqual([
      {
        actor_id: owner.id,
        action: "variant.create",
        reference: code,
        before: null,
        after: {
          model: model.name,
          ...ATTRIBUTES,
          region: "Global",
          code,
          suggestedPriceMinor: 100,
        },
      },
    ]);
    expect((await entriesOf(idOf(plain)))[0]).toMatchObject({
      action: "variant.create",
      reference: `${model.name} · 256 GB / Black / 8 GB`,
    });
  });

  it.each([
    ["no ROM", { storage: undefined }],
    ["no RAM", { ram: undefined }],
    ["no colour", { color: undefined }],
    ["an empty RAM", { ram: "  " }],
    ["a negative price", { suggestedPriceMinor: -1 }],
    ["a price above ৳1 crore", { suggestedPriceMinor: 1_000_000_001 }],
    ["a field it does not know", { isActive: false }],
  ])("refuses %s with 422 (TC-CAT-02)", async (_case, change) => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();

    const response = await routes(cookie).create({ modelId: model.id, ...ATTRIBUTES, ...change });

    expect(response.status).toBe(422);
    expect(await variantsOf(model.id)).toBe(0);
  });

  it.each([
    ["the same values", {}],
    ["another letter case", { storage: "256 gb", ram: "8 gb", color: "BLACK" }],
    ["spaces around them", { storage: " 256 GB ", color: "Black  " }],
  ])("refuses a combination the model already has, written with %s (TC-CAT-03)", async (_c, as) => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();
    const body = { modelId: model.id, ...ATTRIBUTES, region: "Global" };
    await routes(cookie).create(body);

    const second = await routes(cookie).create({ ...body, ...as });

    expect(second.status).toBe(409);
    expect(codeOf(second)).toBe("VARIANT_EXISTS");
    expect(await variantsOf(model.id)).toBe(1);
  });

  it("takes 'no region' as a value: with and without a region are two variants, each once", async () => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();
    const body = { modelId: model.id, ...ATTRIBUTES };

    const without = await routes(cookie).create(body);
    const withRegion = await routes(cookie).create({ ...body, region: "Global" });
    const withoutAgain = await routes(cookie).create({ ...body, region: "  " });

    expect([without.status, withRegion.status]).toEqual([201, 201]);
    expect([withoutAgain.status, codeOf(withoutAgain)]).toEqual([409, "VARIANT_EXISTS"]);
  });

  it("lets two models each have the same combination, and differing in one value is enough", async () => {
    const { cookie } = await actingOwner();
    const [one, two] = [await insertModel(), await insertModel()];

    const answers = [
      await routes(cookie).create({ modelId: one.model.id, ...ATTRIBUTES }),
      await routes(cookie).create({ modelId: two.model.id, ...ATTRIBUTES }),
      await routes(cookie).create({ modelId: one.model.id, ...ATTRIBUTES, ram: "12 GB" }),
      await routes(cookie).create({ modelId: one.model.id, ...ATTRIBUTES, color: "Blue" }),
      await routes(cookie).create({ modelId: one.model.id, ...ATTRIBUTES, storage: "512 GB" }),
    ];

    expect(answers.map((answer) => answer.status)).toEqual([201, 201, 201, 201, 201]);
  });

  it("refuses a code that is taken, whatever its letter case, and lets many have none", async () => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();
    const code = `${newCode()}x`;
    await routes(cookie).create({ modelId: model.id, ...ATTRIBUTES, code });

    const taken = await routes(cookie).create({
      modelId: model.id,
      ...ATTRIBUTES,
      color: "Blue",
      code: code.toUpperCase(),
    });
    const none = await routes(cookie).create({ modelId: model.id, ...ATTRIBUTES, color: "Red" });
    const noneAgain = await routes(cookie).create({
      modelId: model.id,
      ...ATTRIBUTES,
      color: "Green",
      code: "",
    });

    expect([taken.status, codeOf(taken)]).toEqual([409, "VARIANT_CODE_EXISTS"]);
    expect([none.status, noneAgain.status]).toEqual([201, 201]);
    expect(await variantsOf(model.id)).toBe(3);
  });

  it("refuses a model that does not exist or is switched off, on its field", async () => {
    const { cookie } = await actingOwner();
    const off = await insertModel({ is_active: false });

    for (const modelId of [newId(), off.model.id]) {
      const response = await routes(cookie).create({ modelId, ...ATTRIBUTES });

      expect(response.status).toBe(422);
      expect(fieldsOf(response)).toEqual(["modelId"]);
    }
    expect(await variantsOf(off.model.id)).toBe(0);
  });

  it("answers a repeated request with the first answer and creates nothing more", async () => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();
    const body = { modelId: model.id, ...ATTRIBUTES, suggestedPriceMinor: 990_000 };
    const key = newId();

    const first = await routes(cookie).create(body, key);
    const second = await routes(cookie).create(body, key);

    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(await variantsOf(model.id)).toBe(1);
  });

  it("needs an idempotency key", async () => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();

    const response = await server
      .http()
      .post(VARIANTS)
      .set("Cookie", cookie)
      .send({ modelId: model.id, ...ATTRIBUTES });

    expect(codeOf(response)).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(await variantsOf(model.id)).toBe(0);
  });

  it("creates one variant when the same one arrives twice at the same moment", async () => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();

    const answers = await Promise.all([
      routes(cookie).create({ modelId: model.id, ...ATTRIBUTES }),
      routes(cookie).create({ modelId: model.id, ...ATTRIBUTES, color: "black" }),
    ]);

    expect(answers.map((answer) => answer.status).toSorted()).toEqual([201, 409]);
    expect(await variantsOf(model.id)).toBe(1);
  });
});

describe("PATCH /variants/{id}: what needs no password again (API-CAT-10)", () => {
  it("changes the code, the price and the switch, each alone", async () => {
    const { owner, cookie } = await actingOwner();
    const { brand, model } = await insertModel();
    const id = await insertVariant(model.id);
    const code = newCode();

    const coded = await routes(cookie).edit(id, 1, { code });
    const priced = await routes(cookie).edit(id, 2, { suggestedPriceMinor: 1_000_000_000 });
    const off = await routes(cookie).edit(id, 3, { isActive: false });

    expect(coded.status).toBe(200);
    expect(coded.headers["etag"]).toBe('"2"');
    expect(coded.body).toEqual({
      id,
      model,
      brand,
      ...ATTRIBUTES,
      region: "",
      code,
      suggestedPriceMinor: 0,
      isActive: true,
      version: 2,
    });
    expect(priced.body).toMatchObject({ suggestedPriceMinor: 1_000_000_000, version: 3 });
    expect(off.body).toMatchObject({ isActive: false, version: 4, code });
    expect(await variantRow(id)).toMatchObject({ updated_by: owner.id, version: 4 });
  });

  it("removes a code with null or an empty one, and sets a price back to nothing", async () => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();
    const id = await insertVariant(model.id, { code: newCode(), suggested_price_minor: 500 });

    const removed = await routes(cookie).edit(id, 1, { code: "  " });
    const free = await routes(cookie).edit(id, 2, { suggestedPriceMinor: 0 });

    expect(removed.body).toMatchObject({ code: null, version: 2 });
    expect(free.body).toMatchObject({ suggestedPriceMinor: 0, version: 3 });
  });

  it("audits only what changed, money as poisha", async () => {
    const { owner, cookie } = await actingOwner();
    const { model } = await insertModel();
    const id = await insertVariant(model.id, { suggested_price_minor: 500 });
    const code = newCode();

    await routes(cookie).edit(id, 1, { code, suggestedPriceMinor: 700, isActive: true });

    expect(await entriesOf(id)).toEqual([
      {
        actor_id: owner.id,
        action: "variant.update",
        reference: code,
        before: { code: null, suggestedPriceMinor: 500 },
        after: { code, suggestedPriceMinor: 700 },
      },
    ]);
  });

  it("refuses a code another variant has, and lets a variant change the case of its own", async () => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();
    const taken = newCode();
    await insertVariant(model.id, { code: taken, color: "Blue" });
    const own = `${newCode()}a`;
    const id = await insertVariant(model.id, { code: own });

    const refused = await routes(cookie).edit(id, 1, { code: taken.toLowerCase() });
    const allowed = await routes(cookie).edit(id, 1, { code: own.toUpperCase() });

    expect([refused.status, codeOf(refused)]).toEqual([409, "VARIANT_CODE_EXISTS"]);
    expect(allowed.body).toMatchObject({ code: own.toUpperCase(), version: 2 });
  });

  it("writes nothing when nothing would change, also when the present values are named", async () => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();
    const id = await insertVariant(model.id, { region: "Global" });

    const response = await routes(cookie).edit(id, 1, {
      modelId: model.id,
      storage: " 256 GB ",
      ram: "8 GB",
      color: "Black",
      region: "Global",
      code: null,
      suggestedPriceMinor: 0,
      isActive: true,
    });

    expect(response.status).toBe(200);
    expect(response.headers["etag"]).toBe('"1"');
    expect(await variantRow(id)).toMatchObject({ version: 1, updated_by: null });
    expect(await entriesOf(id)).toEqual([]);
  });

  it("needs If-Match, and refuses a version that is not the present one", async () => {
    const { cookie } = await actingOwner();
    const id = await insertVariant((await insertModel()).model.id, { version: 2 });

    const without = await routes(cookie).edit(id, undefined, { isActive: false });
    const older = await routes(cookie).edit(id, 1, { isActive: false });
    const newer = await routes(cookie).edit(id, 3, { isActive: false });

    expect(codeOf(without)).toBe("IF_MATCH_REQUIRED");
    expect([older.status, codeOf(older)]).toEqual([412, "STALE_VERSION"]);
    expect([newer.status, codeOf(newer)]).toEqual([412, "STALE_VERSION"]);
    expect(await variantRow(id)).toMatchObject({ is_active: true, version: 2 });
  });

  it("answers 404 for a variant that does not exist, and 422 for an ID that is none", async () => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).edit(newId(), 1, { isActive: false })).status).toBe(404);
    expect((await routes(cookie).edit("not-an-id", 1, { isActive: false })).status).toBe(422);
  });

  it.each([
    ["an empty body", {}],
    ["an empty colour", { color: " " }],
    ["a price with a fraction", { suggestedPriceMinor: 0.5 }],
    ["a field it does not know", { isActive: false, attributes: "5G" }],
  ])("refuses %s with 422", async (_case, body) => {
    const { cookie } = await actingOwner();
    const id = await insertVariant((await insertModel()).model.id);

    expect((await routes(cookie).edit(id, 1, body)).status).toBe(422);
    expect(await variantRow(id)).toMatchObject({ version: 1 });
  });

  it("lets one of two edits made against the same version through", async () => {
    const { cookie } = await actingOwner();
    const id = await insertVariant((await insertModel()).model.id);

    const answers = await Promise.all([
      routes(cookie).edit(id, 1, { suggestedPriceMinor: 100 }),
      routes(cookie).edit(id, 1, { suggestedPriceMinor: 200 }),
    ]);

    expect(answers.map((answer) => answer.status).toSorted()).toEqual([200, 412]);
    expect(await variantRow(id)).toMatchObject({ version: 2 });
    expect(await entriesOf(id)).toHaveLength(1);
  });
});

describe("PATCH /variants/{id}: what a variant is (FR-CAT-008)", () => {
  const IDENTITY: [string, Body, Row][] = [
    ["the ROM", { storage: "512 GB" }, { storage: "512 GB" }],
    ["the RAM", { ram: "12 GB" }, { ram: "12 GB" }],
    ["the colour", { color: "Blue" }, { color: "Blue" }],
    ["the region", { region: "Global" }, { region: "Global" }],
    ["the letter case of the colour alone", { color: "BLACK" }, { color: "BLACK" }],
  ];

  it.each(IDENTITY)(
    "asks for the password again before changing %s, and writes nothing",
    async (_what, body) => {
      const { cookie } = await actingOwner();
      const id = await insertVariant((await insertModel()).model.id);

      const response = await routes(cookie).edit(id, 1, body);

      expect([response.status, codeOf(response)]).toEqual([403, "STEP_UP_REQUIRED"]);
      expect(await variantRow(id)).toMatchObject({ ...ATTRIBUTES, region: "", version: 1 });
      expect(await entriesOf(id)).toEqual([]);
    },
  );

  it.each(IDENTITY)("changes %s once the password was entered again", async (_what, body, row) => {
    const { owner, cookie } = await steppedUpOwner();
    const id = await insertVariant((await insertModel()).model.id);

    const response = await routes(cookie).edit(id, 1, body);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ ...body, version: 2 });
    expect(await variantRow(id)).toMatchObject({ ...row, version: 2, updated_by: owner.id });
  });

  it("asks for the password again for a move to another model, and then moves it", async () => {
    const { cookie } = await actingOwner();
    const [from, to] = [await insertModel(), await insertModel()];
    const id = await insertVariant(from.model.id);

    const before = await routes(cookie).edit(id, 1, { modelId: to.model.id });
    await routes(cookie).stepUp();
    const after = await routes(cookie).edit(id, 1, { modelId: to.model.id });

    expect([before.status, codeOf(before)]).toEqual([403, "STEP_UP_REQUIRED"]);
    expect(after.status).toBe(200);
    expect(after.body).toMatchObject({ model: to.model, brand: to.brand, version: 2 });
    expect([await variantsOf(from.model.id), await variantsOf(to.model.id)]).toEqual([0, 1]);
  });

  it("audits a change of what the variant is, the model by its name", async () => {
    const { owner, cookie } = await steppedUpOwner();
    const [from, to] = [await insertModel(), await insertModel()];
    const id = await insertVariant(from.model.id);

    await routes(cookie).edit(id, 1, { modelId: to.model.id, color: "Blue", region: "Global" });

    expect(await entriesOf(id)).toEqual([
      {
        actor_id: owner.id,
        action: "variant.update",
        reference: `${to.model.name} · 256 GB / Blue / Global / 8 GB`,
        before: { model: from.model.name, color: "Black", region: "" },
        after: { model: to.model.name, color: "Blue", region: "Global" },
      },
    ]);
  });

  it("asks again once ten minutes have passed since the password was entered", async () => {
    const { cookie } = await steppedUpOwner();
    const id = await insertVariant((await insertModel()).model.id);

    clock.advance(9 * MINUTE + 59_000);
    const inTime = await routes(cookie).edit(id, 1, { color: "Blue" });
    clock.advance(1000);
    const late = await routes(cookie).edit(id, 2, { color: "Red" });

    expect(inTime.status).toBe(200);
    expect([late.status, codeOf(late)]).toEqual([403, "STEP_UP_REQUIRED"]);
    expect(await variantRow(id)).toMatchObject({ color: "Blue", version: 2 });
  });

  it("asks for it also when the edit changes the price too: nothing of it is written", async () => {
    const { cookie } = await actingOwner();
    const id = await insertVariant((await insertModel()).model.id);

    const response = await routes(cookie).edit(id, 1, { color: "Blue", suggestedPriceMinor: 9 });

    expect(codeOf(response)).toBe("STEP_UP_REQUIRED");
    expect(await variantRow(id)).toMatchObject({ color: "Black", suggested_price_minor: 0n });
  });

  it("answers a stale version and an unknown variant before it asks for the password", async () => {
    const { cookie } = await actingOwner();
    const id = await insertVariant((await insertModel()).model.id, { version: 2 });

    expect(codeOf(await routes(cookie).edit(id, 1, { color: "Blue" }))).toBe("STALE_VERSION");
    expect((await routes(cookie).edit(newId(), 1, { color: "Blue" })).status).toBe(404);
  });

  it("does not ask staff who may not edit for a password: they are refused", async () => {
    const cookie = await staffCookie(BUYER);
    const id = await insertVariant((await insertModel()).model.id);

    expect(codeOf(await routes(cookie).edit(id, 1, { color: "Blue" }))).toBe("FORBIDDEN");
  });

  it("refuses a change into a combination the model already has (TC-CAT-03)", async () => {
    const { cookie } = await steppedUpOwner();
    const { model } = await insertModel();
    await insertVariant(model.id, { color: "Blue" });
    const id = await insertVariant(model.id);

    const response = await routes(cookie).edit(id, 1, { color: "blue" });

    expect([response.status, codeOf(response)]).toEqual([409, "VARIANT_EXISTS"]);
    expect(await variantRow(id)).toMatchObject({ color: "Black", version: 1 });
    expect(await entriesOf(id)).toEqual([]);
  });

  it("refuses a move to a model that has the combination, is switched off or does not exist", async () => {
    const { cookie } = await steppedUpOwner();
    const from = await insertModel();
    const full = await insertModel();
    await insertVariant(full.model.id);
    const off = await insertModel({ is_active: false });
    const id = await insertVariant(from.model.id);

    const clash = await routes(cookie).edit(id, 1, { modelId: full.model.id });
    const toOff = await routes(cookie).edit(id, 1, { modelId: off.model.id });
    const toNone = await routes(cookie).edit(id, 1, { modelId: newId() });

    expect([clash.status, codeOf(clash)]).toEqual([409, "VARIANT_EXISTS"]);
    expect([toOff.status, fieldsOf(toOff)]).toEqual([422, ["modelId"]]);
    expect([toNone.status, fieldsOf(toNone)]).toEqual([422, ["modelId"]]);
    expect(await variantRow(id)).toMatchObject({ model_id: from.model.id, version: 1 });
  });

  it("lets a variant of a switched-off model be edited", async () => {
    const { cookie } = await steppedUpOwner();
    const { model } = await insertModel({ is_active: false });
    const id = await insertVariant(model.id);

    const response = await routes(cookie).edit(id, 1, { modelId: model.id, color: "Blue" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ model, color: "Blue", version: 2 });
  });
});

describe("GET /variants (API-CAT-08)", () => {
  type Seeded = {
    word: string;
    a: Family;
    b: Family;
    a128: string;
    a256: string;
    b256: string;
    off: string;
    code: string;
  };

  /**
   * Two models of one brand, named with a word no other test uses, and four variants: two of the
   * first model, two of the second, of which one is switched off.
   */
  const seed = async (): Promise<Seeded> => {
    const word = `Zq${unique()}`;
    const brand = { id: newId(), name: `${word} Brand` };
    await insertRow("brands", brand);
    const model = async (name: string): Promise<Family> => {
      const row = { id: newId(), name };
      await insertRow("models", { ...row, brand_id: brand.id });
      return { brand, model: row };
    };
    const [a, b] = [await model(`${word} Aaa`), await model(`${word} Bbb`)];
    const code = `${word}-K`;
    return {
      word,
      a,
      b,
      code,
      b256: await insertVariant(b.model.id, { color: "Violet" }),
      a256: await insertVariant(a.model.id, { code, suggested_price_minor: 4_500_000 }),
      a128: await insertVariant(a.model.id, { storage: "128 GB", region: "Global" }),
      off: await insertVariant(b.model.id, { color: "Gone", is_active: false }),
    };
  };

  it("lists active variants by brand, model and attributes, with all their fields", async () => {
    const { cookie } = await actingOwner();
    const { word, a, b, a128, a256, b256, code } = await seed();

    const response = await routes(cookie).list(`?q=${word}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      items: [
        {
          id: a128,
          ...a,
          storage: "128 GB",
          ram: "8 GB",
          color: "Black",
          region: "Global",
          code: null,
          suggestedPriceMinor: 0,
          isActive: true,
          version: 1,
        },
        {
          id: a256,
          ...a,
          ...ATTRIBUTES,
          region: "",
          code,
          suggestedPriceMinor: 4_500_000,
          isActive: true,
          version: 1,
        },
        {
          id: b256,
          ...b,
          ...ATTRIBUTES,
          color: "Violet",
          region: "",
          code: null,
          suggestedPriceMinor: 0,
          isActive: true,
          version: 1,
        },
      ],
      page: 1,
      pageSize: 25,
      total: 3,
      summary: {},
    });
  });

  it("filters by model, and shows switched-off variants only when asked", async () => {
    const { cookie } = await actingOwner();
    const { a, b, a128, a256, b256, off } = await seed();

    expect(idsOf(await routes(cookie).list(`?modelId=${a.model.id}`))).toEqual([a128, a256]);
    expect(idsOf(await routes(cookie).list(`?modelId=${b.model.id}`))).toEqual([b256]);
    expect(idsOf(await routes(cookie).list(`?modelId=${b.model.id}&includeInactive=true`))).toEqual(
      [off, b256],
    );
    expect(pageOf(await routes(cookie).list(`?modelId=${newId()}`)).total).toBe(0);
  });

  it("sorts by model in either direction, and by code", async () => {
    const { cookie } = await actingOwner();
    const { word, a128, a256, b256 } = await seed();
    const sorted = async (sort: string): Promise<unknown[]> =>
      idsOf(await routes(cookie).list(`?q=${word}&sort=${sort}`));

    expect(await sorted("model")).toEqual([a128, a256, b256]);
    expect(await sorted("-model")).toEqual([b256, a128, a256]);
    // Variants without a code come after those that have one.
    expect((await sorted("code"))[0]).toBe(a256);
    expect((await sorted("-code")).at(-1)).toBe(a256);
  });

  it("searches the brand, the model, the attributes and the code, with % and _ plain", async () => {
    const { cookie } = await actingOwner();
    const { word, a, a128, a256, b256, code } = await seed();
    const odd = await insertVariant(a.model.id, { color: "50%_x" });
    await insertVariant(a.model.id, { color: "50aax" });
    const found = async (q: string): Promise<unknown[]> =>
      idsOf(await routes(cookie).list(`?q=${encodeURIComponent(q)}&pageSize=100`));

    expect(await found(code.toLowerCase())).toEqual([a256]);
    expect(await found(`${word} bbb`)).toEqual([b256]);
    expect(await found(`${word} brand`)).toEqual(expect.arrayContaining([a128, a256, b256]));
    expect(await found("50%_")).toEqual([odd]);
  });

  it("finds by an attribute within a model", async () => {
    const { cookie } = await actingOwner();
    const { a, b, a128, b256 } = await seed();

    expect(idsOf(await routes(cookie).list(`?modelId=${a.model.id}&q=128%20gb`))).toEqual([a128]);
    expect(idsOf(await routes(cookie).list(`?modelId=${a.model.id}&q=global`))).toEqual([a128]);
    expect(idsOf(await routes(cookie).list(`?modelId=${b.model.id}&q=VIOLET`))).toEqual([b256]);
  });

  it("pages, and counts every match on every page", async () => {
    const { cookie } = await actingOwner();
    const { word, b256 } = await seed();
    const query = `?q=${word}&pageSize=2`;

    const second = pageOf(await routes(cookie).list(`${query}&page=2`));

    expect(second).toMatchObject({ page: 2, pageSize: 2, total: 3 });
    expect(second.items.map((item) => item["id"])).toEqual([b256]);
    expect(pageOf(await routes(cookie).list(`${query}&page=3`))).toMatchObject({
      items: [],
      total: 3,
    });
  });

  it.each([
    "?sort=color",
    "?sort=suggestedPriceMinor",
    "?brandId=1",
    "?modelId=a55",
    "?includeInactive=1",
    "?pageSize=0",
  ])("refuses %s with 422", async (query) => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).list(query)).status).toBe(422);
  });
});

describe("GET /models/{id}: the variant table (API-CAT-06)", () => {
  it("lists the model's variants, switched-off ones too, in a fixed order", async () => {
    const { cookie } = await actingOwner();
    const { brand, model } = await insertModel();
    const other = await insertModel();
    await insertVariant(other.model.id);
    const code = newCode();
    const big = await insertVariant(model.id, { storage: "512 GB", is_active: false });
    const blue = await insertVariant(model.id, { color: "Blue", code, suggested_price_minor: 77 });
    const black = await insertVariant(model.id, { version: 3 });

    const response = await routes(cookie).model(model.id);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: model.id,
      brand,
      name: model.name,
      notes: "",
      imageFileId: null,
      isActive: true,
      version: 1,
      variantCount: 3,
      variants: [
        {
          id: black,
          ...ATTRIBUTES,
          region: "",
          code: null,
          suggestedPriceMinor: 0,
          isActive: true,
          version: 3,
        },
        {
          id: blue,
          ...ATTRIBUTES,
          color: "Blue",
          region: "",
          code,
          suggestedPriceMinor: 77,
          isActive: true,
          version: 1,
        },
        {
          id: big,
          ...ATTRIBUTES,
          storage: "512 GB",
          region: "",
          code: null,
          suggestedPriceMinor: 0,
          isActive: false,
          version: 1,
        },
      ],
    });
  });

  it("gives an empty table for a model without variants, and none in the list of models", async () => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();

    const detail = await routes(cookie).model(model.id);
    const list = await server
      .http()
      .get(`${MODELS}?q=${encodeURIComponent(model.name)}`)
      .set("Cookie", cookie);

    expect((detail.body as Item)["variants"]).toEqual([]);
    expect(pageOf(list).items).toHaveLength(1);
    expect(pageOf(list).items[0]).not.toHaveProperty("variants");
  });
});

describe("who may do what with variants (TC-CAT-06)", () => {
  it("needs a session for all three", async () => {
    const { model } = await insertModel();
    const id = await insertVariant(model.id);

    expect((await routes("").list()).status).toBe(401);
    expect((await routes("").create({ modelId: model.id, ...ATTRIBUTES })).status).toBe(401);
    expect((await routes("").edit(id, 1, { isActive: false })).status).toBe(401);
  });

  it("refuses a seller all three", async () => {
    const cookie = await staffCookie(SELLER);
    const { model } = await insertModel();
    const id = await insertVariant(model.id);

    const answers = [
      await routes(cookie).list(),
      await routes(cookie).create({ modelId: model.id, ...ATTRIBUTES, color: "Blue" }),
      await routes(cookie).edit(id, 1, { isActive: false }),
    ];

    expect(answers.map((answer) => [answer.status, codeOf(answer)])).toEqual(
      answers.map(() => [403, "FORBIDDEN"]),
    );
    expect(await variantsOf(model.id)).toBe(1);
    expect(await variantRow(id)).toMatchObject({ is_active: true, version: 1 });
  });

  it("lets staff with purchase entry read, and not create or edit", async () => {
    const cookie = await staffCookie(BUYER);
    const { model } = await insertModel();
    const id = await insertVariant(model.id);

    expect((await routes(cookie).list(`?modelId=${model.id}`)).status).toBe(200);
    expect(
      (await routes(cookie).create({ modelId: model.id, ...ATTRIBUTES, color: "Blue" })).status,
    ).toBe(403);
    expect((await routes(cookie).edit(id, 1, { isActive: false })).status).toBe(403);
    expect(await variantsOf(model.id)).toBe(1);
  });

  it("refuses a change that comes from another origin", async () => {
    const { cookie } = await actingOwner();
    const { model } = await insertModel();
    const id = await insertVariant(model.id);

    const created = await server
      .http()
      .post(VARIANTS)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.example")
      .set("Idempotency-Key", newId())
      .send({ modelId: model.id, ...ATTRIBUTES, color: "Blue" });
    const edited = await server
      .http()
      .patch(`${VARIANTS}/${id}`)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.example")
      .set("If-Match", '"1"')
      .send({ isActive: false });

    expect([created.status, edited.status]).toEqual([403, 403]);
    expect(await variantsOf(model.id)).toBe(1);
    expect(await variantRow(id)).toMatchObject({ is_active: true });
  });
});

describe("a variant is never deleted (TC-CAT-05)", () => {
  it("has no route that deletes", async () => {
    const { cookie } = await actingOwner();
    const id = await insertVariant((await insertModel()).model.id);

    const response = await server.http().delete(`${VARIANTS}/${id}`).set("Cookie", cookie);

    expect(response.status).toBe(404);
    expect(await variantRow(id)).toBeDefined();
  });

  it("cannot be deleted by the application's database role", async () => {
    const id = await insertVariant((await insertModel()).model.id);

    await expectRefused(database.query("delete from variants where id = $1", [id]), {
      code: "42501",
    });
  });
});
