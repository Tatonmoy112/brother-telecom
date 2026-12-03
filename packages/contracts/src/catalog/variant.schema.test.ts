import { describe, expect, it } from "vitest";

import { modelDetailSchema } from "./model.schema.js";
import {
  variantCreateRequestSchema,
  variantListQuerySchema,
  variantSchema,
  variantUpdateRequestSchema,
} from "./variant.schema.js";

// Product variants as they cross the API (document 07 §2.5, API-CAT-08 to 10; SRS §3 field
// table, FR-CAT-003, C-02): ROM, RAM and colour are required, region is optional.

const MODEL = "0193a1b2-0000-7000-8000-000000000001";
const BRAND = "0193a1b2-0000-7000-8000-000000000002";
const ID = "0193a1b2-0000-7000-8000-000000000003";
const base = { modelId: MODEL, storage: "256 GB", ram: "8 GB", color: "Black" };

describe("variantCreateRequestSchema", () => {
  it("needs the model, ROM, RAM and colour, and fills in the rest", () => {
    expect(variantCreateRequestSchema.parse(base)).toEqual({
      ...base,
      region: "",
      code: null,
      suggestedPriceMinor: 0n,
    });
  });

  it("trims every text, and takes region, code and price", () => {
    expect(
      variantCreateRequestSchema.parse({
        modelId: MODEL,
        storage: " 256 GB ",
        ram: " 8 GB",
        color: "Black ",
        region: " Global ",
        code: " SM-A556E ",
        suggestedPriceMinor: 4_500_000,
      }),
    ).toEqual({
      ...base,
      region: "Global",
      code: "SM-A556E",
      suggestedPriceMinor: 4_500_000n,
    });
  });

  it("takes an empty code, or one of spaces, as no code", () => {
    expect(variantCreateRequestSchema.parse({ ...base, code: "" }).code).toBeNull();
    expect(variantCreateRequestSchema.parse({ ...base, code: "   " }).code).toBeNull();
    expect(variantCreateRequestSchema.parse({ ...base, code: null }).code).toBeNull();
  });

  it("accepts the longest values: 20, 20, 30, 30 and 40 characters, and ৳1 crore", () => {
    const body = {
      modelId: MODEL,
      storage: "s".repeat(20),
      ram: "r".repeat(20),
      color: "c".repeat(30),
      region: "g".repeat(30),
      code: "k".repeat(40),
      suggestedPriceMinor: 1_000_000_000,
    };

    expect(variantCreateRequestSchema.safeParse(body).success).toBe(true);
  });

  it.each([
    ["no model", { ...base, modelId: undefined }],
    ["a model that is no ID", { ...base, modelId: "a55" }],
    ["no ROM", { ...base, storage: undefined }],
    ["an empty ROM", { ...base, storage: "  " }],
    ["a ROM of 21 characters", { ...base, storage: "s".repeat(21) }],
    ["no RAM (C-02)", { ...base, ram: undefined }],
    ["an empty RAM", { ...base, ram: "" }],
    ["a RAM of 21 characters", { ...base, ram: "r".repeat(21) }],
    ["no colour", { ...base, color: undefined }],
    ["a colour of 31 characters", { ...base, color: "c".repeat(31) }],
    ["a region of 31 characters", { ...base, region: "g".repeat(31) }],
    ["null for the region", { ...base, region: null }],
    ["a code of 41 characters", { ...base, code: "k".repeat(41) }],
    ["a negative price", { ...base, suggestedPriceMinor: -1 }],
    ["a price with a fraction", { ...base, suggestedPriceMinor: 10.5 }],
    ["a price as text", { ...base, suggestedPriceMinor: "4500000" }],
    ["a price above ৳1 crore", { ...base, suggestedPriceMinor: 1_000_000_001 }],
    ["isActive: a new variant is always active", { ...base, isActive: false }],
    ["free-text attributes, which were dropped", { ...base, attributes: "5G" }],
  ])("refuses %s", (_name, body) => {
    expect(variantCreateRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("variantUpdateRequestSchema", () => {
  it.each([
    ["the model", { modelId: MODEL }],
    ["the ROM", { storage: "512 GB" }],
    ["the RAM", { ram: "12 GB" }],
    ["the colour", { color: "Blue" }],
    ["the region", { region: "Global" }],
    ["the region, to none", { region: "" }],
    ["the code", { code: "SM-A556E" }],
    ["the code, removed", { code: null }],
    ["the switch", { isActive: false }],
  ])("accepts %s alone", (_name, body) => {
    expect(variantUpdateRequestSchema.parse(body)).toEqual(body);
  });

  it("accepts the price alone, as poisha", () => {
    expect(variantUpdateRequestSchema.parse({ suggestedPriceMinor: 0 })).toEqual({
      suggestedPriceMinor: 0n,
    });
  });

  it("takes an empty code as no code", () => {
    expect(variantUpdateRequestSchema.parse({ code: " " })).toEqual({ code: null });
  });

  it.each([
    ["an empty body", {}],
    ["an empty ROM", { storage: " " }],
    ["an empty RAM", { ram: "" }],
    ["an empty colour", { color: "" }],
    ["null for the model", { modelId: null }],
    ["a negative price", { suggestedPriceMinor: -5 }],
    ["a version in the body", { color: "Blue", version: 2 }],
    ["a field it does not know", { color: "Blue", brandId: BRAND }],
  ])("refuses %s", (_name, body) => {
    expect(variantUpdateRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("variantListQuerySchema", () => {
  it("takes the page, the size, the search, the sort and its two filters", () => {
    expect(
      variantListQuerySchema.parse({
        page: "3",
        pageSize: "50",
        q: "black",
        sort: "-code",
        modelId: MODEL,
        includeInactive: "true",
      }),
    ).toEqual({
      page: 3,
      pageSize: 50,
      q: "black",
      sort: { key: "code", descending: true },
      modelId: MODEL,
      includeInactive: true,
    });
  });

  it.each([
    ["a model that is no ID", { modelId: "a55" }],
    ["a brand filter, which the list does not have", { brandId: BRAND }],
    ["includeInactive that is neither true nor false", { includeInactive: "on" }],
    ["a sort by the price", { sort: "suggestedPriceMinor" }],
    ["a sort by the colour", { sort: "color" }],
  ])("refuses %s", (_name, query) => {
    expect(variantListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe("variantSchema and the model detail", () => {
  const row = {
    id: ID,
    storage: "256 GB",
    ram: "8 GB",
    color: "Black",
    region: "",
    code: null,
    suggestedPriceMinor: 4_500_000,
    isActive: true,
    version: 1,
  };
  const variant = {
    ...row,
    model: { id: MODEL, name: "Galaxy A55" },
    brand: { id: BRAND, name: "Samsung" },
  };

  it("is the variant as the list and the answers carry it, money as a whole number", () => {
    expect(variantSchema.parse(variant)).toEqual(variant);
    expect(variantSchema.safeParse({ ...variant, suggestedPriceMinor: 1.5 }).success).toBe(false);
    expect(variantSchema.safeParse({ ...variant, costMinor: 1 }).success).toBe(false);
  });

  it("the model detail is the model with its variant table", () => {
    const detail = {
      id: MODEL,
      brand: variant.brand,
      name: "Galaxy A55",
      notes: "",
      imageFileId: null,
      isActive: true,
      version: 1,
      variantCount: 1,
      variants: [row],
    };

    expect(modelDetailSchema.parse(detail)).toEqual(detail);
    expect(modelDetailSchema.safeParse({ ...detail, variants: undefined }).success).toBe(false);
  });
});
