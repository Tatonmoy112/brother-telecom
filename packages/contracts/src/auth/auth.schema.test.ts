import { describe, expect, it } from "vitest";

import {
  loginRequestSchema,
  loginResponseSchema,
  PERMISSIONS,
  sessionUserSchema,
} from "./auth.schema.js";

const USER = {
  id: "0190a1b2-0000-7000-8000-000000000001",
  name: "Rahim Uddin",
  login: "rahim.uddin",
  role: "staff",
  permissions: ["sales.create"],
  mustChangePassword: false,
};

describe("loginRequestSchema (API-AUTH-01)", () => {
  it("accepts a login name and a password", () => {
    expect(loginRequestSchema.parse({ login: "rahim.uddin", password: "tk7-Mango!" })).toEqual({
      login: "rahim.uddin",
      password: "tk7-Mango!",
    });
  });

  it("removes spaces around the login name and none of the password", () => {
    expect(loginRequestSchema.parse({ login: "  rahim.uddin ", password: "  kept  " })).toEqual({
      login: "rahim.uddin",
      password: "  kept  ",
    });
  });

  it("does not judge the login name or the password: a wrong one is refused by sign-in, with the one answer every refusal gets", () => {
    for (const login of ["a", "no such user", "' or 1=1 --", "<script>", "রহিম", "x".repeat(200)]) {
      expect(loginRequestSchema.safeParse({ login, password: "x" }).success).toBe(true);
    }
    expect(
      loginRequestSchema.safeParse({ login: "rahim", password: "p".repeat(100_000) }).success,
    ).toBe(true);
  });

  it.each([
    ["no login", { password: "x" }],
    ["no password", { login: "rahim" }],
    ["an empty login", { login: "", password: "x" }],
    ["a login of spaces", { login: "   ", password: "x" }],
    ["an empty password", { login: "rahim", password: "" }],
    ["a login over 200 characters", { login: "x".repeat(201), password: "x" }],
    ["a number as password", { login: "rahim", password: 12345678 }],
    ["an extra field", { login: "rahim", password: "x", role: "owner" }],
    ["nothing", undefined],
    ["a list", ["rahim", "x"]],
  ])("refuses %s", (_name, body) => {
    expect(loginRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("sessionUserSchema (API-AUTH-03)", () => {
  it("accepts a staff member and an Owner", () => {
    expect(sessionUserSchema.parse(USER)).toEqual(USER);
    expect(
      sessionUserSchema.safeParse({ ...USER, role: "owner", permissions: [...PERMISSIONS] })
        .success,
    ).toBe(true);
  });

  it.each([
    ["an unknown role", { role: "admin" }],
    ["an unknown permission", { permissions: ["sales.create", "everything"] }],
    ["a password hash", { passwordHash: "$argon2id$…" }],
    ["an internal field", { isActive: true }],
    ["no flag for the password change", { mustChangePassword: undefined }],
  ])("refuses a user with %s", (_name, change) => {
    expect(sessionUserSchema.safeParse({ ...USER, ...change }).success).toBe(false);
  });

  it("lists the nine permissions of document 09 §3.1", () => {
    expect([...PERMISSIONS].sort()).toEqual([
      "catalog.manage",
      "cost.view",
      "inventory.adjust",
      "purchase.create",
      "reports.view",
      "sales.create",
      "sales.refund",
      "settings.manage",
      "users.manage",
    ]);
  });
});

describe("loginResponseSchema", () => {
  it("is either the signed-in user or a request for the second step, never both", () => {
    expect(loginResponseSchema.safeParse({ user: USER }).success).toBe(true);
    expect(
      loginResponseSchema.safeParse({ codeRequired: true, pendingToken: "t".repeat(43) }).success,
    ).toBe(true);
    expect(
      loginResponseSchema.safeParse({
        user: USER,
        codeRequired: true,
        pendingToken: "t".repeat(43),
      }).success,
    ).toBe(false);
    expect(
      loginResponseSchema.safeParse({ codeRequired: false, pendingToken: "t".repeat(43) }).success,
    ).toBe(false);
    expect(loginResponseSchema.safeParse({}).success).toBe(false);
  });
});
