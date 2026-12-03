import type { Response } from "supertest";
import { describe, expect, it } from "vitest";

import { PASSWORD_HASHER } from "../../src/modules/iam/iam.tokens.js";
import { startApp } from "../support/app.js";
import { app as database, insertRow, newId, newMobile, unique } from "../support/database.js";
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

// Redacting a customer and restoring a redacted one (API-CUS-08, API-CUS-04; SRS FR-CUS-005 to
// 007; TC-CUS-07; document 09 §3.1, §8). When a person asks for their details to be removed, an
// Owner clears the address, the email and the notes; the name and the mobile stay, so the
// customer's invoices can still be found. The audit entry of a redaction names the fields and
// never their former values. Every name, mobile, address and email here is invented.

const CUSTOMERS = "/api/v1/customers";
const server = await startApp({ overrides: [[PASSWORD_HASHER, fakeHasher()]] });
const passwordHash = `fake$${PASSWORD}`;

type Body = Readonly<Record<string, unknown>>;
type Sent = { readonly version?: number | undefined; readonly key?: string | undefined };

const routes = (
  cookie: string,
): {
  list: (query?: string) => Promise<Response>;
  read: (id: string) => Promise<Response>;
  create: (body: Body) => Promise<Response>;
  edit: (id: string, version: number, body: Body) => Promise<Response>;
  redact: (id: string, body: Body, sent?: Sent) => Promise<Response>;
  stepUp: () => Promise<Response>;
} => ({
  list: (query = "") => server.http().get(`${CUSTOMERS}${query}`).set("Cookie", cookie).then(),
  read: (id) => server.http().get(`${CUSTOMERS}/${id}`).set("Cookie", cookie).then(),
  create: (body) =>
    server
      .http()
      .post(CUSTOMERS)
      .set("Cookie", cookie)
      .set("Idempotency-Key", newId())
      .send(body)
      .then(),
  edit: (id, version, body) =>
    server
      .http()
      .patch(`${CUSTOMERS}/${id}`)
      .set("Cookie", cookie)
      .set("If-Match", `"${String(version)}"`)
      .send(body)
      .then(),
  // `version: undefined` and `key: undefined` leave the header out; left out, they are 1 and new.
  redact: (id, body, sent = {}) => {
    const version = "version" in sent ? sent.version : 1;
    const key = "key" in sent ? sent.key : newId();
    let request = server.http().post(`${CUSTOMERS}/${id}/redact`).set("Cookie", cookie);
    if (version !== undefined) {
      request = request.set("If-Match", `"${String(version)}"`);
    }
    if (key !== undefined) {
      request = request.set("Idempotency-Key", key);
    }
    return request.send(body).then();
  },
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
    cookie: await signInOwner(server, owner, { password: PASSWORD, now: new Date() }),
  };
};

/** A signed-in Owner whose password was entered again just now. */
const steppedUpOwner = async (): Promise<Acting> => {
  const acting = await actingOwner();
  expect((await routes(acting.cookie).stepUp()).status).toBe(204);
  return acting;
};

/** A signed-in staff user holding the given permissions, the password entered again. */
const steppedUpStaff = async (permissions: readonly string[]): Promise<string> => {
  const staff = await createUser({ passwordHash, permissions });
  const cookie = cookieOf(await signIn(server, { login: staff.login, password: PASSWORD }));
  expect((await routes(cookie).stepUp()).status).toBe(204);
  return cookie;
};

const SELLER = ["sales.create"];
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

const REASON = { reason: "Asked at the counter to be removed" };

type Row = Record<string, unknown>;
type Stored = {
  id: string;
  code: string;
  name: string;
  phone: string;
  address: string;
  email: string;
  notes: string;
};

/** A customer with every personal detail filled in, written straight into the database. */
const insertCustomer = async (change: Row = {}): Promise<Stored> => {
  const tag = unique();
  const customer = {
    id: newId(),
    code: `CUS-T${tag}`,
    name: `Customer Zq${tag}`,
    phone: newMobile(),
    address: `${tag} Zqaddress Lane, Dhaka`,
    email: `zqmail${tag}@shop.example`,
    notes: `zqnote ${tag}`,
  };
  await insertRow("customers", { ...customer, ...change });
  return { ...customer, ...(change as Partial<Stored>) };
};

/** A customer as redaction leaves it. */
const insertRedacted = (change: Row = {}): Promise<Stored> =>
  insertCustomer({
    address: "",
    email: null,
    notes: "",
    is_active: false,
    redacted_at: new Date("2026-11-01T06:00:00.000Z"),
    redaction_reason: "Asked by phone",
    ...change,
  });

const customerRow = async (id: unknown): Promise<Row | undefined> =>
  (await database.query<Row>("select * from customers where id = $1", [id])).rows[0];

type Entry = {
  actor_id: string;
  action: string;
  entity_type: string;
  reference: string;
  reason: string;
  before: unknown;
  after: unknown;
};

const entriesOf = async (id: unknown): Promise<Entry[]> =>
  (
    await database.query<Entry>(
      "select actor_id, action, entity_type, reference, reason, before, after from audit_log where entity_id = $1 order by occurred_at, id",
      [id],
    )
  ).rows;

type Item = Record<string, unknown>;
const itemOf = (response: Response): Item => response.body as Item;
const itemsOf = (response: Response): Item[] => (response.body as { items: Item[] }).items;

/** The row of a customer no redaction has touched. */
const UNTOUCHED = { is_active: true, redacted_at: null, redaction_reason: null, version: 1 };

describe("POST /customers/{id}/redact (API-CUS-08, FR-CUS-005)", () => {
  it("clears the address, the email and the notes, switches the customer off and keeps the rest", async () => {
    const { owner, cookie } = await steppedUpOwner();
    const stored = await insertCustomer();
    const before = Date.now();

    const response = await routes(cookie).redact(stored.id, REASON);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: stored.id,
      code: stored.code,
      name: stored.name,
      phone: stored.phone,
      email: null,
      address: "",
      notes: "",
      isActive: false,
      redactedAt: expect.any(String) as unknown,
      version: 2,
    });
    expect(Date.parse(String(itemOf(response)["redactedAt"]))).toBeGreaterThanOrEqual(
      before - 5_000,
    );
    expect(await customerRow(stored.id)).toMatchObject({
      code: stored.code,
      name: stored.name,
      phone: stored.phone,
      email: null,
      address: "",
      notes: "",
      is_active: false,
      redaction_reason: REASON.reason,
      version: 2,
      updated_by: owner.id,
    });
    expect((await customerRow(stored.id))?.["redacted_at"]).toBeInstanceOf(Date);
  });

  it("trims the reason", async () => {
    const { cookie } = await steppedUpOwner();
    const stored = await insertCustomer();

    await routes(cookie).redact(stored.id, { reason: "  Asked in writing \n" });

    expect(await customerRow(stored.id)).toMatchObject({ redaction_reason: "Asked in writing" });
  });

  it("redacts a customer that is switched off, and one that has no email or notes", async () => {
    const { cookie } = await steppedUpOwner();
    const off = await insertCustomer({ is_active: false });
    const bare = await insertCustomer({ email: null, notes: "" });

    const answers = [
      await routes(cookie).redact(off.id, REASON),
      await routes(cookie).redact(bare.id, REASON),
    ];

    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect(await customerRow(off.id)).toMatchObject({ address: "", is_active: false, version: 2 });
    expect(await customerRow(bare.id)).toMatchObject({ address: "", is_active: false, version: 2 });
  });

  it("answers a repeated request with the first answer, and redacts and records once", async () => {
    const { cookie } = await steppedUpOwner();
    const stored = await insertCustomer();
    const key = newId();

    const first = await routes(cookie).redact(stored.id, REASON, { key });
    const second = await routes(cookie).redact(stored.id, REASON, { key });

    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(await customerRow(stored.id)).toMatchObject({ version: 2 });
    expect(await entriesOf(stored.id)).toHaveLength(1);
  });

  it("changes nothing on a customer that is redacted already, and records nothing more", async () => {
    const { cookie } = await steppedUpOwner();
    const redacted = await insertRedacted();

    const response = await routes(cookie).redact(redacted.id, { reason: "Asked again" });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      redactedAt: "2026-11-01T06:00:00.000Z",
      isActive: false,
      version: 1,
    });
    expect(await customerRow(redacted.id)).toMatchObject({
      redaction_reason: "Asked by phone",
      version: 1,
      updated_by: null,
    });
    expect(await entriesOf(redacted.id)).toEqual([]);
  });

  it("needs If-Match, and refuses a version that is not the present one", async () => {
    const { cookie } = await steppedUpOwner();
    const stored = await insertCustomer({ version: 3 });

    const without = await routes(cookie).redact(stored.id, REASON, { version: undefined });
    const stale = await routes(cookie).redact(stored.id, REASON, { version: 2 });
    const ahead = await routes(cookie).redact(stored.id, REASON, { version: 4 });

    expect(codeOf(without)).toBe("IF_MATCH_REQUIRED");
    expect([stale.status, codeOf(stale)]).toEqual([412, "STALE_VERSION"]);
    expect([ahead.status, codeOf(ahead)]).toEqual([412, "STALE_VERSION"]);
    expect(await customerRow(stored.id)).toMatchObject({ ...UNTOUCHED, version: 3 });
    expect(await entriesOf(stored.id)).toEqual([]);
  });

  it("needs an idempotency key", async () => {
    const { cookie } = await steppedUpOwner();
    const stored = await insertCustomer();

    const response = await routes(cookie).redact(stored.id, REASON, { key: undefined });

    expect(codeOf(response)).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(await customerRow(stored.id)).toMatchObject(UNTOUCHED);
  });

  it.each([
    ["no reason", {}],
    ["an empty reason", { reason: "" }],
    ["a reason of spaces only", { reason: "   " }],
    ["a reason of 301 characters", { reason: "r".repeat(301) }],
    ["a number for the reason", { reason: 7 }],
    ["a field it does not know", { ...REASON, fields: ["name"] }],
  ])("refuses %s with 422, and changes nothing", async (_case, body) => {
    const { cookie } = await steppedUpOwner();
    const stored = await insertCustomer();

    const response = await routes(cookie).redact(stored.id, body);

    expect(response.status).toBe(422);
    expect(await customerRow(stored.id)).toMatchObject({ ...UNTOUCHED, address: stored.address });
  });

  it("accepts a reason of 300 characters", async () => {
    const { cookie } = await steppedUpOwner();
    const stored = await insertCustomer();

    const response = await routes(cookie).redact(stored.id, { reason: "r".repeat(300) });

    expect(response.status).toBe(200);
  });

  it("answers 404 for a customer that does not exist, and 422 for an ID that is none", async () => {
    const { cookie } = await steppedUpOwner();

    expect((await routes(cookie).redact(newId(), REASON)).status).toBe(404);
    expect((await routes(cookie).redact("not-an-id", REASON)).status).toBe(422);
  });

  it("redacts once when two requests arrive at the same moment", async () => {
    const { cookie } = await steppedUpOwner();
    const stored = await insertCustomer();

    const answers = await Promise.all([
      routes(cookie).redact(stored.id, { reason: "First" }),
      routes(cookie).redact(stored.id, { reason: "Second" }),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 412]);
    expect(await customerRow(stored.id)).toMatchObject({ version: 2, is_active: false });
    expect(await entriesOf(stored.id)).toHaveLength(1);
  });

  it("is not reached by GET, PATCH or DELETE", async () => {
    const { cookie } = await steppedUpOwner();
    const stored = await insertCustomer();
    const path = `${CUSTOMERS}/${stored.id}/redact`;

    const answers = [
      await server.http().get(path).set("Cookie", cookie),
      await server.http().patch(path).set("Cookie", cookie).set("If-Match", '"1"').send(REASON),
      await server.http().delete(path).set("Cookie", cookie),
    ];

    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404]);
    expect(await customerRow(stored.id)).toMatchObject(UNTOUCHED);
  });
});

describe("the audit entry of a redaction (FR-CUS-007; document 09 §8)", () => {
  it("names the fields that were cleared and the reason, and holds no former value", async () => {
    const { owner, cookie } = await steppedUpOwner();
    const stored = await insertCustomer();

    await routes(cookie).redact(stored.id, REASON);
    const entries = await entriesOf(stored.id);

    expect(entries).toEqual([
      {
        actor_id: owner.id,
        action: "customer.redact",
        entity_type: "customer",
        reference: stored.code,
        reason: REASON.reason,
        before: null,
        after: { fields: ["address", "email", "notes"], reason: REASON.reason },
      },
    ]);
    const written = JSON.stringify(entries);
    expect(written).not.toContain(stored.address);
    expect(written).not.toContain(stored.email);
    expect(written).not.toContain(stored.notes);
    expect(written).not.toContain("Zqaddress");
  });

  it("leaves the earlier entries of the customer as they were", async () => {
    const { cookie } = await steppedUpOwner();
    const body = {
      name: `Customer Zq${unique()}`,
      phone: newMobile(),
      address: `${unique()} Zqaddress Lane`,
      email: `zqmail${unique()}@shop.example`,
      notes: "zqnote",
    };
    const created = await routes(cookie).create(body);
    const id = String(itemOf(created)["id"]);

    await routes(cookie).redact(id, REASON);
    const entries = await entriesOf(id);

    expect(entries.map((entry) => entry.action)).toEqual(["customer.create", "customer.redact"]);
    expect(entries[0]?.after).toEqual(body);
  });

  it("does not answer with the reason, to an Owner or to a seller", async () => {
    const { cookie } = await steppedUpOwner();
    const seller = await steppedUpStaff(SELLER);
    const stored = await insertCustomer();

    const redacted = await routes(cookie).redact(stored.id, REASON);
    const read = await routes(seller).read(stored.id);

    expect(JSON.stringify(redacted.body)).not.toContain(REASON.reason);
    expect(JSON.stringify(read.body)).not.toContain(REASON.reason);
    expect(Object.keys(itemOf(read))).not.toContain("redactionReason");
  });
});

describe("who may redact (TC-CUS-07; document 09 §3.1, SEC-12)", () => {
  it("asks an Owner for the password again, and changes nothing until it is given", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();

    const early = await routes(cookie).redact(stored.id, REASON);
    await routes(cookie).stepUp();
    const after = await routes(cookie).redact(stored.id, REASON);

    expect([early.status, codeOf(early)]).toEqual([403, "STEP_UP_REQUIRED"]);
    expect(after.status).toBe(200);
    expect(await entriesOf(stored.id)).toHaveLength(1);
  });

  it("writes nothing for an Owner who has not entered the password again", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();

    await routes(cookie).redact(stored.id, REASON);

    expect(await customerRow(stored.id)).toMatchObject({ ...UNTOUCHED, address: stored.address });
    expect(await entriesOf(stored.id)).toEqual([]);
  });

  it.each([
    ["a seller", SELLER],
    ["staff who hold every permission", EVERY_PERMISSION],
  ])("refuses %s, also with the password entered again", async (_case, permissions) => {
    const cookie = await steppedUpStaff(permissions);
    const stored = await insertCustomer();

    const response = await routes(cookie).redact(stored.id, REASON);

    expect([response.status, codeOf(response)]).toEqual([403, "FORBIDDEN"]);
    expect(await customerRow(stored.id)).toMatchObject({
      ...UNTOUCHED,
      address: stored.address,
      email: stored.email,
      notes: stored.notes,
    });
    expect(await entriesOf(stored.id)).toEqual([]);
  });

  it("needs a session", async () => {
    const stored = await insertCustomer();

    expect((await routes("").redact(stored.id, REASON)).status).toBe(401);
    expect(await customerRow(stored.id)).toMatchObject(UNTOUCHED);
  });

  it("refuses a request that comes from another origin", async () => {
    const { cookie } = await steppedUpOwner();
    const stored = await insertCustomer();

    const response = await server
      .http()
      .post(`${CUSTOMERS}/${stored.id}/redact`)
      .set("Cookie", cookie)
      .set("Origin", "https://elsewhere.example")
      .set("Idempotency-Key", newId())
      .set("If-Match", '"1"')
      .send(REASON);

    expect(response.status).toBe(403);
    expect(await customerRow(stored.id)).toMatchObject(UNTOUCHED);
  });
});

describe("a redacted customer in the list and alone", () => {
  it("is read and listed by everyone who sells, with when it was redacted", async () => {
    const { cookie } = await steppedUpOwner();
    const seller = await steppedUpStaff(SELLER);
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
      redactedAt: "2026-11-01T06:00:00.000Z",
      version: 1,
    };

    const read = await routes(seller).read(redacted.id);
    const byMobile = await routes(seller).list(`?q=${redacted.phone}&status=inactive`);
    const byName = await routes(cookie).list(`?q=${encodeURIComponent(redacted.name)}`);
    const amongActive = await routes(cookie).list(`?q=${redacted.phone}&status=active`);

    expect(read.status).toBe(200);
    expect(read.body).toEqual(expected);
    expect(itemsOf(byMobile)).toEqual([expected]);
    expect(itemsOf(byName)).toEqual([expected]);
    expect(itemsOf(amongActive)).toEqual([]);
  });

  it("says null for a customer that is not redacted", async () => {
    const { cookie } = await actingOwner();
    const stored = await insertCustomer();

    expect(itemOf(await routes(cookie).read(stored.id))["redactedAt"]).toBeNull();
  });

  it("keeps its mobile: no other customer can take it", async () => {
    const { cookie } = await steppedUpOwner();
    const stored = await insertCustomer();
    await routes(cookie).redact(stored.id, REASON);

    const response = await routes(cookie).create({
      name: "Zq Another",
      phone: stored.phone,
      address: "1 Zq Lane",
    });

    expect([response.status, codeOf(response)]).toEqual([409, "CUSTOMER_MOBILE_EXISTS"]);
  });
});

describe("restoring a redacted customer (API-CUS-04, FR-CUS-006)", () => {
  it("clears the redaction and switches the customer on when an Owner gives an address", async () => {
    const { owner, cookie } = await actingOwner();
    const redacted = await insertRedacted();
    const address = `${unique()} Zq Lane, Dhaka`;

    const response = await routes(cookie).edit(redacted.id, 1, { address: ` ${address} ` });

    expect(response.status).toBe(200);
    expect(response.headers["etag"]).toBe('"2"');
    expect(response.body).toEqual({
      id: redacted.id,
      code: redacted.code,
      name: redacted.name,
      phone: redacted.phone,
      email: null,
      address,
      notes: "",
      isActive: true,
      redactedAt: null,
      version: 2,
    });
    expect(await customerRow(redacted.id)).toMatchObject({
      address,
      is_active: true,
      redacted_at: null,
      redaction_reason: null,
      version: 2,
      updated_by: owner.id,
    });
  });

  it("does not ask for the password again: it is an edit of a customer", async () => {
    const { cookie } = await actingOwner();
    const redacted = await insertRedacted();

    const response = await routes(cookie).edit(redacted.id, 1, { address: "1 Zq Lane" });

    expect(response.status).toBe(200);
  });

  it("takes the other fields in the same edit", async () => {
    const { cookie } = await actingOwner();
    const redacted = await insertRedacted();
    const phone = newMobile();
    const email = `zq${unique()}@shop.example`;

    const response = await routes(cookie).edit(redacted.id, 1, {
      name: "Zq Renamed",
      phone,
      email,
      address: "2 Zq Lane",
      notes: "back again",
    });

    expect(response.status).toBe(200);
    expect(await customerRow(redacted.id)).toMatchObject({
      name: "Zq Renamed",
      phone,
      email,
      address: "2 Zq Lane",
      notes: "back again",
      is_active: true,
      redacted_at: null,
    });
  });

  it("keeps the customer switched off when the edit says so", async () => {
    const { cookie } = await actingOwner();
    const redacted = await insertRedacted();

    const response = await routes(cookie).edit(redacted.id, 1, {
      address: "3 Zq Lane",
      isActive: false,
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      isActive: false,
      redactedAt: null,
      address: "3 Zq Lane",
    });
    expect(await customerRow(redacted.id)).toMatchObject({ is_active: false, redacted_at: null });
  });

  it("writes the audit entry customer.restore with what changed", async () => {
    const { owner, cookie } = await actingOwner();
    const redacted = await insertRedacted();

    await routes(cookie).edit(redacted.id, 1, { address: "4 Zq Lane", notes: "back again" });

    expect(await entriesOf(redacted.id)).toEqual([
      {
        actor_id: owner.id,
        action: "customer.restore",
        entity_type: "customer",
        reference: redacted.code,
        reason: "",
        before: { address: "", notes: "", isActive: false },
        after: { address: "4 Zq Lane", notes: "back again", isActive: true },
      },
    ]);
  });

  it.each([
    ["a new name", { name: "Zq Another" }],
    ["notes", { notes: "back again" }],
    ["an email", { email: "zq@shop.example" }],
    ["the switch", { isActive: true }],
  ])("refuses an Owner's edit with only %s: the address is needed", async (_case, body) => {
    const { cookie } = await actingOwner();
    const redacted = await insertRedacted();

    const response = await routes(cookie).edit(redacted.id, 1, body);

    expect([response.status, codeOf(response)]).toEqual([422, "VALIDATION_FAILED"]);
    expect(fieldsOf(response)).toEqual(["address"]);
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

  it.each([
    ["a seller", SELLER],
    ["staff who hold every permission", EVERY_PERMISSION],
  ])("refuses %s, with an address or without", async (_case, permissions) => {
    const cookie = await steppedUpStaff(permissions);
    const redacted = await insertRedacted();

    const withAddress = await routes(cookie).edit(redacted.id, 1, { address: "5 Zq Lane" });
    const without = await routes(cookie).edit(redacted.id, 1, { name: "Zq Another" });

    expect([withAddress.status, codeOf(withAddress)]).toEqual([403, "FORBIDDEN"]);
    expect([without.status, codeOf(without)]).toEqual([403, "FORBIDDEN"]);
    expect(await customerRow(redacted.id)).toMatchObject({
      name: redacted.name,
      address: "",
      is_active: false,
      version: 1,
    });
    expect(await entriesOf(redacted.id)).toEqual([]);
  });

  it("refuses a version that is not the present one", async () => {
    const { cookie } = await actingOwner();
    const redacted = await insertRedacted({ version: 2 });

    const response = await routes(cookie).edit(redacted.id, 1, { address: "6 Zq Lane" });

    expect([response.status, codeOf(response)]).toEqual([412, "STALE_VERSION"]);
    expect(await customerRow(redacted.id)).toMatchObject({ address: "", version: 2 });
  });

  it("goes round: redact, restore, edit by a seller, redact again", async () => {
    const { cookie } = await steppedUpOwner();
    const seller = await steppedUpStaff(SELLER);
    const stored = await insertCustomer();

    const redacted = await routes(cookie).redact(stored.id, REASON);
    const restored = await routes(cookie).edit(stored.id, 2, { address: "7 Zq Lane" });
    const edited = await routes(seller).edit(stored.id, 3, { notes: "likes blue" });
    const again = await routes(cookie).redact(stored.id, { reason: "Asked again" }, { version: 4 });

    expect([redacted.status, restored.status, edited.status, again.status]).toEqual([
      200, 200, 200, 200,
    ]);
    expect(await customerRow(stored.id)).toMatchObject({
      address: "",
      notes: "",
      is_active: false,
      redaction_reason: "Asked again",
      version: 5,
    });
    expect((await entriesOf(stored.id)).map((entry) => entry.action)).toEqual([
      "customer.redact",
      "customer.restore",
      "customer.update",
      "customer.redact",
    ]);
  });
});
