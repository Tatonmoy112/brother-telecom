import { describe, expect, it } from "vitest";

import {
  loginRequestSchema,
  loginResponseSchema,
  loginVerifyRequestSchema,
  PERMISSIONS,
  sessionUserSchema,
  totpConfirmRequestSchema,
  totpConfirmResponseSchema,
  totpEnrolRequestSchema,
  totpEnrolResponseSchema,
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

describe("loginVerifyRequestSchema (API-AUTH-10)", () => {
  it("accepts a pending token with an authenticator code or a backup code", () => {
    expect(
      loginVerifyRequestSchema.parse({ pendingToken: "t".repeat(43), code: "123456" }),
    ).toEqual({ pendingToken: "t".repeat(43), code: "123456" });
    expect(
      loginVerifyRequestSchema.safeParse({ pendingToken: "t".repeat(43), code: "k7mq2-xprt9" })
        .success,
    ).toBe(true);
  });

  it("does not judge either value: a wrong one is refused by sign-in, like every other refusal", () => {
    for (const [pendingToken, code] of [
      ["not-a-token", "123456"],
      ["t".repeat(43), "000"],
      ["<script>", "' or 1=1 --"],
    ]) {
      expect(loginVerifyRequestSchema.safeParse({ pendingToken, code }).success).toBe(true);
    }
  });

  it.each([
    ["no code", { pendingToken: "t" }],
    ["no token", { code: "123456" }],
    ["an empty code", { pendingToken: "t", code: "" }],
    ["an empty token", { pendingToken: "", code: "123456" }],
    ["a number as code", { pendingToken: "t", code: 123456 }],
    ["a token over 200 characters", { pendingToken: "t".repeat(201), code: "123456" }],
    ["a code over 64 characters", { pendingToken: "t", code: "1".repeat(65) }],
    ["an extra field", { pendingToken: "t", code: "123456", login: "owner" }],
    ["nothing", undefined],
  ])("refuses %s", (_name, body) => {
    expect(loginVerifyRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("totpEnrolRequestSchema (API-AUTH-14)", () => {
  it("is empty for a first enrolment", () => {
    expect(totpEnrolRequestSchema.parse({})).toEqual({});
  });

  it("carries the password and a code when a confirmed authenticator is replaced", () => {
    expect(
      totpEnrolRequestSchema.safeParse({ currentPassword: "tk7-Mango!", code: "123456" }).success,
    ).toBe(true);
  });

  it.each([
    ["a password over 128 characters", { currentPassword: "x".repeat(129) }],
    ["a number as code", { code: 123456 }],
    ["an unknown field", { secret: "GEZDGNBVGY3TQOJQ" }],
    ["nothing", undefined],
  ])("refuses %s", (_name, body) => {
    expect(totpEnrolRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("totpEnrolResponseSchema", () => {
  it("is the secret and the address for the QR code, and nothing else", () => {
    const answer = { secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", otpauthUri: "otpauth://totp/x" };

    expect(totpEnrolResponseSchema.parse(answer)).toEqual(answer);
    expect(totpEnrolResponseSchema.safeParse({ ...answer, userId: "x" }).success).toBe(false);
    expect(totpEnrolResponseSchema.safeParse({ secret: answer.secret }).success).toBe(false);
  });
});

describe("totpConfirmRequestSchema (API-AUTH-15)", () => {
  it("accepts six digits, with spaces around them removed", () => {
    expect(totpConfirmRequestSchema.parse({ code: " 012345 " })).toEqual({ code: "012345" });
  });

  it.each([
    ["five digits", { code: "12345" }],
    ["seven digits", { code: "1234567" }],
    ["letters", { code: "abcdef" }],
    ["a backup code", { code: "K7MQ2XPRT9" }],
    ["a number", { code: 123456 }],
    ["no code", {}],
    ["an extra field", { code: "123456", confirmed: true }],
  ])("refuses %s", (_name, body) => {
    expect(totpConfirmRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("totpConfirmResponseSchema", () => {
  it("is exactly ten backup codes", () => {
    const backupCodes = Array.from({ length: 10 }, (_, index) => `K7MQ2XPRT${String(index)}`);

    expect(totpConfirmResponseSchema.parse({ backupCodes })).toEqual({ backupCodes });
    expect(totpConfirmResponseSchema.safeParse({ backupCodes: backupCodes.slice(1) }).success).toBe(
      false,
    );
    expect(totpConfirmResponseSchema.safeParse({ backupCodes, secret: "x" }).success).toBe(false);
  });
});
