import { describe, expect, it } from "vitest";

import { deviceStatusSchema, saleStatusSchema } from "./enums.schema.js";
import { idempotencyKeySchema, idSchema, ifMatchSchema } from "./id.schema.js";

const uuid = "019ad1c4-7b2e-7c3a-9f41-2d6b8e0a5c17";

describe("idSchema and idempotencyKeySchema", () => {
  it("accepts a UUID", () => {
    expect(idSchema.parse(uuid)).toBe(uuid);
    expect(idempotencyKeySchema.parse(uuid)).toBe(uuid);
  });

  it("stores an upper-case UUID in lower case, so one key is one key", () => {
    expect(idempotencyKeySchema.parse(uuid.toUpperCase())).toBe(uuid);
  });

  it.each([
    ["a display code", "PUR-000123"],
    ["a UUID with a character missing", uuid.slice(1)],
    ["an empty string", ""],
    ["a number", 42],
    ["nothing", undefined],
  ])("refuses %s", (_name, value) => {
    expect(idSchema.safeParse(value).success).toBe(false);
    expect(idempotencyKeySchema.safeParse(value).success).toBe(false);
  });
});

describe("ifMatchSchema (document 07 §1.3)", () => {
  it("reads the quoted version as a number", () => {
    expect(ifMatchSchema.parse('"7"')).toBe(7);
    expect(ifMatchSchema.parse('"1"')).toBe(1);
    expect(ifMatchSchema.parse('"1204"')).toBe(1204);
  });

  it.each([
    ["an unquoted version", "7"],
    ["version zero", '"0"'],
    ["a negative version", '"-1"'],
    ["a fraction", '"1.5"'],
    ["a weak validator", 'W/"7"'],
    ["a leading zero", '"07"'],
    ["a wildcard", "*"],
    ["an empty header", ""],
    ["nothing", undefined],
  ])("refuses %s", (_name, value) => {
    expect(ifMatchSchema.safeParse(value).success).toBe(false);
  });
});

describe("status schemas", () => {
  it("accept every status the domain defines, including Voided", () => {
    expect(deviceStatusSchema.parse("voided")).toBe("voided");
    expect(deviceStatusSchema.parse("in_stock")).toBe("in_stock");
    expect(saleStatusSchema.parse("partially_returned")).toBe("partially_returned");
  });

  it("refuse anything else", () => {
    expect(deviceStatusSchema.safeParse("In Stock").success).toBe(false);
    expect(saleStatusSchema.safeParse("void").success).toBe(false);
  });
});
