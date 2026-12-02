import { describe, expect, it } from "vitest";

import {
  lineOfAuditEntry,
  lineOfEventGroup,
  lineOfFailedRun,
  NOTICE_AUDIT_ACTIONS,
  NOTICE_EVENT_KINDS,
  NOTICE_JOBS,
  toNotice,
} from "./notice-lines.js";
import type { NoticeDraft } from "./notice-lines.js";

const AT = new Date("2026-12-02T04:00:00.000Z");
const ACTOR = "0190a1b2-0000-7000-8000-00000000000a";
const ACCOUNT = "0190a1b2-0000-7000-8000-00000000000b";

const entry = (action: string, change: object = {}) => ({
  occurredAt: AT,
  actorId: ACTOR,
  action,
  entityId: ACCOUNT,
  reason: "",
  after: null as unknown,
  ...change,
});

describe("lineOfAuditEntry (document 09 §2.7)", () => {
  it("makes a line of a new Owner account, and none of a new staff account", () => {
    const owner = lineOfAuditEntry(entry("user.create", { after: { role: "owner" } }));

    expect(owner).toEqual({
      kind: "owner_created",
      occurredAt: AT,
      count: 1,
      accountId: ACCOUNT,
      actorId: ACTOR,
      role: "owner",
      operator: null,
      job: null,
    });
    expect(lineOfAuditEntry(entry("user.create", { after: { role: "staff" } }))).toBeUndefined();
    expect(lineOfAuditEntry(entry("user.create"))).toBeUndefined();
    expect(lineOfAuditEntry(entry("user.create", { after: "owner" }))).toBeUndefined();
  });

  it("gives a role change the role the account has now", () => {
    const made = lineOfAuditEntry(entry("user.role_change", { after: { role: "staff" } }));
    const odd = lineOfAuditEntry(entry("user.role_change", { after: { role: "manager" } }));

    expect(made).toMatchObject({ kind: "role_changed", role: "staff" });
    expect(odd).toMatchObject({ kind: "role_changed", role: null });
  });

  it.each([
    ["user.permission_change", "permission_changed"],
    ["user.password_reset", "password_reset"],
    ["user.totp_reset", "authenticator_reset"],
  ])("makes %s the line %s", (action, kind) => {
    expect(lineOfAuditEntry(entry(action))).toMatchObject({
      kind,
      accountId: ACCOUNT,
      actorId: ACTOR,
      role: null,
      operator: null,
    });
  });

  it("names the operator of the recovery tool, which has no actor", () => {
    const line = lineOfAuditEntry(
      entry("auth.owner_recovered", { actorId: null, reason: "An Operator" }),
    );

    expect(line).toMatchObject({
      kind: "owner_recovered",
      actorId: null,
      accountId: ACCOUNT,
      operator: "An Operator",
    });
  });

  it.each(["user.update", "user.deactivate", "auth.login", "auth.totp_replaced", "sale.confirm"])(
    "makes no line of %s",
    (action) => {
      expect(lineOfAuditEntry(entry(action, { after: { role: "owner" } }))).toBeUndefined();
    },
  );

  it("knows a line for every action it asks the audit history for", () => {
    for (const action of NOTICE_AUDIT_ACTIONS) {
      expect(lineOfAuditEntry(entry(action, { after: { role: "owner" } })), action).toBeDefined();
    }
  });
});

describe("lineOfEventGroup and lineOfFailedRun", () => {
  it("makes one line of a group of security events, with how many it stands for", () => {
    for (const kind of NOTICE_EVENT_KINDS) {
      expect(lineOfEventGroup({ kind, userId: ACCOUNT, count: 3, latest: AT }), kind).toEqual({
        kind,
        occurredAt: AT,
        count: 3,
        accountId: ACCOUNT,
        actorId: null,
        role: null,
        operator: null,
        job: null,
      });
    }
  });

  it("makes no line of a kind that is not a notice", () => {
    const group = { userId: null, count: 9, latest: AT };

    expect(lineOfEventGroup({ ...group, kind: "login_failed" })).toBeUndefined();
    expect(lineOfEventGroup({ ...group, kind: "forbidden" })).toBeUndefined();
  });

  it("makes a line of a failed job, about nobody", () => {
    expect(lineOfFailedRun({ job: "reconciliation", at: AT })).toEqual({
      kind: "job_failed",
      occurredAt: AT,
      count: 1,
      accountId: null,
      actorId: null,
      role: null,
      operator: null,
      job: "reconciliation",
    });
    expect(NOTICE_JOBS).toContain("reconciliation");
  });
});

describe("toNotice", () => {
  const draft = (change: Partial<NoticeDraft>): NoticeDraft => ({
    kind: "password_reset",
    occurredAt: AT,
    count: 1,
    accountId: null,
    actorId: null,
    role: null,
    operator: null,
    job: null,
    ...change,
  });
  const names = new Map([
    [ACCOUNT, { id: ACCOUNT, name: "Rahim Uddin", login: "rahim.uddin" }],
    [ACTOR, { id: ACTOR, name: "The Owner", login: "the.owner" }],
  ]);

  it("is empty with nothing to acknowledge when there are no lines", () => {
    expect(toNotice([], names)).toEqual({ items: [], through: null });
  });

  it("puts the newest line first and gives its time as `through`", () => {
    const older = new Date(AT.getTime() - 60_000);
    const newer = new Date(AT.getTime() + 60_000);

    const notice = toNotice(
      [draft({ occurredAt: AT }), draft({ occurredAt: newer }), draft({ occurredAt: older })],
      names,
    );

    expect(notice.items.map((item) => item.occurredAt)).toEqual([
      newer.toISOString(),
      AT.toISOString(),
      older.toISOString(),
    ]);
    expect(notice.through).toBe(newer.toISOString());
  });

  it("names the account and the actor, and leaves out one it has no name for", () => {
    const unknown = "0190a1b2-0000-7000-8000-0000000000ff";

    const notice = toNotice(
      [
        draft({ accountId: ACCOUNT, actorId: ACTOR }),
        draft({ accountId: unknown, actorId: unknown }),
      ],
      names,
    );

    expect(notice.items[0]).toMatchObject({
      account: { id: ACCOUNT, name: "Rahim Uddin", login: "rahim.uddin" },
      actor: { id: ACTOR, name: "The Owner", login: "the.owner" },
    });
    expect(notice.items[1]).toMatchObject({ account: null, actor: null });
  });
});
