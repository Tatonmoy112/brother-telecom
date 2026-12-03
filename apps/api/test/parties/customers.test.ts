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

// Customers (API-CUS-01 to 04; SRS §9, FR-CUS-001, 002, FR-GEN-007 to 012, 016; TC-CUS-01 to 04;
// C-01, C-05). A customer is known by the mobile: no other customer has it, and names may repeat.
// Anyone who sells may create and edit a customer; only an Owner switches one off or on. A
// customer is never deleted. Every name, mobile, address and email here is invented.

const CUSTOMERS = "/api/v1/customers";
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
  list: (query = "") => server.http().get(`${CUSTOMERS}${query}`).set("Cookie", cookie).then(),
  read: (id) => server.http().get(`${CUSTOMERS}/${id}`).set("Cookie", cookie).then(),
  create: (body, key = newId()) =>
    server
      .http()
      .post(CUSTOMERS)
      .set("Cookie", cookie)
      .set("Idempotency-Key", key)
      .send(body)
      .then(),
  edit: (id, version, body) => {
    const request = server.http().patch(`${CUSTOMERS}/${id}`).set("Cookie", cookie);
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

type Staff = { readonly id: string; readonly cookie: string };

/** A signed-in staff user holding the given permissions. */
const actingStaff = async (permissions: readonly string[]): Promise<Staff> => {
  const staff = await createUser({ passwordHash, permissions });
  return {
    id: staff.id,
    cookie: cookieOf(await signIn(server, { login: staff.login, password: PASSWORD })),
  };
};

const SELLER = ["sales.create"];
/** Everything a staff account can be given. It is still not an Owner. */
const EVERY_PERMISSION = [
  "sales.create",
  "purchase.create",
  "catalog.manage",
  "inventory.adjust",
  "sales.refund",
  "cost.view",
  "reports.view",
  "settings.manage",
  "users.manage",
];

/** Names and addresses no other test uses. */
const newName = (): string => `Customer Zq${unique()}`;
const newAddress = (): string => `${unique()} Zq Lane, Dhaka`;
const newEmail = (): string => `zq${unique()}@shop.example`;

/** The same number as a person might type it: `+880 1712-345678`. */
const typed = (mobile: string): string => `+880 ${mobile.slice(1, 5)}-${mobile.slice(5)}`;

type NewCustomer = { name: string; phone: string; address: string };
const newCustomer = (): NewCustomer => ({
  name: newName(),
  phone: newMobile(),
  address: newAddress(),
});

type Row = Record<string, unknown>;
type Stored = NewCustomer & { id: string; code: string };

/** A customer written straight into the database. */
const insertCustomer = async (change: Row = {}): Promise<Stored> => {
  const customer = { id: newId(), code: `CUS-T${unique()}`, ...newCustomer() };
  await insertRow("customers", { ...customer, ...change });
  return { ...customer, ...(change as Partial<Stored>) };
};

/** A customer as redaction leaves it (FR-CUS-005): no address, email or notes, and switched off. */
const insertRedacted = (): Promise<Stored> =>
  insertCustomer({
    address: "",
    is_active: false,
    redacted_at: new Date(),
    redaction_reason: "Asked at the counter",
  });

const customerRow = async (id: unknown): Promise<Row | undefined> =>
  (await database.query<Row>("select * from customers where id = $1", [id])).rows[0];

const countWhere = async (column: "name" | "phone", value: string): Promise<number> =>
  (
    await database.query<{ n: number }>(
      `select count(*)::int as n from customers where ${column} = $1`,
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

describe("POST /customers (API-CUS-02)", () => {
  it("creates an active customer at version 1 with a CUS code, and answers with it", async () => {
    const { owner, cookie } = await actingOwner();
    const customer = newCustomer();

    const response = await routes(cookie).create({
      name: `  ${customer.name} `,
      phone: customer.phone,
      address: ` ${customer.address}  `,
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(String) as unknown,
      code: expect.stringMatching(/^CUS-\d{6,}$/) as unknown,
      ...customer,
      email: null,
      notes: "",
      isActive: true,
      version: 1,
    });
    expect(await customerRow(idOf(response))).toMatchObject({
      code: itemOf(response)["code"],
      name: customer.name,
      phone: customer.phone,
      email: null,
      address: customer.address,
      notes: "",
      is_active: true,
      version: 1,
      redacted_at: null,
      created_by: owner.id,
      updated_by: owner.id,
    });
  });

  it("takes an email and notes", async () => {
    const { cookie } = await actingOwner();
    const email = newEmail();

    const response = await routes(cookie).create({
      ...newCustomer(),
      email: ` ${email} `,
      notes: " prefers black phones ",
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ email, notes: "prefers black phones" });
    expect(await customerRow(idOf(response))).toMatchObject({ email });
  });

  it("lets a seller create a customer, and records the seller (FR-CUS-001)", async () => {
    const staff = await actingStaff(SELLER);
    const customer = newCustomer();

    const response = await routes(staff.cookie).create(customer);

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ ...customer, isActive: true, version: 1 });
    expect(await customerRow(idOf(response))).toMatchObject({ created_by: staff.id });
    expect((await entriesOf(idOf(response))).map((entry) => entry.actor_id)).toEqual([staff.id]);
  });

  it("stores the mobile in one form however it was typed (FR-GEN-007, TC-CUS-01)", async () => {
    const { cookie } = await actingOwner();
    const customer = newCustomer();

    const response = await routes(cookie).create({ ...customer, phone: typed(customer.phone) });

    expect(response.status).toBe(201);
    expect(itemOf(response)["phone"]).toBe(customer.phone);
    expect(await customerRow(idOf(response))).toMatchObject({ phone: customer.phone });
  });

  it("writes the audit entry customer.create in the same change, under the code", async () => {
    const { owner, cookie } = await actingOwner();
    const customer = { ...newCustomer(), email: newEmail(), notes: "note" };

    const response = await routes(cookie).create(customer);

    expect(await entriesOf(idOf(response))).toEqual([
      {
        actor_id: owner.id,
        action: "customer.create",
        entity_type: "customer",
        reference: itemOf(response)["code"],
        before: null,
        after: customer,
      },
    ]);
  });

  it.each([
    ["name", "name"],
    ["mobile", "phone"],
    ["address", "address"],
  ])("refuses a customer without a %s, on that field (TC-CUS-03, C-01)", async (_case, field) => {
    const { cookie } = await actingOwner();
    const customer = newCustomer();
    const { [field as keyof NewCustomer]: _left, ...body } = customer;

    const response = await routes(cookie).create(body);

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual([field]);
    expect(await countWhere("name", customer.name)).toBe(0);
    expect(await countWhere("phone", customer.phone)).toBe(0);
  });

  it.each([
    ["one digit short", "0171234567"],
    ["of an operator that does not exist", "01212345678"],
    ["with letters", "01712E45678"],
    ["of another country", "+91 9812345678"],
  ])("refuses a mobile %s with MOBILE_INVALID (TC-CUS-01)", async (_case, phone) => {
    const { cookie } = await actingOwner();
    const customer = newCustomer();

    const response = await routes(cookie).create({ ...customer, phone });

    expect(response.status).toBe(422);
    expect(codeOf(response)).toBe("VALIDATION_FAILED");
    expect(fieldsOf(response)).toEqual(["phone"]);
    expect(errorCodesOf(response)).toEqual(["MOBILE_INVALID"]);
    expect(await countWhere("name", customer.name)).toBe(0);
  });

  it.each([
    ["without an @", "zq.shop.example"],
    ["without a dot after the @", "zq@shop"],
    ["with a space", "zq buyer@shop.example"],
    ["that is empty", ""],
  ])("refuses an email %s, on the email (TC-CUS-03)", async (_case, email) => {
    const { cookie } = await actingOwner();
    const customer = newCustomer();

    const response = await routes(cookie).create({ ...customer, email });

    expect(response.status).toBe(422);
    expect(fieldsOf(response)).toEqual(["email"]);
    expect(await countWhere("phone", customer.phone)).toBe(0);
  });

  it.each([
    ["a name of 121 characters", { name: "n".repeat(121) }],
    ["an address of spaces only", { address: "   " }],
    ["an address of 251 characters", { address: "a".repeat(251) }],
    ["notes of 501 characters", { notes: "x".repeat(501) }],
    ["isActive: a new customer is active", { isActive: false }],
    ["a code of its own", { code: "CUS-999999" }],
    ["a field it does not know", { creditLimitMinor: 100 }],
  ])("refuses %s with 422", async (_case, change) => {
    const { cookie } = await actingOwner();
    const customer = newCustomer();

    const response = await routes(cookie).create({ ...customer, ...change });

    expect(response.status).toBe(422);
    expect(await countWhere("phone", customer.phone)).toBe(0);
  });

  it("refuses the mobile of another customer, however it is typed (TC-CUS-02, C-05)", async () => {
    const { cookie } = await actingOwner();
    const first = await insertCustomer();
    const second = newCustomer();

    for (const phone of [first.phone, typed(first.phone), `88${first.phone}`]) {
      const response = await routes(cookie).create({ ...second, phone });

      expect(response.status, phone).toBe(409);
      expect(codeOf(response), phone).toBe("CUSTOMER_MOBILE_EXISTS");
    }
    expect(await countWhere("phone", first.phone)).toBe(1);
    expect(await countWhere("name", second.name)).toBe(0);
  });

  it("refuses the mobile of a customer that is switched off or redacted: the number is still theirs", async () => {
    const { cookie } = await actingOwner();
    const off = await insertCustomer({ is_active: false });
    const redacted = await insertRedacted();

    const underOff = await routes(cookie).create({ ...newCustomer(), phone: off.phone });
    const underRedacted = await routes(cookie).create({ ...newCustomer(), phone: redacted.phone });

    expect([underOff.status, codeOf(underOff)]).toEqual([409, "CUSTOMER_MOBILE_EXISTS"]);
    expect([underRedacted.status, codeOf(underRedacted)]).toEqual([409, "CUSTOMER_MOBILE_EXISTS"]);
  });

  it("refuses a taken mobile without saying whose it is, and writes no audit entry", async () => {
    const { cookie } = await actingOwner();
    const first = await insertCustomer();
    const address = newAddress();

    const response = await routes(cookie).create({ ...newCustomer(), phone: first.phone, address });

    expect(response.status).toBe(409);
    expect(JSON.stringify(response.body)).not.toContain(first.name);
    expect(JSON.stringify(response.body)).not.toContain(first.id);
    expect(
      (
        await database.query(
          "select 1 from audit_log where action = 'customer.create' and after ->> 'address' = $1",
          [address],
        )
      ).rowCount,
    ).toBe(0);
  });

  it("lets two customers have one name, in any letter case (TC-CUS-02)", async () => {
    const { cookie } = await actingOwner();
    const first = await insertCustomer();

    const same = await routes(cookie).create({ ...newCustomer(), name: first.name });
    const capitals = await routes(cookie).create({
      ...newCustomer(),
      name: first.name.toUpperCase(),
    });

    expect([same.status, capitals.status]).toEqual([201, 201]);
    expect(await countWhere("name", first.name)).toBe(2);
  });

  it("lets two customers have one email and one address", async () => {
    const { cookie } = await actingOwner();
    const email = newEmail();
    const address = newAddress();

    const first = await routes(cookie).create({ ...newCustomer(), email, address });
    const second = await routes(cookie).create({ ...newCustomer(), email, address });

    expect([first.status, second.status]).toEqual([201, 201]);
  });

  it("answers a repeated request with the first answer and creates nothing more", async () => {
    const { cookie } = await actingOwner();
    const body = newCustomer();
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
    const body = newCustomer();

    const response = await server.http().post(CUSTOMERS).set("Cookie", cookie).send(body);

    expect(codeOf(response)).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(await countWhere("phone", body.phone)).toBe(0);
  });

  it("creates one customer when the same mobile arrives twice at the same moment", async () => {
    const { cookie } = await actingOwner();
    const phone = newMobile();

    const answers = await Promise.all([
      routes(cookie).create({ ...newCustomer(), phone }),
      routes(cookie).create({ ...newCustomer(), phone: typed(phone) }),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect(answers.map(codeOf)).toContain("CUSTOMER_MOBILE_EXISTS");
    expect(await countWhere("phone", phone)).toBe(1);
  });

  it("gives customers created at the same moment each a code of its own", async () => {
    const { cookie } = await actingOwner();

    const answers = await Promise.all(
      Array.from({ length: 6 }, () => routes(cookie).create(newCustomer())),
    );
    const codes = answers.map((answer) => itemOf(answer)["code"]);

    expect(answers.map((answer) => answer.status)).toEqual(answers.map(() => 201));
    expect(new Set(codes).size).toBe(6);
    for (const code of codes) {
      expect(code).toMatch(/^CUS-\d{6,}$/);
    }
  });
});

describe("PATCH /customers/{id} (API-CUS-04)", () => {
  it("renames a customer, raises the version and says who did it", async () => {
    const { owner, cookie } = await actingOwner();
    const stored = await insertCustomer();
    const name = newName();

    const response = await routes(cookie).edit(stored.id, 1, { name: ` ${name} ` });

    expect(response.status).toBe(200);
    expect(response.headers["etag"]).toBe('"2"');
    expect(response.body).toEqual({
      id: stored.id,
      code: stored.code,
      name,
      phone: stored.phone,
      email: null,
      address: stored.address,
      notes: "",
      isActive: true,
      version: 2,
    });
    expect(await customerRow(stored.id)).toMatchObject({
      name,
      code: stored.code,
      version: 2,
      updated_by: owner.id,
      created_by: null,
    });
  });

  it("changes the mobile, the email, the address and the notes, each alone", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();
    const phone = newMobile();
    const email = newEmail();
    const address = newAddress();

    const answers = [
      await routes(cookie).edit(stored.id, 1, { phone: typed(phone) }),
      await routes(cookie).edit(stored.id, 2, { email }),
      await routes(cookie).edit(stored.id, 3, { address }),
      await routes(cookie).edit(stored.id, 4, { notes: "comes on Fridays" }),
    ];

    expect(answers.map((answer) => answer.status)).toEqual(answers.map(() => 200));
    expect(await customerRow(stored.id)).toMatchObject({
      name: stored.name,
      phone,
      email,
      address,
      notes: "comes on Fridays",
      is_active: true,
      version: 5,
    });
  });

  it("removes the email with null, and leaves it alone when it is not named", async () => {
    const { cookie } = await actingOwner();
    const email = newEmail();
    const stored = await insertCustomer({ email });

    const kept = await routes(cookie).edit(stored.id, 1, { notes: "x" });
    const removed = await routes(cookie).edit(stored.id, 2, { email: null });

    expect(itemOf(kept)["email"]).toBe(email);
    expect(removed.status).toBe(200);
    expect(itemOf(removed)["email"]).toBeNull();
    expect(await customerRow(stored.id)).toMatchObject({ email: null, notes: "x", version: 3 });
  });

  it("lets a seller edit a customer, and records the seller (FR-CUS-001)", async () => {
    const staff = await actingStaff(SELLER);
    const stored = await insertCustomer();
    const address = newAddress();

    const response = await routes(staff.cookie).edit(stored.id, 1, { address });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ address, version: 2 });
    expect(await customerRow(stored.id)).toMatchObject({ address, updated_by: staff.id });
    expect((await entriesOf(stored.id)).map((entry) => entry.actor_id)).toEqual([staff.id]);
  });

  it("audits only what changed, before and after, under the code", async () => {
    const { owner, cookie } = await actingOwner();
    const stored = await insertCustomer({ notes: "old note" });
    const phone = newMobile();
    const email = newEmail();

    await routes(cookie).edit(stored.id, 1, { phone, notes: "new note", name: stored.name });
    await routes(cookie).edit(stored.id, 2, { email });
    await routes(cookie).edit(stored.id, 3, { email: null, isActive: false });

    expect(await entriesOf(stored.id)).toEqual([
      {
        actor_id: owner.id,
        action: "customer.update",
        entity_type: "customer",
        reference: stored.code,
        before: { phone: stored.phone, notes: "old note" },
        after: { phone, notes: "new note" },
      },
      {
        actor_id: owner.id,
        action: "customer.update",
        entity_type: "customer",
        reference: stored.code,
        before: { email: null },
        after: { email },
      },
      {
        actor_id: owner.id,
        action: "customer.update",
        entity_type: "customer",
        reference: stored.code,
        before: { email, isActive: true },
        after: { email: null, isActive: false },
      },
    ]);
  });

  it("refuses the mobile of another customer, and changes nothing", async () => {
    const { cookie } = await actingOwner();
    const other = await insertCustomer();
    const stored = await insertCustomer();

    const response = await routes(cookie).edit(stored.id, 1, { phone: typed(other.phone) });

    expect(response.status).toBe(409);
    expect(codeOf(response)).toBe("CUSTOMER_MOBILE_EXISTS");
    expect(await customerRow(stored.id)).toMatchObject({ phone: stored.phone, version: 1 });
    expect(await entriesOf(stored.id)).toEqual([]);
  });

  it("lets a customer take the name of another", async () => {
    const { cookie } = await actingOwner();
    const other = await insertCustomer();
    const stored = await insertCustomer();

    const response = await routes(cookie).edit(stored.id, 1, { name: other.name });

    expect(response.status).toBe(200);
    expect(await countWhere("name", other.name)).toBe(2);
  });

  it("writes nothing when nothing would change, also when the own mobile is typed another way", async () => {
    const { cookie } = await actingOwner();
    const email = newEmail();
    const stored = await insertCustomer({ email, notes: "note" });

    const response = await routes(cookie).edit(stored.id, 1, {
      name: ` ${stored.name} `,
      phone: typed(stored.phone),
      email,
      address: stored.address,
      notes: "note",
      isActive: true,
    });

    expect(response.status).toBe(200);
    expect(response.headers["etag"]).toBe('"1"');
    expect(itemOf(response)["version"]).toBe(1);
    expect(await customerRow(stored.id)).toMatchObject({ version: 1, updated_by: null });
    expect(await entriesOf(stored.id)).toEqual([]);
  });

  it("writes nothing when the email that is not there is removed", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();

    const response = await routes(cookie).edit(stored.id, 1, { email: null });

    expect(response.status).toBe(200);
    expect(await customerRow(stored.id)).toMatchObject({ version: 1 });
    expect(await entriesOf(stored.id)).toEqual([]);
  });

  it("needs If-Match, and refuses a version that is not the present one", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer({ version: 3 });

    const without = await routes(cookie).edit(stored.id, undefined, { notes: "x" });
    const stale = await routes(cookie).edit(stored.id, 2, { notes: "x" });
    const ahead = await routes(cookie).edit(stored.id, 4, { notes: "x" });

    expect(codeOf(without)).toBe("IF_MATCH_REQUIRED");
    expect([stale.status, codeOf(stale)]).toEqual([412, "STALE_VERSION"]);
    expect([ahead.status, codeOf(ahead)]).toEqual([412, "STALE_VERSION"]);
    expect(await customerRow(stored.id)).toMatchObject({ notes: "", version: 3 });
  });

  it("answers 404 for a customer that does not exist, and 422 for an ID that is none", async () => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).edit(newId(), 1, { notes: "x" })).status).toBe(404);
    expect((await routes(cookie).edit("not-an-id", 1, { notes: "x" })).status).toBe(422);
  });

  it.each([
    ["an empty body", {}],
    ["an empty name", { name: "  " }],
    ["an empty address", { address: "" }],
    ["an invalid mobile", { phone: "0171234" }],
    ["an email that is none", { email: "zq@shop" }],
    ["a code: it never changes", { code: "CUS-000001" }],
    ["a version in the body", { notes: "x", version: 9 }],
    ["a field it does not know", { notes: "x", contactPerson: "Mr Zq" }],
  ])("refuses %s with 422, and changes nothing", async (_case, body) => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();

    const response = await routes(cookie).edit(stored.id, 1, body);

    expect(response.status).toBe(422);
    expect(await customerRow(stored.id)).toMatchObject({ version: 1, code: stored.code });
  });

  it("lets one of two edits made against the same version through", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();

    const answers = await Promise.all([
      routes(cookie).edit(stored.id, 1, { notes: "first" }),
      routes(cookie).edit(stored.id, 1, { notes: "second" }),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 412]);
    expect(await customerRow(stored.id)).toMatchObject({ version: 2 });
    expect(await entriesOf(stored.id)).toHaveLength(1);
  });
});

describe("only an Owner switches a customer off or on (TC-CUS-04; document 09 §3.1)", () => {
  it("lets an Owner switch a customer off and on again", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();

    const off = await routes(cookie).edit(stored.id, 1, { isActive: false });
    const on = await routes(cookie).edit(stored.id, 2, { isActive: true });

    expect([off.status, itemOf(off)["isActive"]]).toEqual([200, false]);
    expect([on.status, itemOf(on)["isActive"]]).toEqual([200, true]);
    expect(await customerRow(stored.id)).toMatchObject({ is_active: true, version: 3 });
  });

  it("refuses a seller who switches a customer off, and writes nothing", async () => {
    const staff = await actingStaff(SELLER);
    const stored = await insertCustomer();

    const response = await routes(staff.cookie).edit(stored.id, 1, { isActive: false });

    expect([response.status, codeOf(response)]).toEqual([403, "FORBIDDEN"]);
    expect(await customerRow(stored.id)).toMatchObject({ is_active: true, version: 1 });
    expect(await entriesOf(stored.id)).toEqual([]);
  });

  it("refuses a seller who switches a customer on", async () => {
    const staff = await actingStaff(SELLER);
    const off = await insertCustomer({ is_active: false });

    const response = await routes(staff.cookie).edit(off.id, 1, { isActive: true });

    expect([response.status, codeOf(response)]).toEqual([403, "FORBIDDEN"]);
    expect(await customerRow(off.id)).toMatchObject({ is_active: false, version: 1 });
  });

  it("refuses the whole edit when the switch is one of its changes", async () => {
    const staff = await actingStaff(SELLER);
    const stored = await insertCustomer();

    const response = await routes(staff.cookie).edit(stored.id, 1, {
      notes: "slipped in",
      isActive: false,
    });

    expect(response.status).toBe(403);
    expect(await customerRow(stored.id)).toMatchObject({ notes: "", is_active: true, version: 1 });
    expect(await entriesOf(stored.id)).toEqual([]);
  });

  it("takes the present value of the switch from a seller as no change", async () => {
    const staff = await actingStaff(SELLER);
    const stored = await insertCustomer();
    const off = await insertCustomer({ is_active: false });

    const edited = await routes(staff.cookie).edit(stored.id, 1, { notes: "kept", isActive: true });
    const editedOff = await routes(staff.cookie).edit(off.id, 1, {
      notes: "kept",
      isActive: false,
    });

    expect([edited.status, editedOff.status]).toEqual([200, 200]);
    expect(await customerRow(stored.id)).toMatchObject({ notes: "kept", is_active: true });
    expect(await customerRow(off.id)).toMatchObject({ notes: "kept", is_active: false });
    expect((await entriesOf(stored.id)).map((entry) => entry.after)).toEqual([{ notes: "kept" }]);
  });

  it("refuses staff who hold every permission: the switch goes by role", async () => {
    const staff = await actingStaff(EVERY_PERMISSION);
    const stored = await insertCustomer();

    const response = await routes(staff.cookie).edit(stored.id, 1, { isActive: false });

    expect([response.status, codeOf(response)]).toEqual([403, "FORBIDDEN"]);
    expect(await customerRow(stored.id)).toMatchObject({ is_active: true, version: 1 });
  });

  it("lets a seller edit a customer that is switched off, without switching it on", async () => {
    const staff = await actingStaff(SELLER);
    const off = await insertCustomer({ is_active: false });
    const address = newAddress();

    const response = await routes(staff.cookie).edit(off.id, 1, { address });

    expect(response.status).toBe(200);
    expect(await customerRow(off.id)).toMatchObject({ address, is_active: false, version: 2 });
  });

  it("answers a stale version before it looks at the switch", async () => {
    const staff = await actingStaff(SELLER);
    const stored = await insertCustomer({ version: 2 });

    const response = await routes(staff.cookie).edit(stored.id, 1, { isActive: false });

    expect([response.status, codeOf(response)]).toEqual([412, "STALE_VERSION"]);
  });
});

describe("a redacted customer (FR-CUS-005, 006): restoring it comes with redaction", () => {
  it("is listed and read like any other, with nothing in the cleared fields", async () => {
    const { cookie } = await actingOwner();
    const redacted = await insertRedacted();
    const expected = {
      id: redacted.id,
      code: redacted.code,
      name: redacted.name,
      phone: redacted.phone,
      email: null,
      address: "",
      notes: "",
      isActive: false,
      version: 1,
    };

    const read = await routes(cookie).read(redacted.id);
    const listed = await routes(cookie).list(`?q=${redacted.phone}&status=inactive`);

    expect(read.status).toBe(200);
    expect(read.body).toEqual(expected);
    expect(pageOf(listed).items).toEqual([expected]);
  });

  it.each([
    ["a new address", { address: "1 Zq Lane" }],
    ["a new name", { name: "Zq Another" }],
    ["notes", { notes: "back again" }],
    ["an email", { email: "zq@shop.example" }],
    ["the switch", { isActive: true }],
  ])("refuses an Owner's edit of it with %s, and writes nothing", async (_case, body) => {
    const { cookie } = await actingOwner();
    const redacted = await insertRedacted();

    const response = await routes(cookie).edit(redacted.id, 1, body);

    expect([response.status, codeOf(response)]).toEqual([403, "FORBIDDEN"]);
    expect(await customerRow(redacted.id)).toMatchObject({
      name: redacted.name,
      address: "",
      email: null,
      notes: "",
      is_active: false,
      version: 1,
    });
    expect((await customerRow(redacted.id))?.["redacted_at"]).not.toBeNull();
    expect(await entriesOf(redacted.id)).toEqual([]);
  });

  it("refuses a seller's edit of it", async () => {
    const staff = await actingStaff(SELLER);
    const redacted = await insertRedacted();

    const response = await routes(staff.cookie).edit(redacted.id, 1, { address: "1 Zq Lane" });

    expect([response.status, codeOf(response)]).toEqual([403, "FORBIDDEN"]);
    expect(await customerRow(redacted.id)).toMatchObject({ address: "", version: 1 });
  });
});

describe("GET /customers (API-CUS-01)", () => {
  /** Three customers that share a word in their address, the second switched off. */
  const three = async (): Promise<{ tag: string; all: Stored[] }> => {
    const tag = `Zqtag${unique()}`;
    const all = [
      await insertCustomer({ name: `Alpha ${tag}`, address: `1 ${tag} Lane` }),
      await insertCustomer({ name: `bravo ${tag}`, address: `2 ${tag} Lane`, is_active: false }),
      await insertCustomer({ name: `Charlie ${tag}`, address: `3 ${tag} Lane` }),
    ];
    return { tag, all };
  };

  it("lists customers of every status by name, with all their fields", async () => {
    const { cookie } = await actingOwner();
    const { tag, all } = await three();

    const response = await routes(cookie).list(`?q=${tag}`);

    expect(response.status).toBe(200);
    expect(pageOf(response)).toMatchObject({ page: 1, pageSize: 25, total: 3, summary: {} });
    expect(pageOf(response).items).toEqual(
      all.map((customer, index) => ({
        id: customer.id,
        code: customer.code,
        name: customer.name,
        phone: customer.phone,
        email: null,
        address: customer.address,
        notes: "",
        isActive: index !== 1,
        version: 1,
      })),
    );
  });

  it("gives a seller the same list with the same fields (document 09 §3)", async () => {
    const { cookie } = await actingOwner();
    const staff = await actingStaff(SELLER);
    const email = newEmail();
    const stored = await insertCustomer({ email, notes: "likes blue" });

    const asOwner = await routes(cookie).list(`?q=${stored.phone}`);
    const asSeller = await routes(staff.cookie).list(`?q=${stored.phone}`);

    expect(asSeller.status).toBe(200);
    expect(asSeller.body).toEqual(asOwner.body);
    expect(pageOf(asSeller).items[0]).toMatchObject({ email, notes: "likes blue" });
  });

  it("filters by status", async () => {
    const { cookie } = await actingOwner();
    const { tag, all } = await three();
    const [alpha, bravo, charlie] = all.map((customer) => customer.id);

    expect(idsOf(await routes(cookie).list(`?q=${tag}&status=active`))).toEqual([alpha, charlie]);
    expect(idsOf(await routes(cookie).list(`?q=${tag}&status=inactive`))).toEqual([bravo]);
    expect(pageOf(await routes(cookie).list(`?q=${tag}&status=inactive`)).total).toBe(1);
  });

  it("sorts by name in either direction, whatever the letter case", async () => {
    const { cookie } = await actingOwner();
    const { tag, all } = await three();
    const ids = all.map((customer) => customer.id);

    expect(idsOf(await routes(cookie).list(`?q=${tag}&sort=name`))).toEqual(ids);
    expect(idsOf(await routes(cookie).list(`?q=${tag}&sort=-name`))).toEqual(ids.toReversed());
  });

  it("keeps customers of one name in one order from page to page", async () => {
    const { cookie } = await actingOwner();
    const tag = `Zqtag${unique()}`;
    for (let index = 0; index < 5; index += 1) {
      await insertCustomer({ name: `Same ${tag}` });
    }

    const pages = [
      await routes(cookie).list(`?q=${tag}&pageSize=2`),
      await routes(cookie).list(`?q=${tag}&pageSize=2&page=2`),
      await routes(cookie).list(`?q=${tag}&pageSize=2&page=3`),
    ];
    const seen = pages.flatMap(idsOf);

    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
  });

  it("sorts by code in the order the codes were given", async () => {
    const { cookie } = await actingOwner();
    const tag = `Zqtag${unique()}`;
    const created: string[] = [];
    for (const name of [`Zulu ${tag}`, `Alpha ${tag}`, `Mike ${tag}`]) {
      created.push(idOf(await routes(cookie).create({ ...newCustomer(), name })));
    }

    expect(idsOf(await routes(cookie).list(`?q=${tag}&sort=code`))).toEqual(created);
    expect(idsOf(await routes(cookie).list(`?q=${tag}&sort=-code`))).toEqual(created.toReversed());
  });

  it("searches the name, the mobile and the address (FR-CUS-002)", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();
    const find = async (text: string): Promise<unknown[]> =>
      idsOf(await routes(cookie).list(`?q=${encodeURIComponent(text)}`));

    expect(await find(stored.name.toUpperCase())).toEqual([stored.id]);
    expect(await find(stored.phone)).toEqual([stored.id]);
    expect(await find(stored.phone.slice(3))).toEqual([stored.id]);
    expect(await find(stored.address.toLowerCase())).toEqual([stored.id]);
    expect(await find(`${stored.name} nothing`)).toEqual([]);
  });

  it("finds a mobile typed with the country code, spaces and hyphens", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();
    const find = async (text: string): Promise<unknown[]> =>
      idsOf(await routes(cookie).list(`?q=${encodeURIComponent(text)}`));

    expect(await find(typed(stored.phone))).toEqual([stored.id]);
    expect(await find(`88${stored.phone}`)).toEqual([stored.id]);
    expect(await find(`${stored.phone.slice(0, 5)} ${stored.phone.slice(5)}`)).toEqual([stored.id]);
  });

  it("does not search the email, the notes or the code", async () => {
    const { cookie } = await actingOwner();
    const word = `zqhidden${unique()}`;
    const stored = await insertCustomer({ email: `${word}@shop.example`, notes: `${word} note` });

    expect(pageOf(await routes(cookie).list(`?q=${word}`)).total).toBe(0);
    expect(pageOf(await routes(cookie).list(`?q=${stored.code}`)).total).toBe(0);
  });

  it("takes % and _ in the search as plain characters", async () => {
    const { cookie } = await actingOwner();
    const tag = `Zqtag${unique()}`;
    const percent = await insertCustomer({ name: `50% ${tag}` });
    const underscore = await insertCustomer({ name: `a_b ${tag}` });
    await insertCustomer({ name: `50x ${tag}` });
    await insertCustomer({ name: `axb ${tag}` });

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
    ["a status that is none", "?status=redacted"],
    ["the switch of the catalog lists", "?includeInactive=true"],
    ["a sort by mobile", "?sort=phone"],
    ["a sort by email", "?sort=email"],
    ["a filter it does not know", "?customerId=1"],
    ["page 0", "?page=0"],
    ["a page size of 101: the list cannot be taken in one request (TC-CUS-08)", "?pageSize=101"],
  ])("refuses %s with 422", async (_case, query) => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).list(query)).status).toBe(422);
  });
});

describe("GET /customers/{id} (API-CUS-03)", () => {
  it("gives one customer with its version as ETag", async () => {
    const { cookie } = await actingOwner();
    const email = newEmail();
    const stored = await insertCustomer({ email, notes: "note", version: 4 });

    const response = await routes(cookie).read(stored.id);

    expect(response.status).toBe(200);
    expect(response.headers["etag"]).toBe('"4"');
    expect(response.body).toEqual({
      id: stored.id,
      code: stored.code,
      name: stored.name,
      phone: stored.phone,
      email,
      address: stored.address,
      notes: "note",
      isActive: true,
      version: 4,
    });
  });

  it("gives a seller the same customer", async () => {
    const { cookie } = await actingOwner();
    const staff = await actingStaff(SELLER);
    const stored = await insertCustomer({ notes: "note" });

    const asSeller = await routes(staff.cookie).read(stored.id);

    expect(asSeller.status).toBe(200);
    expect(asSeller.body).toEqual((await routes(cookie).read(stored.id)).body);
  });

  it("shows a customer that is switched off", async () => {
    const { cookie } = await actingOwner();
    const off = await insertCustomer({ is_active: false });

    const response = await routes(cookie).read(off.id);

    expect(response.status).toBe(200);
    expect(itemOf(response)["isActive"]).toBe(false);
  });

  it("answers 404 for a customer that does not exist, and 422 for an ID that is none", async () => {
    const { cookie } = await actingOwner();

    expect((await routes(cookie).read(newId())).status).toBe(404);
    expect((await routes(cookie).read("not-an-id")).status).toBe(422);
  });
});

describe("who may do what with customers (FR-CUS-001; document 09 §3)", () => {
  it("needs a session for all four", async () => {
    const stored = await insertCustomer();

    expect((await routes("").list()).status).toBe(401);
    expect((await routes("").read(stored.id)).status).toBe(401);
    expect((await routes("").create(newCustomer())).status).toBe(401);
    expect((await routes("").edit(stored.id, 1, { notes: "x" })).status).toBe(401);
  });

  it.each([
    ["purchase entry only", ["purchase.create"]],
    ["the catalog only", ["catalog.manage"]],
    ["every permission but selling", EVERY_PERMISSION.filter((p) => p !== "sales.create")],
  ])("refuses staff with %s all four: customers go with selling", async (_case, permissions) => {
    const staff = await actingStaff(permissions);
    const stored = await insertCustomer();
    const body = newCustomer();

    const answers = [
      await routes(staff.cookie).list(),
      await routes(staff.cookie).read(stored.id),
      await routes(staff.cookie).create(body),
      await routes(staff.cookie).edit(stored.id, 1, { notes: "x" }),
    ];

    expect(answers.map((answer) => [answer.status, codeOf(answer)])).toEqual(
      answers.map(() => [403, "FORBIDDEN"]),
    );
    expect(JSON.stringify(answers.map((answer) => answer.body as unknown))).not.toContain(
      stored.name,
    );
    expect(await countWhere("phone", body.phone)).toBe(0);
    expect(await customerRow(stored.id)).toMatchObject({ notes: "", version: 1 });
  });

  it("refuses a change that comes from another origin", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();
    const body = newCustomer();

    const created = await server
      .http()
      .post(CUSTOMERS)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.example")
      .set("Idempotency-Key", newId())
      .send(body);
    const edited = await server
      .http()
      .patch(`${CUSTOMERS}/${stored.id}`)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.example")
      .set("If-Match", '"1"')
      .send({ notes: "x" });

    expect([created.status, edited.status]).toEqual([403, 403]);
    expect(await countWhere("phone", body.phone)).toBe(0);
    expect(await customerRow(stored.id)).toMatchObject({ notes: "" });
  });
});

describe("a customer is never deleted (FR-GEN-009)", () => {
  it("has no route that deletes", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();

    const response = await server.http().delete(`${CUSTOMERS}/${stored.id}`).set("Cookie", cookie);

    expect(response.status).toBe(404);
    expect(await customerRow(stored.id)).toBeDefined();
  });

  it("cannot be deleted by the application's database role", async () => {
    const stored = await insertCustomer();

    await expectRefused(database.query("delete from customers where id = $1", [stored.id]), {
      code: "42501",
    });
  });
});
