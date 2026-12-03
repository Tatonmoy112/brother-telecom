import { describe, expect, it } from "vitest";

import {
  supplierCreateRequestSchema,
  supplierExportQuerySchema,
  supplierListQuerySchema,
  supplierLookupQuerySchema,
  supplierNameSchema,
  supplierOutlineSchema,
  supplierSchema,
  supplierUpdateRequestSchema,
} from "./supplier.schema.js";

// Suppliers as they cross the API (document 07 §2.3, API-SUP-01 to 04, 08; SRS §5, FR-SUP-001,
// 002; FR-GEN-007). The mobile numbers here are invented.

const ID = "01890f3e-7b1c-7cc3-98c4-dc0c0c07398f";
const BODY = { name: "Zq Traders", phone: "01712345678", address: "12 Zq Road, Dhaka" };

describe("supplierCreateRequestSchema (API-SUP-02)", () => {
  it("accepts name, mobile and address, and gives the rest their empty values", () => {
    expect(supplierCreateRequestSchema.parse(BODY)).toEqual({
      ...BODY,
      contactPerson: "",
      notes: "",
    });
  });

  it("trims every text", () => {
    expect(
      supplierCreateRequestSchema.parse({
        name: "  Zq Traders ",
        contactPerson: " Mr Zq  ",
        phone: " 01712345678 ",
        address: "  12 Zq Road ",
        notes: "  pays late ",
      }),
    ).toEqual({
      name: "Zq Traders",
      contactPerson: "Mr Zq",
      phone: "01712345678",
      address: "12 Zq Road",
      notes: "pays late",
    });
  });

  it.each([
    ["+880 1712-345678"],
    ["8801712345678"],
    ["+8801712345678"],
    ["01712 345 678"],
    ["0171-2345678"],
    ["(017) 1234.5678"],
  ])("reads the mobile %s as 01712345678 (FR-GEN-007)", (typed) => {
    expect(supplierCreateRequestSchema.parse({ ...BODY, phone: typed }).phone).toBe("01712345678");
  });

  it("accepts every text at its greatest length, and Bangla", () => {
    const body = {
      name: "n".repeat(120),
      contactPerson: "c".repeat(80),
      phone: "01912345678",
      address: "a".repeat(250),
      notes: "x".repeat(500),
    };

    expect(supplierCreateRequestSchema.parse(body)).toEqual(body);
    expect(supplierCreateRequestSchema.parse({ ...BODY, name: "জেডকিউ ট্রেডার্স" }).name).toBe(
      "জেডকিউ ট্রেডার্স",
    );
  });

  it.each([
    ["no name", { phone: BODY.phone, address: BODY.address }],
    ["an empty name", { ...BODY, name: "" }],
    ["a name of spaces only", { ...BODY, name: "   " }],
    ["a name of 121 characters", { ...BODY, name: "n".repeat(121) }],
    ["a contact person of 81 characters", { ...BODY, contactPerson: "c".repeat(81) }],
    ["null for the contact person", { ...BODY, contactPerson: null }],
    ["no address", { name: BODY.name, phone: BODY.phone }],
    ["an empty address", { ...BODY, address: "" }],
    ["an address of spaces only", { ...BODY, address: "   " }],
    ["an address of 251 characters", { ...BODY, address: "a".repeat(251) }],
    ["notes of 501 characters", { ...BODY, notes: "x".repeat(501) }],
    ["no mobile", { name: BODY.name, address: BODY.address }],
    ["a number for the mobile", { ...BODY, phone: 1712345678 }],
    ["a field it does not know", { ...BODY, email: "a@b.example" }],
    ["isActive: a new supplier is always active", { ...BODY, isActive: false }],
    ["a code: the API gives the code", { ...BODY, code: "SUP-000001" }],
  ])("refuses %s", (_case, body) => {
    expect(supplierCreateRequestSchema.safeParse(body).success).toBe(false);
  });

  it.each([
    ["an empty mobile", ""],
    ["a mobile one digit short", "0171234567"],
    ["a mobile one digit long", "017123456789"],
    ["operator digit 2", "01212345678"],
    ["operator digit 0", "01012345678"],
    ["a mobile that does not start with 01", "02712345678"],
    ["letters in the mobile", "0171234567a"],
    ["another country's code", "+91 1712345678"],
    ["Bangla digits", "০১৭১২৩৪৫৬৭৮"],
  ])("refuses %s with MOBILE_INVALID on the mobile", (_case, phone) => {
    const result = supplierCreateRequestSchema.safeParse({ ...BODY, phone });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => [issue.path.join("."), issue.message])).toEqual([
      ["phone", "MOBILE_INVALID"],
    ]);
  });
});

describe("supplierUpdateRequestSchema (API-SUP-04)", () => {
  it("accepts each field alone", () => {
    expect(supplierUpdateRequestSchema.parse({ name: " Zq Two " })).toEqual({ name: "Zq Two" });
    expect(supplierUpdateRequestSchema.parse({ contactPerson: "" })).toEqual({ contactPerson: "" });
    expect(supplierUpdateRequestSchema.parse({ phone: "+880 1812-345678" })).toEqual({
      phone: "01812345678",
    });
    expect(supplierUpdateRequestSchema.parse({ address: " New Road " })).toEqual({
      address: "New Road",
    });
    expect(supplierUpdateRequestSchema.parse({ notes: "" })).toEqual({ notes: "" });
    expect(supplierUpdateRequestSchema.parse({ isActive: false })).toEqual({ isActive: false });
  });

  it.each([
    ["an empty body", {}],
    ["an empty name", { name: " " }],
    ["a name of 121 characters", { name: "n".repeat(121) }],
    ["an empty address", { address: "  " }],
    ["an invalid mobile", { phone: "12345" }],
    ["null for the mobile", { phone: null }],
    ["notes of 501 characters", { notes: "x".repeat(501) }],
    ["a word for the switch", { isActive: "no" }],
    ["a code: it never changes", { code: "SUP-000009" }],
    ["a version in the body", { name: "Zq", version: 2 }],
    ["a field it does not know", { name: "Zq", openingBalanceMinor: 0 }],
  ])("refuses %s", (_case, body) => {
    expect(supplierUpdateRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("a supplier in answers", () => {
  const SUPPLIER = {
    id: ID,
    code: "SUP-000012",
    name: "Zq Traders",
    contactPerson: "",
    phone: "01712345678",
    address: "12 Zq Road",
    notes: "",
    isActive: true,
    version: 1,
  };
  const NAME = { id: ID, name: "Zq Traders", phone: "01712345678", address: "12 Zq Road" };

  it("has all its fields for one who sees costs", () => {
    expect(supplierSchema.parse(SUPPLIER)).toEqual(SUPPLIER);
  });

  it("has only id, name, mobile and address in the lookup of the purchase form", () => {
    expect(supplierNameSchema.parse(NAME)).toEqual(NAME);
    expect(supplierNameSchema.safeParse(SUPPLIER).success).toBe(false);
    expect(supplierNameSchema.safeParse({ ...NAME, notes: "" }).success).toBe(false);
    expect(supplierNameSchema.safeParse({ ...NAME, contactPerson: "" }).success).toBe(false);
  });

  it("has no contact person, notes or code for one who edits without seeing costs", () => {
    const outline = { ...NAME, isActive: true, version: 3 };

    expect(supplierOutlineSchema.parse(outline)).toEqual(outline);
    expect(supplierOutlineSchema.safeParse(SUPPLIER).success).toBe(false);
  });

  it.each([
    ["a missing code", { code: undefined }],
    ["version 0", { version: 0 }],
    ["an ID that is none", { id: "12" }],
    ["a field it does not know", { totalPurchasesMinor: 0 }],
  ])("refuses %s", (_case, change) => {
    expect(supplierSchema.safeParse({ ...SUPPLIER, ...change }).success).toBe(false);
  });
});

describe("supplierListQuerySchema (API-SUP-01)", () => {
  it("has the defaults of every list, and shows every status", () => {
    expect(supplierListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
  });

  it("takes the page, the size, the search, the sort and the status", () => {
    expect(
      supplierListQuerySchema.parse({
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
    expect(supplierListQuerySchema.parse({ sort: "name", status: "active" })).toMatchObject({
      sort: { key: "name", descending: false },
      status: "active",
    });
  });

  it.each([
    ["a status that is none", { status: "all" }],
    ["a status in capitals", { status: "Active" }],
    ["an empty status", { status: "" }],
    ["the switch of the catalog lists", { includeInactive: "true" }],
    ["a sort by mobile", { sort: "phone" }],
    ["a sort by notes", { sort: "notes" }],
    ["a filter it does not know", { supplierId: ID }],
    ["page 0", { page: "0" }],
    ["a page size of 101", { pageSize: "101" }],
    ["a search of 101 characters", { q: "q".repeat(101) }],
  ])("refuses %s", (_case, query) => {
    expect(supplierListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe("supplierLookupQuerySchema (API-SUP-08)", () => {
  it("takes the page, the size, the search and the sort by name", () => {
    expect(supplierLookupQuerySchema.parse({ q: "zq", sort: "-name", pageSize: "5" })).toEqual({
      page: 1,
      pageSize: 5,
      q: "zq",
      sort: { key: "name", descending: true },
    });
  });

  it.each([
    ["a status: the lookup has active suppliers only", { status: "inactive" }],
    ["a sort by code: the lookup has no code", { sort: "code" }],
    ["a filter it does not know", { includeInactive: "true" }],
  ])("refuses %s", (_case, query) => {
    expect(supplierLookupQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe("supplierExportQuerySchema (API-SUP-09)", () => {
  it("takes nothing at all: every supplier, by name", () => {
    expect(supplierExportQuerySchema.parse({})).toEqual({});
  });

  it("takes the search, the status and the sort of the list", () => {
    expect(supplierExportQuerySchema.parse({ q: " zq ", status: "active", sort: "-code" })).toEqual(
      { q: "zq", status: "active", sort: { key: "code", descending: true } },
    );
  });

  it.each([
    ["a page: the file has every row", { page: "1" }],
    ["a page size", { pageSize: "25" }],
    ["a status that is none", { status: "all" }],
    ["a sort by mobile", { sort: "phone" }],
    ["a filter it does not know", { format: "xlsx" }],
    ["a search of 101 characters", { q: "q".repeat(101) }],
  ])("refuses %s", (_case, query) => {
    expect(supplierExportQuerySchema.safeParse(query).success).toBe(false);
  });
});
