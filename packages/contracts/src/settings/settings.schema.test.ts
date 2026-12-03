import { describe, expect, it } from "vitest";

import {
  businessSettingsUpdateSchema,
  inventorySettingsUpdateSchema,
  invoicingSettingsUpdateSchema,
  lookupsResponseSchema,
  settingsResponseSchema,
} from "./settings.schema.js";

const SUGGESTIONS = {
  storage: ["64 GB", "128 GB"],
  ram: ["8 GB"],
  color: ["Black"],
  region: ["Global"],
};

const SETTINGS = {
  version: 3,
  business: {
    name: "Brother Telecom",
    phone: "",
    address: "",
    logoFileId: null,
    currency: "BDT",
    timezone: "Asia/Dhaka",
  },
  invoicing: {
    invoicePrefix: "BT",
    nextInvoiceNumber: 1001,
    warrantyText: "",
    termsText: "",
    staffPriceLimitPercent: 0,
  },
  inventory: { lowStockThreshold: 3, agingDays: [30, 60, 90], suggestions: SUGGESTIONS },
};

describe("settingsResponseSchema (API-SET-01)", () => {
  it("accepts all settings with their version", () => {
    expect(settingsResponseSchema.parse(SETTINGS)).toEqual(SETTINGS);
  });

  it.each([
    ["another currency", { business: { ...SETTINGS.business, currency: "USD" } }],
    ["another time zone", { business: { ...SETTINGS.business, timezone: "UTC" } }],
    ["a payment-method list", { paymentMethods: ["cash"] }],
    ["a version of zero", { version: 0 }],
  ])("refuses %s", (_name, change) => {
    expect(settingsResponseSchema.safeParse({ ...SETTINGS, ...change }).success).toBe(false);
  });
});

describe("businessSettingsUpdateSchema (API-SET-02)", () => {
  it("accepts any of name, phone and address, trimmed", () => {
    expect(businessSettingsUpdateSchema.parse({ name: "  New Name " })).toEqual({
      name: "New Name",
    });
    expect(businessSettingsUpdateSchema.parse({ phone: "", address: " 12 Road " })).toEqual({
      phone: "",
      address: "12 Road",
    });
  });

  it.each([
    ["nothing", {}],
    ["an empty name", { name: "   " }],
    ["a name of 121 characters", { name: "n".repeat(121) }],
    ["a phone of 31 characters", { phone: "1".repeat(31) }],
    ["an address of 251 characters", { address: "a".repeat(251) }],
    ["a currency", { name: "Shop", currency: "USD" }],
    ["a time zone", { name: "Shop", timezone: "UTC" }],
    ["a logo that is no ID", { logoFileId: "logo.png" }],
    ["payment methods (C-23)", { name: "Shop", paymentMethods: ["cash", "bank"] }],
  ])("refuses a body with %s", (_name, body) => {
    expect(businessSettingsUpdateSchema.safeParse(body).success).toBe(false);
  });

  it("accepts the ID of a logo, and null to remove it", () => {
    const id = "0190a1b2-0000-7000-8000-000000000001";

    expect(businessSettingsUpdateSchema.parse({ logoFileId: id })).toEqual({ logoFileId: id });
    expect(businessSettingsUpdateSchema.parse({ logoFileId: null })).toEqual({ logoFileId: null });
  });

  it("accepts the longest values", () => {
    const body = { name: "n".repeat(120), phone: "1".repeat(30), address: "a".repeat(250) };

    expect(businessSettingsUpdateSchema.safeParse(body).success).toBe(true);
  });
});

describe("invoicingSettingsUpdateSchema (API-SET-03)", () => {
  it("accepts each field, and stores the prefix in upper case", () => {
    expect(
      invoicingSettingsUpdateSchema.parse({
        invoicePrefix: " bt-2 ",
        nextInvoiceNumber: 1,
        warrantyText: " 7 days ",
        termsText: "",
        staffPriceLimitPercent: 100,
      }),
    ).toEqual({
      invoicePrefix: "BT-2",
      nextInvoiceNumber: 1,
      warrantyText: "7 days",
      termsText: "",
      staffPriceLimitPercent: 100,
    });
    expect(invoicingSettingsUpdateSchema.safeParse({ staffPriceLimitPercent: 0 }).success).toBe(
      true,
    );
  });

  it.each([
    ["nothing", {}],
    ["a prefix with a space inside", { invoicePrefix: "B T" }],
    ["a prefix with an underscore", { invoicePrefix: "B_T" }],
    ["an empty prefix", { invoicePrefix: "" }],
    ["a prefix of 11 characters", { invoicePrefix: "ABCDEFGHIJK" }],
    ["a next number of zero", { nextInvoiceNumber: 0 }],
    ["a negative next number", { nextInvoiceNumber: -5 }],
    ["a next number with a fraction", { nextInvoiceNumber: 10.5 }],
    ["a next number beyond what a number holds exactly", { nextInvoiceNumber: 2 ** 53 }],
    ["a next number as text", { nextInvoiceNumber: "1001" }],
    ["a limit below zero", { staffPriceLimitPercent: -1 }],
    ["a limit above a hundred", { staffPriceLimitPercent: 101 }],
    ["a limit with a fraction", { staffPriceLimitPercent: 1.5 }],
    ["a warranty text of 2,001 characters", { warrantyText: "w".repeat(2001) }],
    ["a terms text of 2,001 characters", { termsText: "t".repeat(2001) }],
    ["a pad width", { nextInvoiceNumber: 5, padWidth: 3 }],
  ])("refuses a body with %s", (_name, body) => {
    expect(invoicingSettingsUpdateSchema.safeParse(body).success).toBe(false);
  });
});

describe("inventorySettingsUpdateSchema (API-SET-04)", () => {
  it("accepts a threshold, three increasing boundaries and any of the lists", () => {
    const body = {
      lowStockThreshold: 0,
      agingDays: [1, 2, 3],
      suggestions: { color: [" Black ", "Blue"] },
    };

    expect(inventorySettingsUpdateSchema.parse(body)).toEqual({
      lowStockThreshold: 0,
      agingDays: [1, 2, 3],
      suggestions: { color: ["Black", "Blue"] },
    });
    expect(inventorySettingsUpdateSchema.safeParse({ suggestions: { ram: [] } }).success).toBe(
      true,
    );
  });

  it.each([
    ["nothing", {}],
    ["no list in the lists", { suggestions: {} }],
    ["a threshold below zero", { lowStockThreshold: -1 }],
    ["a threshold with a fraction", { lowStockThreshold: 2.5 }],
    ["two boundaries", { agingDays: [30, 60] }],
    ["four boundaries", { agingDays: [30, 60, 90, 120] }],
    ["boundaries that do not increase", { agingDays: [30, 90, 60] }],
    ["two equal boundaries", { agingDays: [30, 30, 90] }],
    ["a boundary of zero", { agingDays: [0, 60, 90] }],
    ["a boundary with a fraction", { agingDays: [30.5, 60, 90] }],
    ["an empty suggestion", { suggestions: { color: ["Black", "  "] } }],
    ["a suggestion of 41 characters", { suggestions: { color: ["c".repeat(41)] } }],
    [
      "a list of 51 values",
      { suggestions: { ram: Array.from({ length: 51 }, (_, n) => `v${n}`) } },
    ],
    ["a value twice in one list", { suggestions: { color: ["Black", "Black"] } }],
    ["a value twice in another letter case", { suggestions: { color: ["Black", " black "] } }],
    ["a list that does not exist", { suggestions: { size: ["Large"] } }],
    ["custom attribute names (C-12)", { attributeNames: { storage: "Disk" } }],
  ])("refuses a body with %s", (_name, body) => {
    expect(inventorySettingsUpdateSchema.safeParse(body).success).toBe(false);
  });

  it("allows the same value in two different lists", () => {
    const body = { suggestions: { storage: ["8 GB"], ram: ["8 GB"] } };

    expect(inventorySettingsUpdateSchema.safeParse(body).success).toBe(true);
  });
});

describe("lookupsResponseSchema (API-SET-05)", () => {
  const LOOKUPS = {
    businessName: "Brother Telecom",
    suggestions: SUGGESTIONS,
    today: "2026-12-03",
  };

  it("accepts the business name, the lists and today's business date", () => {
    expect(lookupsResponseSchema.parse(LOOKUPS)).toEqual(LOOKUPS);
  });

  it.each([
    ["a date that does not exist", { today: "2026-02-30" }],
    ["a time", { today: "2026-12-03T04:00:00.000Z" }],
    ["the staff price limit", { staffPriceLimitPercent: 5 }],
    ["the invoice prefix", { invoicePrefix: "BT" }],
  ])("refuses %s", (_name, change) => {
    expect(lookupsResponseSchema.safeParse({ ...LOOKUPS, ...change }).success).toBe(false);
  });
});
