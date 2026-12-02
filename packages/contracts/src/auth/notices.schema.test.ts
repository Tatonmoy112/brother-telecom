import { describe, expect, it } from "vitest";

import {
  acknowledgeNoticesRequestSchema,
  NOTICE_KINDS,
  securityNoticeLineSchema,
  securityNoticeResponseSchema,
} from "./notices.schema.js";

const PERSON = {
  id: "0190a1b2-0000-7000-8000-000000000001",
  name: "Rahim Uddin",
  login: "rahim.uddin",
};

const LINE = {
  kind: "password_reset",
  occurredAt: "2026-12-02T04:00:00.000Z",
  count: 1,
  account: PERSON,
  actor: { ...PERSON, id: "0190a1b2-0000-7000-8000-000000000002" },
  role: null,
  operator: null,
  job: null,
};

describe("securityNoticeLineSchema (API-AUTH-18)", () => {
  it("accepts a line of every kind", () => {
    for (const kind of NOTICE_KINDS) {
      expect(securityNoticeLineSchema.safeParse({ ...LINE, kind }).success, kind).toBe(true);
    }
    expect(NOTICE_KINDS).toHaveLength(12);
  });

  it("accepts a line about nobody, done by nobody: a failed job", () => {
    const line = { ...LINE, kind: "job_failed", account: null, actor: null, job: "reconciliation" };

    expect(securityNoticeLineSchema.parse(line)).toEqual(line);
  });

  it("accepts the role after a change and the operator of a recovery", () => {
    expect(securityNoticeLineSchema.safeParse({ ...LINE, role: "owner" }).success).toBe(true);
    expect(securityNoticeLineSchema.safeParse({ ...LINE, operator: "An Operator" }).success).toBe(
      true,
    );
  });

  it.each([
    ["an unknown kind", { kind: "login_failed" }],
    ["a count of zero", { count: 0 }],
    ["a count that is no whole number", { count: 1.5 }],
    ["a time that is none", { occurredAt: "yesterday" }],
    ["a role that does not exist", { role: "manager" }],
    ["a network address", { ip: "203.0.113.5" }],
    ["a detail of the request", { detail: { route: "/sales" } }],
  ])("refuses a line with %s", (_name, change) => {
    expect(securityNoticeLineSchema.safeParse({ ...LINE, ...change }).success).toBe(false);
  });

  it("refuses a person with more than a name: no hash, no role", () => {
    const account = { ...PERSON, passwordHash: "x" };

    expect(securityNoticeLineSchema.safeParse({ ...LINE, account }).success).toBe(false);
  });
});

describe("securityNoticeResponseSchema", () => {
  it("accepts an empty notice, which has nothing to acknowledge", () => {
    expect(securityNoticeResponseSchema.parse({ items: [], through: null })).toEqual({
      items: [],
      through: null,
    });
  });

  it("accepts lines with the time to acknowledge them through", () => {
    const notice = { items: [LINE], through: LINE.occurredAt };

    expect(securityNoticeResponseSchema.parse(notice)).toEqual(notice);
  });

  it("refuses a notice without `through`", () => {
    expect(securityNoticeResponseSchema.safeParse({ items: [] }).success).toBe(false);
  });
});

describe("acknowledgeNoticesRequestSchema (API-AUTH-19)", () => {
  it("reads the time the notice was seen through", () => {
    const parsed = acknowledgeNoticesRequestSchema.parse({ through: "2026-12-02T04:00:00.123Z" });

    expect(parsed.through).toBeInstanceOf(Date);
    expect(parsed.through.toISOString()).toBe("2026-12-02T04:00:00.123Z");
  });

  it.each([
    ["nothing", {}],
    ["a text that is no time", { through: "now" }],
    ["a date without a time", { through: "2026-12-02" }],
    ["a number", { through: 1_796_000_000_000 }],
    ["null", { through: null }],
    ["an extra field", { through: "2026-12-02T04:00:00.000Z", all: true }],
  ])("refuses a body with %s", (_name, body) => {
    expect(acknowledgeNoticesRequestSchema.safeParse(body).success).toBe(false);
  });
});
