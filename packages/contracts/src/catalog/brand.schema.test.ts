import { describe, expect, it } from "vitest";

import {
  brandCatalogQuerySchema,
  brandCreateRequestSchema,
  brandNamesQuerySchema,
  brandSchema,
  brandUpdateRequestSchema,
} from "./brand.schema.js";

// Brands as they cross the API (document 07 §2.5, API-CAT-01 to 03; SRS FR-CAT-001).

describe("brandCreateRequestSchema", () => {
  it("accepts a name and trims it", () => {
    expect(brandCreateRequestSchema.parse({ name: "  Samsung  " })).toEqual({ name: "Samsung" });
  });

  it("accepts a name of exactly 60 characters, and one in Bangla", () => {
    expect(brandCreateRequestSchema.parse({ name: "x".repeat(60) }).name).toHaveLength(60);
    expect(brandCreateRequestSchema.parse({ name: "স্যামসাং" }).name).toBe("স্যামসাং");
  });

  it("measures the name after trimming: 60 characters inside spaces are accepted", () => {
    expect(brandCreateRequestSchema.safeParse({ name: `  ${"x".repeat(60)}  ` }).success).toBe(
      true,
    );
  });

  it.each([
    ["no name", {}],
    ["an empty name", { name: "" }],
    ["a name of spaces only", { name: "   " }],
    ["a name of 61 characters", { name: "x".repeat(61) }],
    ["a number for a name", { name: 7 }],
    ["null for a name", { name: null }],
    ["a field it does not know", { name: "Nokia", id: "x" }],
    ["isActive: a new brand is always active", { name: "Nokia", isActive: false }],
  ])("refuses %s", (_name, body) => {
    expect(brandCreateRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("brandUpdateRequestSchema", () => {
  it("accepts the name alone, the switch alone, or both", () => {
    expect(brandUpdateRequestSchema.parse({ name: " Vivo " })).toEqual({ name: "Vivo" });
    expect(brandUpdateRequestSchema.parse({ isActive: false })).toEqual({ isActive: false });
    expect(brandUpdateRequestSchema.parse({ name: "Vivo", isActive: true })).toEqual({
      name: "Vivo",
      isActive: true,
    });
  });

  it.each([
    ["an empty body", {}],
    ["an empty name", { name: " " }],
    ["a name of 61 characters", { name: "x".repeat(61) }],
    ["a word for the switch", { isActive: "no" }],
    ["null for the switch", { isActive: null }],
    ["a version in the body", { name: "Vivo", version: 3 }],
    ["a field it does not know", { name: "Vivo", modelCount: 0 }],
  ])("refuses %s", (_name, body) => {
    expect(brandUpdateRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("the two queries of GET /brands", () => {
  it("both take the page, the size, the search and the sort by name", () => {
    const query = { page: "2", pageSize: "10", q: "sam", sort: "-name" };
    const expected = {
      page: 2,
      pageSize: 10,
      q: "sam",
      sort: { key: "name", descending: true },
    };

    expect(brandNamesQuerySchema.parse(query)).toEqual(expected);
    expect(brandCatalogQuerySchema.parse(query)).toEqual({ ...expected, includeInactive: false });
  });

  it("the catalog view takes includeInactive as true or false, and nothing else", () => {
    expect(brandCatalogQuerySchema.parse({ includeInactive: "true" }).includeInactive).toBe(true);
    expect(brandCatalogQuerySchema.parse({ includeInactive: "false" }).includeInactive).toBe(false);
    expect(brandCatalogQuerySchema.parse({}).includeInactive).toBe(false);
    for (const value of ["1", "yes", "", "TRUE"]) {
      expect(brandCatalogQuerySchema.safeParse({ includeInactive: value }).success).toBe(false);
    }
  });

  it("the names view does not know includeInactive, as it knows no other parameter", () => {
    expect(brandNamesQuerySchema.safeParse({ includeInactive: "true" }).success).toBe(false);
    expect(brandNamesQuerySchema.safeParse({ includeInactive: "false" }).success).toBe(false);
    expect(brandNamesQuerySchema.safeParse({ brandId: "x" }).success).toBe(false);
  });

  it.each(["id", "isActive", "modelCount", "version", "-createdAt", ""])(
    "neither view sorts by %s",
    (sort) => {
      expect(brandNamesQuerySchema.safeParse({ sort }).success).toBe(false);
      expect(brandCatalogQuerySchema.safeParse({ sort }).success).toBe(false);
    },
  );
});

describe("brandSchema", () => {
  const brand = {
    id: "0193a1b2-0000-7000-8000-000000000001",
    name: "Samsung",
    isActive: true,
    version: 1,
    modelCount: 0,
  };

  it("is the brand of the catalog view", () => {
    expect(brandSchema.parse(brand)).toEqual(brand);
  });

  it("carries nothing more: no times, no user IDs", () => {
    expect(brandSchema.safeParse({ ...brand, createdBy: brand.id }).success).toBe(false);
  });
});
