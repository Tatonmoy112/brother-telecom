import { describe, expect, it } from "vitest";

import {
  auditEntryDetailSchema,
  auditEntrySchema,
  auditExportQuerySchema,
  auditListQuerySchema,
  auditListResponseSchema,
} from "./audit.schema.js";

// The audit history (document 07, API-AUD-01 to 03; SRS FR-AUD-004).

const ID = "0190a1b2-0000-7000-8000-000000000001";
const ACTOR = { id: "0190a1b2-0000-7000-8000-000000000002", name: "An Owner", login: "an.owner" };

const ENTRY = {
  id: ID,
  occurredAt: "2026-12-03T04:00:00.000Z",
  action: "settings.business",
  entityType: "settings",
  entityId: null,
  reference: "",
  reason: "",
  actor: ACTOR,
};

describe("auditListQuerySchema (API-AUD-01)", () => {
  it("gives the first page of 25 when nothing is asked", () => {
    expect(auditListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
  });

  it("reads every filter", () => {
    const query = {
      page: "2",
      pageSize: "50",
      q: " BT-1001 ",
      sort: "-occurredAt",
      from: "2026-12-01",
      to: "2026-12-03",
      action: "sale.confirm",
      actorId: ACTOR.id.toUpperCase(),
    };

    expect(auditListQuerySchema.parse(query)).toEqual({
      page: 2,
      pageSize: 50,
      q: "BT-1001",
      sort: { key: "occurredAt", descending: true },
      from: "2026-12-01",
      to: "2026-12-03",
      action: "sale.confirm",
      actorId: ACTOR.id,
    });
  });

  it("accepts one day as both ends, and either end alone", () => {
    expect(auditListQuerySchema.safeParse({ from: "2026-12-03", to: "2026-12-03" }).success).toBe(
      true,
    );
    expect(auditListQuerySchema.safeParse({ from: "2026-12-03" }).success).toBe(true);
    expect(auditListQuerySchema.safeParse({ to: "2026-12-03" }).success).toBe(true);
  });

  it("refuses a range that ends before it begins, on `to`", () => {
    const parsed = auditListQuerySchema.safeParse({ from: "2026-12-03", to: "2026-12-02" });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path.join("."))).toEqual(["to"]);
  });

  it.each([
    ["a day that does not exist", { from: "2026-02-30" }],
    ["a date with a time", { to: "2026-12-03T00:00:00Z" }],
    ["an action with a capital", { action: "Sale.confirm" }],
    ["an action with a space", { action: "sale confirm" }],
    ["an action of one word", { action: "sale" }],
    ["an action that tries a pattern", { action: "sale.%" }],
    ["an action of 101 characters", { action: `a.${"b".repeat(99)}` }],
    ["an actor that is no ID", { actorId: "someone" }],
    ["an unknown sort key", { sort: "action" }],
    ["an unknown parameter", { entityType: "sale" }],
    ["a page size of 101", { pageSize: "101" }],
    ["page 0", { page: "0" }],
    ["a search of 101 characters", { q: "x".repeat(101) }],
  ])("refuses %s", (_name, query) => {
    expect(auditListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe("auditExportQuerySchema (API-AUD-03)", () => {
  it("takes the filters of the list", () => {
    const query = { q: "x", sort: "occurredAt", from: "2026-12-01", action: "auth.login" };

    expect(auditExportQuerySchema.parse(query)).toEqual({
      q: "x",
      sort: { key: "occurredAt", descending: false },
      from: "2026-12-01",
      action: "auth.login",
    });
    expect(auditExportQuerySchema.parse({})).toEqual({});
  });

  it("has no pages: an export is every matching row", () => {
    expect(auditExportQuerySchema.safeParse({ page: "1" }).success).toBe(false);
    expect(auditExportQuerySchema.safeParse({ pageSize: "10" }).success).toBe(false);
  });

  it("refuses a range that ends before it begins", () => {
    expect(auditExportQuerySchema.safeParse({ from: "2026-12-03", to: "2026-12-02" }).success).toBe(
      false,
    );
  });
});

describe("auditEntrySchema and the list response", () => {
  it("accepts an entry, and one written by nobody about nothing", () => {
    expect(auditEntrySchema.parse(ENTRY)).toEqual(ENTRY);
    expect(auditEntrySchema.safeParse({ ...ENTRY, actor: null, entityId: ID }).success).toBe(true);
  });

  it("refuses an entry of the list that carries values or an address", () => {
    expect(auditEntrySchema.safeParse({ ...ENTRY, before: {} }).success).toBe(false);
    expect(auditEntrySchema.safeParse({ ...ENTRY, after: {} }).success).toBe(false);
    expect(auditEntrySchema.safeParse({ ...ENTRY, ip: "10.0.0.1" }).success).toBe(false);
  });

  it("accepts a page of the list", () => {
    const page = { items: [ENTRY], page: 1, pageSize: 25, total: 1, summary: {} };

    expect(auditListResponseSchema.parse(page)).toEqual(page);
  });
});

describe("auditEntryDetailSchema (API-AUD-02)", () => {
  const DETAIL = {
    ...ENTRY,
    before: { name: "Old" },
    after: { name: "New" },
    requestId: "01JE0000000000000000000000",
    ip: "10.0.0.1",
  };

  it("carries the values before and after, the request and the address", () => {
    expect(auditEntryDetailSchema.parse(DETAIL)).toEqual(DETAIL);
  });

  it("accepts an entry without values or an address", () => {
    const bare = { ...DETAIL, before: null, after: null, ip: null };

    expect(auditEntryDetailSchema.parse(bare)).toEqual(bare);
  });

  it("refuses a detail without its request ID", () => {
    const { requestId: _requestId, ...rest } = DETAIL;

    expect(auditEntryDetailSchema.safeParse(rest).success).toBe(false);
  });
});
