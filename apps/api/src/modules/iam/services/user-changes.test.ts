import { describe, expect, it } from "vitest";

import type { UserRecord } from "../repositories/user.repository.js";

import {
  auditActionOf,
  changedFields,
  endsSessions,
  fieldsOf,
  only,
  staffPermissions,
  takesAnOwnerAway,
  toManagedUser,
  withChanges,
} from "./user-changes.js";
import type { UserFields } from "./user-changes.js";

const NOW = new Date("2026-12-02T04:00:00.000Z");

const record = (change: Partial<UserRecord> = {}): UserRecord => ({
  id: "0190a1b2-0000-7000-8000-000000000001",
  name: "Rahim Uddin",
  login: "rahim.uddin",
  role: "staff",
  isActive: true,
  mustChangePassword: false,
  pausedUntil: null,
  lastLoginAt: null,
  version: 3,
  hasSecondFactor: false,
  canEnterPurchases: false,
  ...change,
});

const staff: UserFields = {
  name: "Rahim Uddin",
  role: "staff",
  isActive: true,
  allowPurchaseEntry: false,
};
const owner: UserFields = { ...staff, role: "owner" };
const currentPassword = "x";

describe("fieldsOf and withChanges", () => {
  it("reads what an edit can change", () => {
    expect(fieldsOf(record({ canEnterPurchases: true }))).toEqual({
      ...staff,
      allowPurchaseEntry: true,
    });
  });

  it("never gives an Owner purchase entry, whatever is stored or asked", () => {
    expect(fieldsOf(record({ role: "owner", canEnterPurchases: true }))).toEqual(owner);
    expect(withChanges(owner, { allowPurchaseEntry: true, currentPassword })).toEqual(owner);
    expect(
      withChanges({ ...staff, allowPurchaseEntry: true }, { role: "owner", currentPassword }),
    ).toEqual(owner);
  });

  it("changes what the request names and keeps the rest", () => {
    expect(withChanges(staff, { name: "Karim Mia", currentPassword })).toEqual({
      ...staff,
      name: "Karim Mia",
    });
    expect(withChanges(staff, { isActive: false, currentPassword }).isActive).toBe(false);
    expect(
      withChanges(owner, { role: "staff", allowPurchaseEntry: true, currentPassword }),
    ).toEqual({ ...staff, allowPurchaseEntry: true });
  });
});

describe("changedFields and only", () => {
  it("names nothing when nothing differs", () => {
    expect(changedFields(staff, { ...staff })).toEqual([]);
  });

  it("names every field that differs, in a fixed order", () => {
    const after: UserFields = {
      name: "Karim Mia",
      role: "owner",
      isActive: false,
      allowPurchaseEntry: true,
    };

    expect(changedFields(staff, after)).toEqual(["name", "role", "isActive", "allowPurchaseEntry"]);
    expect(only(after, ["role", "isActive"])).toEqual({ role: "owner", isActive: false });
    expect(only(after, [])).toEqual({});
  });
});

describe("takesAnOwnerAway (FR-AUTH-007)", () => {
  it.each([
    ["an Owner made staff", owner, { ...owner, role: "staff" as const }, true],
    ["an Owner switched off", owner, { ...owner, isActive: false }, true],
    ["an Owner renamed", owner, { ...owner, name: "Other" }, false],
    ["an Owner who is already off, made staff", { ...owner, isActive: false }, staff, false],
    ["staff switched off", staff, { ...staff, isActive: false }, false],
    ["staff made Owner", staff, owner, false],
    ["an Owner switched on", { ...owner, isActive: false }, owner, false],
  ])("%s: %s", (_name, before, after, expected) => {
    expect(takesAnOwnerAway(before, after)).toBe(expected);
  });
});

describe("endsSessions (document 09 §2.4)", () => {
  it("is false for a change of name alone, and for no change", () => {
    expect(endsSessions(["name"])).toBe(false);
    expect(endsSessions([])).toBe(false);
  });

  it.each([["role"], ["isActive"], ["allowPurchaseEntry"]] as const)(
    "is true for a change of %s",
    (field) => {
      expect(endsSessions([field])).toBe(true);
      expect(endsSessions(["name", field])).toBe(true);
    },
  );
});

describe("auditActionOf", () => {
  it("calls an edit by its most important change", () => {
    expect(auditActionOf(["name", "role", "isActive"], owner)).toBe("user.role_change");
    expect(auditActionOf(["isActive", "allowPurchaseEntry"], { ...staff, isActive: false })).toBe(
      "user.deactivate",
    );
    expect(auditActionOf(["isActive"], staff)).toBe("user.activate");
    expect(auditActionOf(["name", "allowPurchaseEntry"], staff)).toBe("user.permission_change");
    expect(auditActionOf(["name"], staff)).toBe("user.update");
  });
});

describe("staffPermissions (document 09 §3.1)", () => {
  it("is the right to sell, and purchase entry only when allowed", () => {
    expect(staffPermissions(false)).toEqual(["sales.create"]);
    expect(staffPermissions(true)).toEqual(["sales.create", "purchase.create"]);
  });
});

describe("toManagedUser", () => {
  it("shows a pause only while it lasts", () => {
    expect(toManagedUser(record({ pausedUntil: new Date(NOW.getTime() + 1) }), NOW).isPaused).toBe(
      true,
    );
    expect(toManagedUser(record({ pausedUntil: NOW }), NOW).isPaused).toBe(false);
    expect(toManagedUser(record(), NOW).isPaused).toBe(false);
  });

  it("gives times as text, and no purchase entry to an Owner", () => {
    const view = toManagedUser(
      record({ role: "owner", canEnterPurchases: true, lastLoginAt: NOW, hasSecondFactor: true }),
      NOW,
    );

    expect(view).toEqual({
      id: "0190a1b2-0000-7000-8000-000000000001",
      name: "Rahim Uddin",
      login: "rahim.uddin",
      role: "owner",
      isActive: true,
      allowPurchaseEntry: false,
      mustChangePassword: false,
      isPaused: false,
      hasSecondFactor: true,
      lastLoginAt: "2026-12-02T04:00:00.000Z",
      version: 3,
    });
  });
});
