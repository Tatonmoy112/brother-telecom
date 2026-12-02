import { describe, expect, it } from "vitest";

import {
  managedUserSchema,
  passwordConfirmRequestSchema,
  resetPasswordRequestSchema,
  userCreateRequestSchema,
  userListQuerySchema,
  userListResponseSchema,
  userUpdateRequestSchema,
} from "./users.schema.js";

const USER = {
  id: "0190a1b2-0000-7000-8000-000000000001",
  name: "Rahim Uddin",
  login: "rahim.uddin",
  role: "staff",
  isActive: true,
  allowPurchaseEntry: false,
  mustChangePassword: true,
  isPaused: false,
  hasSecondFactor: false,
  lastLoginAt: null,
  version: 1,
};

const CREATE = {
  name: "Rahim Uddin",
  login: "rahim.uddin",
  role: "staff",
  temporaryPassword: "a-brand-new-Temp-41",
  currentPassword: "the green rickshaw waits",
};

describe("managedUserSchema (API-AUTH-05)", () => {
  it("accepts a user as the Users screen shows them", () => {
    expect(managedUserSchema.parse(USER)).toEqual(USER);
    expect(
      managedUserSchema.safeParse({ ...USER, lastLoginAt: "2026-12-02T04:00:00.000Z" }).success,
    ).toBe(true);
  });

  it.each(["passwordHash", "password", "permissions", "secret"])("has no place for %s", (key) => {
    expect(managedUserSchema.safeParse({ ...USER, [key]: "x" }).success).toBe(false);
  });

  it("refuses a version below one", () => {
    expect(managedUserSchema.safeParse({ ...USER, version: 0 }).success).toBe(false);
  });
});

describe("userListQuerySchema and userListResponseSchema", () => {
  it("has the defaults of every list", () => {
    expect(userListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 });
  });

  it("sorts by name or login, either way", () => {
    expect(userListQuerySchema.parse({ sort: "-login" }).sort).toEqual({
      key: "login",
      descending: true,
    });
    expect(userListQuerySchema.parse({ sort: "name" }).sort).toEqual({
      key: "name",
      descending: false,
    });
  });

  it.each([{ sort: "passwordHash" }, { sort: "role" }, { role: "owner" }, { page: "0" }])(
    "refuses %j",
    (query) => {
      expect(userListQuerySchema.safeParse(query).success).toBe(false);
    },
  );

  it("accepts a page of users", () => {
    const page = { items: [USER], page: 1, pageSize: 25, total: 1, summary: {} };

    expect(userListResponseSchema.parse(page)).toEqual(page);
  });
});

describe("userCreateRequestSchema (API-AUTH-06)", () => {
  it("accepts a new user, with purchase entry off and the account active unless said otherwise", () => {
    expect(userCreateRequestSchema.parse(CREATE)).toEqual({
      ...CREATE,
      allowPurchaseEntry: false,
      isActive: true,
    });
  });

  it("removes spaces around the name and the login, and none of the passwords", () => {
    const parsed = userCreateRequestSchema.parse({
      ...CREATE,
      name: "  Rahim Uddin ",
      login: " rahim.uddin ",
      temporaryPassword: "  spaces are kept  ",
    });

    expect(parsed.name).toBe("Rahim Uddin");
    expect(parsed.login).toBe("rahim.uddin");
    expect(parsed.temporaryPassword).toBe("  spaces are kept  ");
  });

  it.each([
    ["an empty name", { name: "   " }],
    ["a name of 81 characters", { name: "n".repeat(81) }],
    ["a login with a space", { login: "rahim uddin" }],
    ["a login of two characters", { login: "ru" }],
    ["a login of 41 characters", { login: "r".repeat(41) }],
    ["a role that does not exist", { role: "manager" }],
    ["an empty temporary password", { temporaryPassword: "" }],
    ["an empty current password", { currentPassword: "" }],
    ["a permission list", { permissions: ["users.manage"] }],
    ["a text for a switch", { allowPurchaseEntry: "yes" }],
  ])("refuses %s", (_name, change) => {
    expect(userCreateRequestSchema.safeParse({ ...CREATE, ...change }).success).toBe(false);
  });

  it.each(["name", "login", "role", "temporaryPassword", "currentPassword"])(
    "refuses a body without %s",
    (key) => {
      const body = Object.fromEntries(Object.entries(CREATE).filter(([name]) => name !== key));

      expect(userCreateRequestSchema.safeParse(body).success).toBe(false);
    },
  );

  it("accepts a name of 80 characters and a login of 40", () => {
    const body = { ...CREATE, name: "n".repeat(80), login: "r".repeat(40) };

    expect(userCreateRequestSchema.safeParse(body).success).toBe(true);
  });
});

describe("userUpdateRequestSchema (API-AUTH-07)", () => {
  const currentPassword = CREATE.currentPassword;

  it.each([
    { name: "Karim Mia" },
    { role: "owner" },
    { isActive: false },
    { allowPurchaseEntry: true },
    { name: "Karim Mia", role: "staff", isActive: true, allowPurchaseEntry: false },
  ])("accepts %j", (change) => {
    expect(userUpdateRequestSchema.parse({ ...change, currentPassword })).toEqual({
      ...change,
      currentPassword,
    });
  });

  it("refuses a body with nothing to change", () => {
    expect(userUpdateRequestSchema.safeParse({ currentPassword }).success).toBe(false);
  });

  it.each([
    ["no current password", { name: "Karim Mia" }],
    ["a login", { login: "karim.mia", currentPassword }],
    ["a password", { temporaryPassword: "a-brand-new-Temp-41", currentPassword }],
    ["a version", { name: "Karim Mia", version: 3, currentPassword }],
    ["an empty name", { name: " ", currentPassword }],
  ])("refuses a body with %s", (_name, body) => {
    expect(userUpdateRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("resetPasswordRequestSchema and passwordConfirmRequestSchema (API-AUTH-08, 09, 17)", () => {
  it("accept exactly their fields", () => {
    const reset = { temporaryPassword: "a-brand-new-Temp-41", currentPassword: "mine" };

    expect(resetPasswordRequestSchema.parse(reset)).toEqual(reset);
    expect(passwordConfirmRequestSchema.parse({ currentPassword: "mine" })).toEqual({
      currentPassword: "mine",
    });
  });

  it("refuse a missing password and an extra field", () => {
    expect(resetPasswordRequestSchema.safeParse({ currentPassword: "mine" }).success).toBe(false);
    expect(resetPasswordRequestSchema.safeParse({ temporaryPassword: "x" }).success).toBe(false);
    expect(passwordConfirmRequestSchema.safeParse({}).success).toBe(false);
    expect(
      passwordConfirmRequestSchema.safeParse({ currentPassword: "mine", force: true }).success,
    ).toBe(false);
  });
});
