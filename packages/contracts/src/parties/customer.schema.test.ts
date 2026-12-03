import { describe, expect, it } from "vitest";

import {
  customerCreateRequestSchema,
  customerExportQuerySchema,
  customerListQuerySchema,
  customerRedactRequestSchema,
  customerSchema,
  customerUpdateRequestSchema,
} from "./customer.schema.js";

// Customers as they cross the API (document 07 §2.4, API-CUS-01 to 04, 07, 08; SRS §9 field table,
// FR-CUS-001, 002; FR-GEN-007; TC-CUS-01, 03). The names, mobiles and emails here are invented.

const ID = "01890f3e-7b1c-7cc3-98c4-dc0c0c07398f";
const BODY = { name: "Zq Buyer", phone: "01712345678", address: "12 Zq Lane, Dhaka" };

describe("customerCreateRequestSchema (API-CUS-02)", () => {
  it("accepts name, mobile and address, and gives the rest their empty values", () => {
    expect(customerCreateRequestSchema.parse(BODY)).toEqual({ ...BODY, email: null, notes: "" });
  });

  it("trims every text", () => {
    expect(
      customerCreateRequestSchema.parse({
        name: "  Zq Buyer ",
        phone: " 01712345678 ",
        email: "  zq.buyer@shop.example ",
        address: "  12 Zq Lane ",
        notes: "  pays in cash ",
      }),
    ).toEqual({
      name: "Zq Buyer",
      phone: "01712345678",
      email: "zq.buyer@shop.example",
      address: "12 Zq Lane",
      notes: "pays in cash",
    });
  });

  it.each([
    ["+880 1712-345678"],
    ["8801712345678"],
    ["+8801712345678"],
    ["01712 345 678"],
    ["0171-2345678"],
    ["(017) 1234.5678"],
  ])("reads the mobile %s as 01712345678 (FR-GEN-007, TC-CUS-01)", (typed) => {
    expect(customerCreateRequestSchema.parse({ ...BODY, phone: typed }).phone).toBe("01712345678");
  });

  it("accepts every text at its greatest length, and Bangla", () => {
    const email = `${"e".repeat(241)}@shop.example`;
    const body = {
      name: "n".repeat(120),
      phone: "01912345678",
      email,
      address: "a".repeat(250),
      notes: "x".repeat(500),
    };

    expect(email).toHaveLength(254);
    expect(customerCreateRequestSchema.parse(body)).toEqual(body);
    expect(customerCreateRequestSchema.parse({ ...BODY, name: "জেডকিউ ক্রেতা" }).name).toBe(
      "জেডকিউ ক্রেতা",
    );
  });

  it.each([
    ["a plain address", "zq@shop.example"],
    ["dots, a plus and a hyphen", "zq.buyer+phones@my-shop.example"],
    ["capitals: it is kept as typed", "Zq.Buyer@Shop.Example"],
    ["no email, said with null", null],
  ])("accepts %s for the email", (_case, email) => {
    expect(customerCreateRequestSchema.parse({ ...BODY, email }).email).toBe(email);
  });

  it.each([
    ["an empty text: no email is null", ""],
    ["spaces only", "   "],
    ["no @", "zq.shop.example"],
    ["nothing before the @", "@shop.example"],
    ["nothing after the @", "zq@"],
    ["no dot after the @", "zq@shop"],
    ["a space inside", "zq buyer@shop.example"],
    ["two @", "zq@buyer@shop.example"],
    ["255 characters", `${"e".repeat(242)}@shop.example`],
    ["a number", 17],
  ])("refuses %s for the email, on the email (TC-CUS-03)", (_case, email) => {
    const result = customerCreateRequestSchema.safeParse({ ...BODY, email });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual(["email"]);
  });

  it.each([
    ["no name", { phone: BODY.phone, address: BODY.address }],
    ["an empty name", { ...BODY, name: "" }],
    ["a name of spaces only", { ...BODY, name: "   " }],
    ["a name of 121 characters", { ...BODY, name: "n".repeat(121) }],
    ["no address", { name: BODY.name, phone: BODY.phone }],
    ["an empty address", { ...BODY, address: "" }],
    ["an address of spaces only", { ...BODY, address: "   " }],
    ["an address of 251 characters", { ...BODY, address: "a".repeat(251) }],
    ["notes of 501 characters", { ...BODY, notes: "x".repeat(501) }],
    ["null for the notes", { ...BODY, notes: null }],
    ["no mobile", { name: BODY.name, address: BODY.address }],
    ["a number for the mobile", { ...BODY, phone: 1712345678 }],
    ["a field it does not know", { ...BODY, contactPerson: "Mr Zq" }],
    ["isActive: a new customer is always active", { ...BODY, isActive: false }],
    ["a code: the API gives the code", { ...BODY, code: "CUS-000001" }],
  ])("refuses %s", (_case, body) => {
    expect(customerCreateRequestSchema.safeParse(body).success).toBe(false);
  });

  it.each([
    ["an empty mobile", ""],
    ["a mobile one digit short", "0171234567"],
    ["a mobile one digit long", "017123456789"],
    ["operator digit 2", "01212345678"],
    ["a mobile that does not start with 01", "02712345678"],
    ["letters in the mobile", "0171234567a"],
    ["another country's code", "+91 1712345678"],
    ["Bangla digits", "০১৭১২৩৪৫৬৭৮"],
  ])("refuses %s with MOBILE_INVALID on the mobile (TC-CUS-01)", (_case, phone) => {
    const result = customerCreateRequestSchema.safeParse({ ...BODY, phone });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => [issue.path.join("."), issue.message])).toEqual([
      ["phone", "MOBILE_INVALID"],
    ]);
  });
});

describe("customerUpdateRequestSchema (API-CUS-04)", () => {
  it("accepts each field alone", () => {
    expect(customerUpdateRequestSchema.parse({ name: " Zq Two " })).toEqual({ name: "Zq Two" });
    expect(customerUpdateRequestSchema.parse({ phone: "+880 1812-345678" })).toEqual({
      phone: "01812345678",
    });
    expect(customerUpdateRequestSchema.parse({ email: " zq@shop.example " })).toEqual({
      email: "zq@shop.example",
    });
    expect(customerUpdateRequestSchema.parse({ address: " New Lane " })).toEqual({
      address: "New Lane",
    });
    expect(customerUpdateRequestSchema.parse({ notes: "" })).toEqual({ notes: "" });
    expect(customerUpdateRequestSchema.parse({ isActive: false })).toEqual({ isActive: false });
  });

  it("takes null as the email to remove it, and that alone is a change", () => {
    expect(customerUpdateRequestSchema.parse({ email: null })).toEqual({ email: null });
  });

  it.each([
    ["an empty body", {}],
    ["an empty name", { name: " " }],
    ["a name of 121 characters", { name: "n".repeat(121) }],
    ["an empty address", { address: "  " }],
    ["an invalid mobile", { phone: "12345" }],
    ["null for the mobile", { phone: null }],
    ["an email that is none", { email: "zq@shop" }],
    ["an empty email", { email: "" }],
    ["notes of 501 characters", { notes: "x".repeat(501) }],
    ["a word for the switch", { isActive: "no" }],
    ["a code: it never changes", { code: "CUS-000009" }],
    ["a version in the body", { name: "Zq", version: 2 }],
    ["a field it does not know", { name: "Zq", redactedAt: null }],
  ])("refuses %s", (_case, body) => {
    expect(customerUpdateRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("a customer in answers", () => {
  const CUSTOMER = {
    id: ID,
    code: "CUS-000012",
    name: "Zq Buyer",
    phone: "01712345678",
    email: null,
    address: "12 Zq Lane",
    notes: "",
    isActive: true,
    redactedAt: null,
    version: 1,
  };

  it("has its fields, with or without an email", () => {
    expect(customerSchema.parse(CUSTOMER)).toEqual(CUSTOMER);
    expect(customerSchema.parse({ ...CUSTOMER, email: "zq@shop.example" }).email).toBe(
      "zq@shop.example",
    );
  });

  it("says when it was redacted, and has nothing in the cleared fields then (FR-CUS-005)", () => {
    const redacted = {
      ...CUSTOMER,
      address: "",
      isActive: false,
      redactedAt: "2026-12-03T04:00:00.000Z",
    };

    expect(customerSchema.parse(redacted)).toEqual(redacted);
  });

  it.each([
    ["a missing code", { code: undefined }],
    ["a missing email: none is null", { email: undefined }],
    ["a missing redactedAt: not redacted is null", { redactedAt: undefined }],
    ["a day for redactedAt: it is a moment", { redactedAt: "2026-12-03" }],
    ["the reason of the redaction: it is not answered", { redactionReason: "Asked" }],
    ["version 0", { version: 0 }],
    ["an ID that is none", { id: "12" }],
    ["a field it does not know", { netSalesMinor: 0 }],
  ])("refuses %s", (_case, change) => {
    expect(customerSchema.safeParse({ ...CUSTOMER, ...change }).success).toBe(false);
  });
});

describe("customerListQuerySchema (API-CUS-01)", () => {
  it("has the defaults of every list, and shows every status", () => {
    expect(customerListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
  });

  it("takes the page, the size, the search, the sort and the status", () => {
    expect(
      customerListQuerySchema.parse({
        page: "2",
        pageSize: "10",
        q: " zq ",
        sort: "-code",
        status: "inactive",
      }),
    ).toEqual({
      page: 2,
      pageSize: 10,
      q: "zq",
      sort: { key: "code", descending: true },
      status: "inactive",
    });
    expect(customerListQuerySchema.parse({ sort: "name", status: "active" })).toMatchObject({
      sort: { key: "name", descending: false },
      status: "active",
    });
  });

  it.each([
    ["a status that is none", { status: "redacted" }],
    ["a status in capitals", { status: "Active" }],
    ["an empty status", { status: "" }],
    ["the switch of the catalog lists", { includeInactive: "true" }],
    ["a sort by mobile", { sort: "phone" }],
    ["a sort by email", { sort: "email" }],
    ["a filter it does not know", { customerId: ID }],
    ["page 0", { page: "0" }],
    ["a page size of 101", { pageSize: "101" }],
    ["a search of 101 characters", { q: "q".repeat(101) }],
  ])("refuses %s", (_case, query) => {
    expect(customerListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe("customerRedactRequestSchema (API-CUS-08)", () => {
  it("takes the reason, trimmed", () => {
    expect(customerRedactRequestSchema.parse({ reason: "  Asked at the counter " })).toEqual({
      reason: "Asked at the counter",
    });
    expect(customerRedactRequestSchema.parse({ reason: "r".repeat(300) }).reason).toHaveLength(300);
  });

  it.each([
    ["no reason", {}],
    ["an empty reason", { reason: "" }],
    ["a reason of spaces only", { reason: "   " }],
    ["a reason of 301 characters", { reason: "r".repeat(301) }],
    ["null for the reason", { reason: null }],
    ["the fields to clear: they are always the same three", { reason: "Asked", fields: ["name"] }],
    ["a version in the body", { reason: "Asked", version: 1 }],
  ])("refuses %s", (_case, body) => {
    expect(customerRedactRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("customerExportQuerySchema (API-CUS-07)", () => {
  it("takes nothing at all: every customer, by name", () => {
    expect(customerExportQuerySchema.parse({})).toEqual({});
  });

  it("takes the search, the status and the sort of the list", () => {
    expect(customerExportQuerySchema.parse({ q: " zq ", status: "active", sort: "-code" })).toEqual(
      { q: "zq", status: "active", sort: { key: "code", descending: true } },
    );
  });

  it.each([
    ["a page: the file has every row", { page: "1" }],
    ["a page size", { pageSize: "25" }],
    ["a status that is none", { status: "redacted" }],
    ["a sort by mobile", { sort: "phone" }],
    ["a filter it does not know", { format: "xlsx" }],
    ["a search of 101 characters", { q: "q".repeat(101) }],
  ])("refuses %s", (_case, query) => {
    expect(customerExportQuerySchema.safeParse(query).success).toBe(false);
  });
});
