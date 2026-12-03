import type { Response } from "supertest";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { startApp } from "../support/app.js";
import {
  app as database,
  expectRefused,
  insertRow,
  newId,
  newMobile,
  unique,
} from "../support/database.js";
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

// Suppliers (API-SUP-01 to 04, 08; SRS §5, FR-SUP-001, 002, FR-GEN-007 to 012, 016; TC-SUP-01,
// 02, 05; C-01, C-05, C-33). A supplier has a name and a mobile that no other supplier has. It is
// created with an idempotency key, edited against the version the user loaded, switched off and
// never deleted. Every name, mobile and address here is invented.

const SUPPLIERS = "/api/v1/suppliers";
const server = await startApp({ overrides: [[PASSWORD_HASHER, fakeHasher()]] });
const passwordHash = `fake$${PASSWORD}`;

type Body = Readonly<Record<string, unknown>>;

const routes = (
  cookie: string,
): {
  list: (query?: string) => Promise<Response>;
  lookup: (query?: string) => Promise<Response>;
  read: (id: string) => Promise<Response>;
  create: (body: Body, key?: string) => Promise<Response>;
  edit: (id: string, version: number | undefined, body: Body) => Promise<Response>;
} => ({
  list: (query = "") => server.http().get(`${SUPPLIERS}${query}`).set("Cookie", cookie).then(),
  lookup: (query = "") =>
    server.http().get(`${SUPPLIERS}/lookup${query}`).set("Cookie", cookie).then(),
  read: (id) => server.http().get(`${SUPPLIERS}/${id}`).set("Cookie", cookie).then(),
  create: (body, key = newId()) =>
    server
      .http()
      .post(SUPPLIERS)
      .set("Cookie", cookie)
      .set("Idempotency-Key", key)
      .send(body)
      .then(),
  edit: (id, version, body) => {
    const request = server.http().patch(`${SUPPLIERS}/${id}`).set("Cookie", cookie);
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

/** Names and addresses no other test uses. */
const newName = (): string => `Supplier Zq${unique()}`;
const newAddress = (): string => `${unique()} Zq Road, Dhaka`;

/** The same number as a person might type it: `+880 1712-345678`. */
const typed = (mobile: string): string => `+880 ${mobile.slice(1, 5)}-${mobile.slice(5)}`;

type NewSupplier = { name: string; phone: string; address: string };
const newSupplier = (): NewSupplier => ({
  name: newName(),
  phone: newMobile(),
  address: newAddress(),
});

type Row = Record<string, unknown>;
type Stored = NewSupplier & { id: string; code: string };

/** A supplier written straight into the database. */
const insertSupplier = async (change: Row = {}): Promise<Stored> => {
  const supplier = { id: newId(), code: `SUP-T${unique()}`, ...newSupplier() };
  await insertRow("suppliers", { ...supplier, ...change });
  return { ...supplier, ...(change as Partial<Stored>) };
};

const supplierRow = async (id: unknown): Promise<Row | undefined> =>
  (await database.query<Row>("select * from suppliers where id = $1", [id])).rows[0];

const countWhere = async (column: "name" | "phone", value: string): Promise<number> =>
  (
    await database.query<{ n: number }>(
      `select count(*)::int as n from suppliers where lower(btrim(${column})) = lower(btrim($1))`,
      [value],
    )
  ).rows[0]?.n ?? -1;

type Entry = {
  actor_id: string;
  action: string;
  entity_type: string;
  reference: string;
  before: unknown;
  after: unknown;
};

const entriesOf = async (id: unknown): Promise<Entry[]> =>
  (
    await database.query<Entry>(
      "select actor_id, action, entity_type, reference, before, after from audit_log where entity_id = $1 order by occurred_at, id",
      [id],
    )
  ).rows;

type Item = Record<string, unknown>;
type Page = { items: Item[]; page: number; pageSize: number; total: number; summary: unknown };
const pageOf = (response: Response): Page => response.body as Page;
const itemOf = (response: Response): Item => response.body as Item;
const idOf = (response: Response): string => String(itemOf(response)["id"]);
const idsOf = (response: Response): unknown[] => pageOf(response).items.map((item) => item["id"]);
const errorCodesOf = (response: Response): unknown[] =>
  ((response.body as { errors?: { code: unknown }[] }).errors ?? []).map((error) => error.code);

describe("POST /suppliers (API-SUP-02)", () => {
  it("creates an active supplier at version 1 with a SUP code, and answers with it", async () => {
    const { owner, cookie } = await actingOwner();
    const supplier = newSupplier();

    const response = await routes(cookie).create({
      name: `  ${supplier.name} `,
      phone: supplier.phone,
      address: ` ${supplier.address}  `,
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(String) as unknown,
      code: expect.stringMatching(/^SUP-\d{6,}$/) as unknown,
      ...supplier,
      contactPerson: "",
      notes: "",
      isActive: true,
      version: 1,
    });
    expect(await supplierRow(idOf(response))).toMatchObject({
      code: itemOf(response)["code"],
      name: supplier.name,
      contact_person: "",
      phone: supplier.phone,
      address: supplier.address,
      notes: "",
      is_active: true,
      version: 1,
      created_by: owner.id,
      updated_by: owner.id,
    });
  });

  it("takes a contact person and notes", async () => {
    const { cookie } = await actingOwner();

    const response = await routes(cookie).create({
      ...newSupplier(),
      contactPerson: " Mr Zq ",
      notes: " delivers on Sundays ",
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ contactPerson: "Mr Zq", notes: "delivers on Sundays" });
  });

  it("stores the mobile in one form however it was typed (FR-GEN-007)", async () => {
    const { cookie } = await actingOwner();
    const supplier = newSupplier();

    const response = await routes(cookie).create({ ...supplier, phone: typed(supplier.phone) });

    expect(response.status).toBe(201);
    expect(itemOf(response)["phone"]).toBe(supplier.phone);
    expect(await supplierRow(idOf(response))).toMatchObject({ phone: supplier.phone });
  });

  it("writes the audit entry supplier.create in the same change, under the code", async () => {
    const { owner, cookie } = await actingOwner();
    const supplier = { ...newSupplier(), contactPerson: "Mr Zq", notes: "note" };

    const response = await routes(cookie).create(supplier);

    expect(await entriesOf(idOf(response))).toEqual([
      {
        actor_id: owner.id,
        action: "supplier.create",
        entity_type: "supplier",
        reference: itemOf(response)["code"],
        before: null,
        after: supplier,
      },
    ]);
  });

  it.each([
    ["name", "name"],
    ["mobile", "phone"],
    ["address", "address"],
  ])("refuses a supplier without a %s, on that field (TC-SUP-01)", async (_case, field) => {
    const { cookie } = await actingOwner();
    const supplier = newSupplier();
    const { [field as keyof NewSupplier]: _left, ...body } = supplier;

    const response = await routes(cookie).create(body);

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual([field]);
    expect(await countWhere("name", supplier.name)).toBe(0);
    expect(await countWhere("phone", supplier.phone)).toBe(0);
  });

  it.each([
    ["one digit short", "0171234567"],
    ["of an operator that does not exist", "01212345678"],
    ["with letters", "01712E45678"],
    ["of another country", "+91 9812345678"],
  ])("refuses a mobile %s with MOBILE_INVALID (TC-SUP-01)", async (_case, phone) => {
    const { cookie } = await actingOwner();
    const supplier = newSupplier();

    const response = await routes(cookie).create({ ...supplier, phone });

    expect(response.status).toBe(422);
    expect(codeOf(response)).toBe("VALIDATION_FAILED");
    expect(fieldsOf(response)).toEqual(["phone"]);
    expect(errorCodesOf(response)).toEqual(["MOBILE_INVALID"]);
    expect(await countWhere("name", supplier.name)).toBe(0);
  });

  it.each([
    ["a name of 121 characters", { name: "n".repeat(121) }],
    ["an address of spaces only", { address: "   " }],
    ["an address of 251 characters", { address: "a".repeat(251) }],
    ["a contact person of 81 characters", { contactPerson: "c".repeat(81) }],
    ["notes of 501 characters", { notes: "x".repeat(501) }],
    ["isActive: a new supplier is active", { isActive: false }],
    ["a code of its own", { code: "SUP-999999" }],
    ["a field it does not know", { openingBalanceMinor: 100 }],
  ])("refuses %s with 422", async (_case, change) => {
    const { cookie } = await actingOwner();
    const supplier = newSupplier();

    const response = await routes(cookie).create({ ...supplier, ...change });

    expect(response.status).toBe(422);
    expect(await countWhere("phone", supplier.phone)).toBe(0);
  });

  it("refuses the mobile of another supplier, however it is typed (TC-SUP-02, C-05)", async () => {
    const { cookie } = await actingOwner();
    const first = await insertSupplier();
    const second = newSupplier();

    for (const phone of [first.phone, typed(first.phone), `88${first.phone}`]) {
      const response = await routes(cookie).create({ ...second, phone });

      expect(response.status, phone).toBe(409);
      expect(codeOf(response), phone).toBe("SUPPLIER_MOBILE_EXISTS");
    }
    expect(await countWhere("phone", first.phone)).toBe(1);
    expect(await countWhere("name", second.name)).toBe(0);
  });

  it("refuses the mobile of a supplier that is switched off: the number is still theirs", async () => {
    const { cookie } = await actingOwner();
    const off = await insertSupplier({ is_active: false });

    const response = await routes(cookie).create({ ...newSupplier(), phone: off.phone });

    expect(response.status).toBe(409);
    expect(codeOf(response)).toBe("SUPPLIER_MOBILE_EXISTS");
  });

  it("refuses the name of another supplier in any letter case and with spaces around (C-33)", async () => {
    const { cookie } = await actingOwner();
    const first = await insertSupplier();
    const off = await insertSupplier({ is_active: false });

    for (const name of [first.name, first.name.toUpperCase(), `  ${first.name.toLowerCase()} `]) {
      const response = await routes(cookie).create({ ...newSupplier(), name });

      expect(response.status, name).toBe(409);
      expect(codeOf(response), name).toBe("SUPPLIER_NAME_EXISTS");
    }
    const underOff = await routes(cookie).create({ ...newSupplier(), name: off.name });

    expect(codeOf(underOff)).toBe("SUPPLIER_NAME_EXISTS");
    expect(await countWhere("name", first.name)).toBe(1);
    expect(await countWhere("name", off.name)).toBe(1);
  });

  it("refuses once, and writes nothing, when both the mobile and the name are taken", async () => {
    const { cookie } = await actingOwner();
    const first = await insertSupplier();
    const second = await insertSupplier();
    const address = newAddress();

    const response = await routes(cookie).create({
      name: second.name,
      phone: first.phone,
      address,
    });

    expect(response.status).toBe(409);
    expect(["SUPPLIER_MOBILE_EXISTS", "SUPPLIER_NAME_EXISTS"]).toContain(codeOf(response));
    expect(
      (await database.query("select 1 from suppliers where address = $1", [address])).rowCount,
    ).toBe(0);
    expect(
      (
        await database.query(
          "select 1 from audit_log where action = 'supplier.create' and after ->> 'address' = $1",
          [address],
        )
      ).rowCount,
    ).toBe(0);
  });

  it("answers a repeated request with the first answer and creates nothing more", async () => {
    const { cookie } = await actingOwner();
    const body = newSupplier();
    const key = newId();

    const first = await routes(cookie).create(body, key);
    const second = await routes(cookie).create(body, key);

    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(await countWhere("phone", body.phone)).toBe(1);
    expect(await entriesOf(idOf(first))).toHaveLength(1);
  });

  it("needs an idempotency key", async () => {
    const { cookie } = await actingOwner();
    const body = newSupplier();

    const response = await server.http().post(SUPPLIERS).set("Cookie", cookie).send(body);

    expect(codeOf(response)).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(await countWhere("phone", body.phone)).toBe(0);
  });

  it("creates one supplier when the same mobile arrives twice at the same moment", async () => {
    const { cookie } = await actingOwner();
    const phone = newMobile();

    const answers = await Promise.all([
      routes(cookie).create({ ...newSupplier(), phone }),
      routes(cookie).create({ ...newSupplier(), phone: typed(phone) }),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect(answers.map(codeOf)).toContain("SUPPLIER_MOBILE_EXISTS");
    expect(await countWhere("phone", phone)).toBe(1);
  });

  it("creates one supplier when the same name arrives twice at the same moment", async () => {
    const { cookie } = await actingOwner();
    const name = newName();

    const answers = await Promise.all([
      routes(cookie).create({ ...newSupplier(), name }),
      routes(cookie).create({ ...newSupplier(), name: name.toUpperCase() }),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect(answers.map(codeOf)).toContain("SUPPLIER_NAME_EXISTS");
    expect(await countWhere("name", name)).toBe(1);
  });

  it("gives suppliers created at the same moment each a code of its own", async () => {
    const { cookie } = await actingOwner();

    const answers = await Promise.all(
      Array.from({ length: 6 }, () => routes(cookie).create(newSupplier())),
    );
    const codes = answers.map((answer) => itemOf(answer)["code"]);

    expect(answers.map((answer) => answer.status)).toEqual(answers.map(() => 201));
    expect(new Set(codes).size).toBe(6);
    for (const code of codes) {
      expect(code).toMatch(/^SUP-\d{6,}$/);
    }
  });
});

describe("PATCH /suppliers/{id} (API-SUP-04)", () => {
  it("renames a supplier, raises the version and says who did it", async () => {
    const { owner, cookie } = await actingOwner();
    const stored = await insertSupplier();
    const name = newName();

    const response = await routes(cookie).edit(stored.id, 1, { name: ` ${name} ` });

    expect(response.status).toBe(200);
    expect(response.headers["etag"]).toBe('"2"');
    expect(response.body).toEqual({
      id: stored.id,
      code: stored.code,
      name,
      contactPerson: "",
      phone: stored.phone,
      address: stored.address,
      notes: "",
      isActive: true,
      version: 2,
    });
    expect(await supplierRow(stored.id)).toMatchObject({
      name,
      code: stored.code,
      version: 2,
      updated_by: owner.id,
      created_by: null,
    });
  });

  it("changes the contact person, the mobile, the address, the notes and the switch, each alone", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertSupplier();
    const phone = newMobile();
    const address = newAddress();

    const answers = [
      await routes(cookie).edit(stored.id, 1, { contactPerson: "Mr Zq" }),
      await routes(cookie).edit(stored.id, 2, { phone: typed(phone) }),
      await routes(cookie).edit(stored.id, 3, { address }),
      await routes(cookie).edit(stored.id, 4, { notes: "pays on time" }),
      await routes(cookie).edit(stored.id, 5, { isActive: false }),
      await routes(cookie).edit(stored.id, 6, { isActive: true }),
    ];

    expect(answers.map((answer) => answer.status)).toEqual(answers.map(() => 200));
    expect(await supplierRow(stored.id)).toMatchObject({
      name: stored.name,
      contact_person: "Mr Zq",
      phone,
      address,
      notes: "pays on time",
      is_active: true,
      version: 7,
    });
  });

  it("audits only what changed, before and after, under the code", async () => {
    const { owner, cookie } = await actingOwner();
    const stored = await insertSupplier({ notes: "old note" });
    const phone = newMobile();

    await routes(cookie).edit(stored.id, 1, { phone, notes: "new note", name: stored.name });
    await routes(cookie).edit(stored.id, 2, { isActive: false });

    expect(await entriesOf(stored.id)).toEqual([
      {
        actor_id: owner.id,
        action: "supplier.update",
        entity_type: "supplier",
        reference: stored.code,
        before: { phone: stored.phone, notes: "old note" },
        after: { phone, notes: "new note" },
      },
      {
        actor_id: owner.id,
        action: "supplier.update",
        entity_type: "supplier",
        reference: stored.code,
        before: { isActive: true },
        after: { isActive: false },
      },
    ]);
  });

  it("refuses the mobile of another supplier, and changes nothing", async () => {
    const { cookie } = await actingOwner();
    const other = await insertSupplier();
    const stored = await insertSupplier();

    const response = await routes(cookie).edit(stored.id, 1, { phone: typed(other.phone) });

    expect(response.status).toBe(409);
    expect(codeOf(response)).toBe("SUPPLIER_MOBILE_EXISTS");
    expect(await supplierRow(stored.id)).toMatchObject({ phone: stored.phone, version: 1 });
    expect(await entriesOf(stored.id)).toEqual([]);
  });

  it("refuses the name of another supplier, and lets a supplier change the case of its own", async () => {
    const { cookie } = await actingOwner();
    const other = await insertSupplier();
    const stored = await insertSupplier();

    const taken = await routes(cookie).edit(stored.id, 1, { name: other.name.toUpperCase() });
    const own = await routes(cookie).edit(stored.id, 1, { name: stored.name.toUpperCase() });

    expect(taken.status).toBe(409);
    expect(codeOf(taken)).toBe("SUPPLIER_NAME_EXISTS");
    expect(own.status).toBe(200);
    expect(await supplierRow(stored.id)).toMatchObject({
      name: stored.name.toUpperCase(),
      version: 2,
    });
  });

  it("writes nothing when nothing would change, also when the own mobile is typed another way", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertSupplier({ contact_person: "Mr Zq", notes: "note" });

    const response = await routes(cookie).edit(stored.id, 1, {
      name: ` ${stored.name} `,
      contactPerson: "Mr Zq",
      phone: typed(stored.phone),
      address: stored.address,
      notes: "note",
      isActive: true,
    });

    expect(response.status).toBe(200);
    expect(response.headers["etag"]).toBe('"1"');
    expect(itemOf(response)["version"]).toBe(1);
    expect(await supplierRow(stored.id)).toMatchObject({ version: 1, updated_by: null });
    expect(await entriesOf(stored.id)).toEqual([]);
  });

  it("needs If-Match, and refuses a version that is not the present one", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertSupplier({ version: 3 });

    const without = await routes(cookie).edit(stored.id, undefined, { notes: "x" });
    const stale = await routes(cookie).edit(stored.id, 2, { notes: "x" });
    const ahead = await routes(cookie).edit(stored.id, 4, { notes: "x" });

    expect(codeOf(without)).toBe("IF_MATCH_REQUIRED");
    expect([stale.status, codeOf(stale)]).toEqual([412, "STALE_VERSION"]);
    expect([ahead.status, codeOf(ahead)]).toEqual([412, "STALE_VERSION"]);
    expect(await supplierRow(stored.id)).toMatchObject({ notes: "", version: 3 });
  });

  it("answers 404 for a supplier that does not exist, and 422 for an ID that is none", async () => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).edit(newId(), 1, { notes: "x" })).status).toBe(404);
    expect((await routes(cookie).edit("not-an-id", 1, { notes: "x" })).status).toBe(422);
  });

  it.each([
    ["an empty body", {}],
    ["an empty name", { name: "  " }],
    ["an empty address", { address: "" }],
    ["an invalid mobile", { phone: "0171234" }],
    ["a code: it never changes", { code: "SUP-000001" }],
    ["a version in the body", { notes: "x", version: 9 }],
    ["a field it does not know", { notes: "x", email: "a@b.example" }],
  ])("refuses %s with 422, and changes nothing", async (_case, body) => {
    const { cookie } = await actingOwner();
    const stored = await insertSupplier();

    const response = await routes(cookie).edit(stored.id, 1, body);

    expect(response.status).toBe(422);
    expect(await supplierRow(stored.id)).toMatchObject({ version: 1, code: stored.code });
  });

  it("lets one of two edits made against the same version through", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertSupplier();

    const answers = await Promise.all([
      routes(cookie).edit(stored.id, 1, { notes: "first" }),
      routes(cookie).edit(stored.id, 1, { notes: "second" }),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 412]);
    expect(await supplierRow(stored.id)).toMatchObject({ version: 2 });
    expect(await entriesOf(stored.id)).toHaveLength(1);
  });
});

describe("GET /suppliers (API-SUP-01)", () => {
  /** Three suppliers that share a word in their address, the second switched off. */
  const three = async (): Promise<{ tag: string; all: Stored[] }> => {
    const tag = `Zqtag${unique()}`;
    const all = [
      await insertSupplier({ name: `Alpha ${tag}`, address: `1 ${tag} Road` }),
      await insertSupplier({ name: `bravo ${tag}`, address: `2 ${tag} Road`, is_active: false }),
      await insertSupplier({ name: `Charlie ${tag}`, address: `3 ${tag} Road` }),
    ];
    return { tag, all };
  };

  it("lists suppliers of every status by name, with all their fields", async () => {
    const { cookie } = await actingOwner();
    const { tag, all } = await three();

    const response = await routes(cookie).list(`?q=${tag}`);

    expect(response.status).toBe(200);
    expect(pageOf(response)).toMatchObject({ page: 1, pageSize: 25, total: 3, summary: {} });
    expect(pageOf(response).items).toEqual(
      all.map((supplier, index) => ({
        id: supplier.id,
        code: supplier.code,
        name: supplier.name,
        contactPerson: "",
        phone: supplier.phone,
        address: supplier.address,
        notes: "",
        isActive: index !== 1,
        version: 1,
      })),
    );
  });

  it("filters by status", async () => {
    const { cookie } = await actingOwner();
    const { tag, all } = await three();
    const [alpha, bravo, charlie] = all.map((supplier) => supplier.id);

    expect(idsOf(await routes(cookie).list(`?q=${tag}&status=active`))).toEqual([alpha, charlie]);
    expect(idsOf(await routes(cookie).list(`?q=${tag}&status=inactive`))).toEqual([bravo]);
    expect(pageOf(await routes(cookie).list(`?q=${tag}&status=inactive`)).total).toBe(1);
  });

  it("sorts by name in either direction, whatever the letter case", async () => {
    const { cookie } = await actingOwner();
    const { tag, all } = await three();
    const ids = all.map((supplier) => supplier.id);

    expect(idsOf(await routes(cookie).list(`?q=${tag}&sort=name`))).toEqual(ids);
    expect(idsOf(await routes(cookie).list(`?q=${tag}&sort=-name`))).toEqual(ids.toReversed());
  });

  it("sorts by code in the order the codes were given", async () => {
    const { cookie } = await actingOwner();
    const tag = `Zqtag${unique()}`;
    const created: string[] = [];
    for (const name of [`Zulu ${tag}`, `Alpha ${tag}`, `Mike ${tag}`]) {
      created.push(idOf(await routes(cookie).create({ ...newSupplier(), name })));
    }

    expect(idsOf(await routes(cookie).list(`?q=${tag}&sort=code`))).toEqual(created);
    expect(idsOf(await routes(cookie).list(`?q=${tag}&sort=-code`))).toEqual(created.toReversed());
  });

  it("searches the name, the mobile and the address", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertSupplier();
    const find = async (text: string): Promise<unknown[]> =>
      idsOf(await routes(cookie).list(`?q=${encodeURIComponent(text)}`));

    expect(await find(stored.name.toUpperCase())).toEqual([stored.id]);
    expect(await find(stored.phone)).toEqual([stored.id]);
    expect(await find(stored.address.toLowerCase())).toEqual([stored.id]);
    expect(await find(`${stored.name} nothing`)).toEqual([]);
  });

  it("finds a mobile typed with the country code, spaces and hyphens", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertSupplier();
    const find = async (text: string): Promise<unknown[]> =>
      idsOf(await routes(cookie).list(`?q=${encodeURIComponent(text)}`));

    expect(await find(typed(stored.phone))).toEqual([stored.id]);
    expect(await find(`88${stored.phone}`)).toEqual([stored.id]);
    expect(await find(`${stored.phone.slice(0, 5)} ${stored.phone.slice(5)}`)).toEqual([stored.id]);
  });

  it("does not search the contact person, the notes or the code", async () => {
    const { cookie } = await actingOwner();
    const word = `Zqhidden${unique()}`;
    const stored = await insertSupplier({ contact_person: word, notes: `${word} note` });

    expect(pageOf(await routes(cookie).list(`?q=${word}`)).total).toBe(0);
    expect(pageOf(await routes(cookie).list(`?q=${stored.code}`)).total).toBe(0);
  });

  it("takes % and _ in the search as plain characters", async () => {
    const { cookie } = await actingOwner();
    const tag = `Zqtag${unique()}`;
    const percent = await insertSupplier({ name: `50% ${tag}` });
    const underscore = await insertSupplier({ name: `a_b ${tag}` });
    await insertSupplier({ name: `50x ${tag}` });
    await insertSupplier({ name: `axb ${tag}` });

    expect(idsOf(await routes(cookie).list(`?q=${encodeURIComponent(`50% ${tag}`)}`))).toEqual([
      percent.id,
    ]);
    expect(idsOf(await routes(cookie).list(`?q=${encodeURIComponent(`a_b ${tag}`)}`))).toEqual([
      underscore.id,
    ]);
  });

  it("pages, and counts every match on every page", async () => {
    const { cookie } = await actingOwner();
    const { tag, all } = await three();

    const first = await routes(cookie).list(`?q=${tag}&pageSize=2`);
    const second = await routes(cookie).list(`?q=${tag}&pageSize=2&page=2`);
    const beyond = await routes(cookie).list(`?q=${tag}&pageSize=2&page=9`);

    expect(idsOf(first)).toEqual([all[0]?.id, all[1]?.id]);
    expect(idsOf(second)).toEqual([all[2]?.id]);
    expect([pageOf(first).total, pageOf(second).total, pageOf(beyond).total]).toEqual([3, 3, 3]);
    expect(idsOf(beyond)).toEqual([]);
  });

  it.each([
    ["a status that is none", "?status=all"],
    ["the switch of the catalog lists", "?includeInactive=true"],
    ["a sort by mobile", "?sort=phone"],
    ["a sort by notes", "?sort=notes"],
    ["a filter it does not know", "?supplierId=1"],
    ["page 0", "?page=0"],
    ["a page size of 101", "?pageSize=101"],
  ])("refuses %s with 422", async (_case, query) => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).list(query)).status).toBe(422);
  });
});

describe("GET /suppliers/{id} (API-SUP-03)", () => {
  it("gives one supplier with its version as ETag", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertSupplier({ contact_person: "Mr Zq", notes: "note", version: 4 });

    const response = await routes(cookie).read(stored.id);

    expect(response.status).toBe(200);
    expect(response.headers["etag"]).toBe('"4"');
    expect(response.body).toEqual({
      id: stored.id,
      code: stored.code,
      name: stored.name,
      contactPerson: "Mr Zq",
      phone: stored.phone,
      address: stored.address,
      notes: "note",
      isActive: true,
      version: 4,
    });
  });

  it("shows a supplier that is switched off (FR-SUP-005)", async () => {
    const { cookie } = await actingOwner();
    const off = await insertSupplier({ is_active: false });

    const response = await routes(cookie).read(off.id);

    expect(response.status).toBe(200);
    expect(itemOf(response)["isActive"]).toBe(false);
  });

  it("answers 404 for a supplier that does not exist, and 422 for an ID that is none", async () => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).read(newId())).status).toBe(404);
    expect((await routes(cookie).read("not-an-id")).status).toBe(422);
  });
});

describe("GET /suppliers/lookup (API-SUP-08)", () => {
  it("gives staff with purchase entry the active suppliers: id, name, mobile and address only", async () => {
    const cookie = await staffCookie(BUYER);
    const tag = `Zqtag${unique()}`;
    const beta = await insertSupplier({
      name: `Beta ${tag}`,
      contact_person: "Mr Hidden",
      notes: "hidden note",
    });
    const alpha = await insertSupplier({ name: `alpha ${tag}` });
    await insertSupplier({ name: `Gone ${tag}`, is_active: false });

    const response = await routes(cookie).lookup(`?q=${tag}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      items: [alpha, beta].map((supplier) => ({
        id: supplier.id,
        name: supplier.name,
        phone: supplier.phone,
        address: supplier.address,
      })),
      page: 1,
      pageSize: 25,
      total: 2,
      summary: {},
    });
    expect(JSON.stringify(response.body)).not.toContain("hidden");
    expect(JSON.stringify(response.body)).not.toContain("Hidden");
    expect(JSON.stringify(response.body)).not.toContain(beta.code);
  });

  it("never gives a supplier that is switched off, whatever is asked", async () => {
    const { cookie } = await actingOwner();
    const off = await insertSupplier({ is_active: false });

    const byName = await routes(cookie).lookup(`?q=${encodeURIComponent(off.name)}`);
    const byMobile = await routes(cookie).lookup(`?q=${off.phone}`);

    expect([pageOf(byName).total, pageOf(byMobile).total]).toEqual([0, 0]);
  });

  it("searches the name, the mobile however typed, and the address; sorts by name; pages", async () => {
    const { cookie } = await actingOwner();
    const tag = `Zqtag${unique()}`;
    const first = await insertSupplier({ name: `Alpha ${tag}`, address: `1 ${tag} Road` });
    const second = await insertSupplier({ name: `Bravo ${tag}`, address: `2 ${tag} Road` });
    const find = async (query: string): Promise<unknown[]> =>
      idsOf(await routes(cookie).lookup(query));

    expect(await find(`?q=${encodeURIComponent(`bravo ${tag}`)}`)).toEqual([second.id]);
    expect(await find(`?q=${encodeURIComponent(typed(first.phone))}`)).toEqual([first.id]);
    expect(await find(`?q=${encodeURIComponent(`2 ${tag}`)}`)).toEqual([second.id]);
    expect(await find(`?q=${tag}&sort=-name`)).toEqual([second.id, first.id]);
    expect(await find(`?q=${tag}&pageSize=1&page=2`)).toEqual([second.id]);
    expect(pageOf(await routes(cookie).lookup(`?q=${tag}&pageSize=1`)).total).toBe(2);
  });

  it.each([
    ["a status", "?status=inactive"],
    ["a sort by code", "?sort=code"],
    ["the switch of the catalog lists", "?includeInactive=true"],
  ])("refuses %s with 422: the lookup has active suppliers and four fields", async (_c, query) => {
    const cookie = await staffCookie(BUYER);

    expect((await routes(cookie).lookup(query)).status).toBe(422);
  });

  it("is not read as a supplier's ID", async () => {
    const { cookie } = await actingOwner();

    const response = await routes(cookie).lookup("?pageSize=1");

    expect(response.status).toBe(200);
    expect(pageOf(response).pageSize).toBe(1);
  });
});

describe("who may do what with suppliers (TC-SUP-05)", () => {
  it("needs a session for all five", async () => {
    const stored = await insertSupplier();

    expect((await routes("").list()).status).toBe(401);
    expect((await routes("").lookup()).status).toBe(401);
    expect((await routes("").read(stored.id)).status).toBe(401);
    expect((await routes("").create(newSupplier())).status).toBe(401);
    expect((await routes("").edit(stored.id, 1, { isActive: false })).status).toBe(401);
  });

  it("refuses a seller all five: suppliers are not theirs to see", async () => {
    const cookie = await staffCookie(SELLER);
    const stored = await insertSupplier();
    const body = newSupplier();

    const answers = [
      await routes(cookie).list(),
      await routes(cookie).lookup(),
      await routes(cookie).read(stored.id),
      await routes(cookie).create(body),
      await routes(cookie).edit(stored.id, 1, { isActive: false }),
    ];

    expect(answers.map((answer) => [answer.status, codeOf(answer)])).toEqual(
      answers.map(() => [403, "FORBIDDEN"]),
    );
    expect(JSON.stringify(answers.map((answer) => answer.body as unknown))).not.toContain(
      stored.name,
    );
    expect(await countWhere("phone", body.phone)).toBe(0);
    expect(await supplierRow(stored.id)).toMatchObject({ is_active: true, version: 1 });
  });

  it("gives staff with purchase entry the lookup and nothing else", async () => {
    const cookie = await staffCookie(BUYER);
    const stored = await insertSupplier();
    const body = newSupplier();

    expect((await routes(cookie).lookup("?pageSize=1")).status).toBe(200);
    expect((await routes(cookie).list()).status).toBe(403);
    expect((await routes(cookie).read(stored.id)).status).toBe(403);
    expect((await routes(cookie).create(body)).status).toBe(403);
    expect((await routes(cookie).edit(stored.id, 1, { isActive: false })).status).toBe(403);
    expect(await countWhere("phone", body.phone)).toBe(0);
    expect(await supplierRow(stored.id)).toMatchObject({ is_active: true, version: 1 });
  });

  it("lets a holder of cost.view read and list, and not look up, create or edit", async () => {
    const cookie = await staffCookie(["sales.create", "cost.view"]);
    const stored = await insertSupplier();

    expect((await routes(cookie).list("?pageSize=1")).status).toBe(200);
    expect((await routes(cookie).read(stored.id)).status).toBe(200);
    expect((await routes(cookie).lookup()).status).toBe(403);
    expect((await routes(cookie).create(newSupplier())).status).toBe(403);
    expect((await routes(cookie).edit(stored.id, 1, { isActive: false })).status).toBe(403);
  });

  it("answers one who may edit but not see costs without the contact person, notes and code", async () => {
    const cookie = await staffCookie(["sales.create", "catalog.manage"]);
    const body = { ...newSupplier(), contactPerson: "Mr Hidden", notes: "hidden note" };

    const created = await routes(cookie).create(body);
    const edited = await routes(cookie).edit(idOf(created), 1, { isActive: false });

    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      id: expect.any(String) as unknown,
      name: body.name,
      phone: body.phone,
      address: body.address,
      isActive: true,
      version: 1,
    });
    expect(edited.status).toBe(200);
    expect(edited.headers["etag"]).toBe('"2"');
    expect(edited.body).toEqual({ ...(created.body as object), isActive: false, version: 2 });
    expect((await routes(cookie).read(idOf(created))).status).toBe(403);
    expect(await supplierRow(idOf(created))).toMatchObject({
      contact_person: "Mr Hidden",
      notes: "hidden note",
    });
  });

  it("refuses a change that comes from another origin", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertSupplier();
    const body = newSupplier();

    const created = await server
      .http()
      .post(SUPPLIERS)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.example")
      .set("Idempotency-Key", newId())
      .send(body);
    const edited = await server
      .http()
      .patch(`${SUPPLIERS}/${stored.id}`)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.example")
      .set("If-Match", '"1"')
      .send({ isActive: false });

    expect([created.status, edited.status]).toEqual([403, 403]);
    expect(await countWhere("phone", body.phone)).toBe(0);
    expect(await supplierRow(stored.id)).toMatchObject({ is_active: true });
  });
});

describe("a supplier is never deleted (FR-GEN-009)", () => {
  it("has no route that deletes", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertSupplier();

    const response = await server.http().delete(`${SUPPLIERS}/${stored.id}`).set("Cookie", cookie);

    expect(response.status).toBe(404);
    expect(await supplierRow(stored.id)).toBeDefined();
  });

  it("cannot be deleted by the application's database role", async () => {
    const stored = await insertSupplier();

    await expectRefused(database.query("delete from suppliers where id = $1", [stored.id]), {
      code: "42501",
    });
  });
});
