import { describe, expect, it } from "vitest";

import {
  modelCreateRequestSchema,
  modelListQuerySchema,
  modelSchema,
  modelUpdateRequestSchema,
} from "./model.schema.js";

// Product models as they cross the API (document 07 §2.5, API-CAT-04 to 07; SRS FR-CAT-002).

const BRAND = "0193a1b2-0000-7000-8000-000000000001";
const FILE = "0193a1b2-0000-7000-8000-000000000002";

describe("modelCreateRequestSchema", () => {
  it("accepts a brand and a name, trims the name, and gives empty notes and no image", () => {
    expect(modelCreateRequestSchema.parse({ brandId: BRAND, name: "  Galaxy A55 " })).toEqual({
      brandId: BRAND,
      name: "Galaxy A55",
      notes: "",
      imageFileId: null,
    });
  });

  it("accepts notes and an image, and trims the notes", () => {
    expect(
      modelCreateRequestSchema.parse({
        brandId: BRAND,
        name: "Galaxy A55",
        notes: "  5G, dual SIM ",
        imageFileId: FILE,
      }),
    ).toMatchObject({ notes: "5G, dual SIM", imageFileId: FILE });
  });

  it("accepts a name of 80 characters, notes of 500, and null for the image", () => {
    const body = {
      brandId: BRAND,
      name: "x".repeat(80),
      notes: "n".repeat(500),
      imageFileId: null,
    };

    expect(modelCreateRequestSchema.safeParse(body).success).toBe(true);
  });

  it.each([
    ["no brand", { name: "A55" }],
    ["a brand that is no ID", { brandId: "samsung", name: "A55" }],
    ["no name", { brandId: BRAND }],
    ["a name of spaces only", { brandId: BRAND, name: "   " }],
    ["a name of 81 characters", { brandId: BRAND, name: "x".repeat(81) }],
    ["notes of 501 characters", { brandId: BRAND, name: "A55", notes: "n".repeat(501) }],
    ["null for the notes", { brandId: BRAND, name: "A55", notes: null }],
    ["an image that is no ID", { brandId: BRAND, name: "A55", imageFileId: "phone.png" }],
    ["an image address", { brandId: BRAND, name: "A55", image: "https://example.com/a.png" }],
    ["isActive: a new model is always active", { brandId: BRAND, name: "A55", isActive: false }],
    ["a field it does not know", { brandId: BRAND, name: "A55", variantCount: 3 }],
  ])("refuses %s", (_name, body) => {
    expect(modelCreateRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("modelUpdateRequestSchema", () => {
  it.each([
    ["the brand", { brandId: BRAND }],
    ["the name", { name: "A56" }],
    ["the notes, also to nothing", { notes: "" }],
    ["the image", { imageFileId: FILE }],
    ["the image, removed", { imageFileId: null }],
    ["the switch", { isActive: false }],
  ])("accepts %s alone", (_name, body) => {
    expect(modelUpdateRequestSchema.parse(body)).toEqual(body);
  });

  it("trims the name and the notes", () => {
    expect(modelUpdateRequestSchema.parse({ name: " A56 ", notes: " new " })).toEqual({
      name: "A56",
      notes: "new",
    });
  });

  it.each([
    ["an empty body", {}],
    ["an empty name", { name: " " }],
    ["a name of 81 characters", { name: "x".repeat(81) }],
    ["notes of 501 characters", { notes: "n".repeat(501) }],
    ["null for the brand", { brandId: null }],
    ["a word for the switch", { isActive: "no" }],
    ["a version in the body", { name: "A56", version: 2 }],
    ["a field it does not know", { name: "A56", brand: { id: BRAND } }],
  ])("refuses %s", (_name, body) => {
    expect(modelUpdateRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("modelListQuerySchema", () => {
  it("takes the page, the size, the search, the sort and its two filters", () => {
    expect(
      modelListQuerySchema.parse({
        page: "2",
        pageSize: "10",
        q: "galaxy",
        sort: "-brand",
        brandId: BRAND,
        includeInactive: "true",
      }),
    ).toEqual({
      page: 2,
      pageSize: 10,
      q: "galaxy",
      sort: { key: "brand", descending: true },
      brandId: BRAND,
      includeInactive: true,
    });
  });

  it("shows active models of every brand when nothing is asked", () => {
    expect(modelListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 25,
      includeInactive: false,
    });
  });

  it.each([
    ["a brand that is no ID", { brandId: "samsung" }],
    ["an empty brand", { brandId: "" }],
    ["includeInactive that is neither true nor false", { includeInactive: "1" }],
    ["a sort by the variant count", { sort: "variantCount" }],
    ["a sort by the switch", { sort: "isActive" }],
    ["a filter it does not know", { imageFileId: FILE }],
  ])("refuses %s", (_name, query) => {
    expect(modelListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe("modelSchema", () => {
  const model = {
    id: "0193a1b2-0000-7000-8000-000000000003",
    brand: { id: BRAND, name: "Samsung" },
    name: "Galaxy A55",
    notes: "",
    imageFileId: null,
    isActive: true,
    version: 1,
    variantCount: 0,
  };

  it("is the model as every answer carries it", () => {
    expect(modelSchema.parse(model)).toEqual(model);
    expect(modelSchema.parse({ ...model, imageFileId: FILE }).imageFileId).toBe(FILE);
  });

  it("carries nothing more: no times, no user IDs, no cost", () => {
    expect(modelSchema.safeParse({ ...model, createdBy: BRAND }).success).toBe(false);
    expect(modelSchema.safeParse({ ...model, stockValueMinor: "0" }).success).toBe(false);
  });
});
