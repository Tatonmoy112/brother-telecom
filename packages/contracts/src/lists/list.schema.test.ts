import { describe, expect, it } from "vitest";
import { z } from "zod";

import { deviceStatusSchema } from "../primitives/enums.schema.js";

import { listQuerySchema } from "./list-query.schema.js";
import { listResponseSchema, noSummarySchema } from "./list-response.schema.js";

// The staff view of a device list: it may sort by code and age, and filter by status.
const staffDevices = listQuerySchema({
  sortKeys: ["code", "acquiredOn"],
  filters: { status: deviceStatusSchema.optional() },
});

describe("listQuerySchema (document 07 §1.1)", () => {
  it("applies the defaults to an empty query", () => {
    expect(staffDevices.parse({})).toEqual({ page: 1, pageSize: 25 });
  });

  it("reads query strings as numbers, a sort and a filter", () => {
    expect(
      staffDevices.parse({ page: "3", pageSize: "50", sort: "-acquiredOn", status: "in_stock" }),
    ).toEqual({
      page: 3,
      pageSize: 50,
      sort: { key: "acquiredOn", descending: true },
      status: "in_stock",
    });
  });

  it("reads an ascending sort", () => {
    expect(staffDevices.parse({ sort: "code" }).sort).toEqual({ key: "code", descending: false });
  });

  it("accepts the last page and the largest page size", () => {
    expect(staffDevices.parse({ page: "1000", pageSize: "100" })).toMatchObject({
      page: 1000,
      pageSize: 100,
    });
  });

  it("trims the search text", () => {
    expect(staffDevices.parse({ q: " 3569 " }).q).toBe("3569");
  });

  it.each([
    ["page 0", { page: "0" }],
    ["page 1001", { page: "1001" }],
    ["a page that is not a number", { page: "abc" }],
    ["a fraction of a page", { page: "1.5" }],
    ["an empty page", { page: "" }],
    ["page size 0", { pageSize: "0" }],
    ["page size 101", { pageSize: "101" }],
    ["a parameter given twice", { page: ["1", "2"] }],
    ["search text of 101 characters", { q: "x".repeat(101) }],
    ["a status that does not exist", { status: "lost" }],
  ])("refuses %s", (_name, query) => {
    expect(staffDevices.safeParse(query).success).toBe(false);
  });

  // FR-GEN-019: a field the user may not see is refused exactly as a field that does not exist.
  it("refuses a sort key outside this view's list, hidden or unknown alike", () => {
    const hidden = staffDevices.safeParse({ sort: "costMinor" });
    const unknown = staffDevices.safeParse({ sort: "noSuchField" });

    expect(hidden.success).toBe(false);
    expect(unknown.success).toBe(false);
    expect(hidden.error?.issues[0]?.message).toBe(unknown.error?.issues[0]?.message);
  });

  it("refuses a filter outside this view's list", () => {
    expect(staffDevices.safeParse({ supplierId: "x" }).success).toBe(false);
  });

  it("works for a list with no filters and no sorting", () => {
    const plain = listQuerySchema({ sortKeys: [], filters: {} });
    expect(plain.parse({})).toEqual({ page: 1, pageSize: 25 });
    expect(plain.safeParse({ sort: "name" }).success).toBe(false);
  });
});

describe("listResponseSchema", () => {
  const item = z.strictObject({ id: z.string(), code: z.string() });
  const summary = z.strictObject({ count: z.number() });
  const page = listResponseSchema(item, summary);

  it("accepts a page of items with a summary", () => {
    const body = {
      items: [{ id: "a", code: "DEV-000001" }],
      page: 1,
      pageSize: 25,
      total: 132,
      summary: { count: 132 },
    };
    expect(page.parse(body)).toEqual(body);
  });

  it("accepts an empty page", () => {
    expect(
      page.parse({ items: [], page: 1, pageSize: 25, total: 0, summary: { count: 0 } }).items,
    ).toEqual([]);
  });

  it("takes an empty summary for a list that has no figures", () => {
    const bare = listResponseSchema(item, noSummarySchema);
    expect(bare.parse({ items: [], page: 1, pageSize: 25, total: 0, summary: {} }).summary).toEqual(
      {},
    );
  });

  it.each([
    ["a negative total", { items: [], page: 1, pageSize: 25, total: -1, summary: { count: 0 } }],
    [
      "an item with a field it should not have",
      {
        items: [{ id: "a", code: "DEV-000001", costMinor: 5 }],
        page: 1,
        pageSize: 25,
        total: 1,
        summary: { count: 1 },
      },
    ],
    ["a missing summary", { items: [], page: 1, pageSize: 25, total: 0 }],
    [
      "an extra top-level field",
      { items: [], page: 1, pageSize: 25, total: 0, summary: { count: 0 }, secret: true },
    ],
  ])("refuses %s", (_name, body) => {
    expect(page.safeParse(body).success).toBe(false);
  });
});
