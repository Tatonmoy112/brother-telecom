import { describe, expect, it } from "vitest";

import { describeError } from "./describe-error.js";

// What the log may say about a failure. A database error's own words can repeat the values that
// were sent ("Key (phone)=(017…) already exists"), and the query builder's wrapper lists every
// parameter; neither may reach the log.

const pgError = (): Error =>
  Object.assign(new Error('duplicate key value violates unique constraint "customers_phone_uq"'), {
    code: "23505",
    constraint: "customers_phone_uq",
    table: "customers",
    schema: "public",
    column: undefined,
    severity: "ERROR",
    routine: "_bt_check_unique",
    detail: "Key (phone)=(01711111111) already exists.",
    where: "SQL statement with Rahim Uddin",
    internalQuery: "select 'Rahim Uddin'",
  });

const wrapped = (): Error =>
  Object.assign(
    new Error(
      "Failed query: insert into customers (name, phone) values ($1, $2)\nparams: Rahim Uddin,01711111111",
      { cause: pgError() },
    ),
    {
      query: "insert into customers (name, phone) values ($1, $2)",
      params: ["Rahim Uddin", "01711111111"],
    },
  );

const textOf = (value: unknown): string => JSON.stringify(describeError(value));

describe("describeError", () => {
  it("keeps the type, the message and the stack of a programming error", () => {
    const described = describeError(new TypeError("cannot read properties of undefined"));

    expect(described).toMatchObject({
      type: "TypeError",
      message: "cannot read properties of undefined",
    });
    expect(described.stack?.[0]).toMatch(/^at /);
    expect(described.stack?.length).toBeLessThanOrEqual(12);
  });

  it("keeps what identifies a database failure and drops what repeats data", () => {
    const described = describeError(pgError());

    expect(described).toMatchObject({
      type: "Error",
      kind: "unique_violation",
      sqlState: "23505",
      constraint: "customers_phone_uq",
      table: "customers",
      routine: "_bt_check_unique",
    });
    expect(described.message).toBeUndefined();
    expect(textOf(pgError())).not.toContain("01711111111");
    expect(textOf(pgError())).not.toContain("Rahim");
  });

  it("keeps the statement of a failed query, with its placeholders, and never its parameters", () => {
    const described = describeError(wrapped());
    const text = textOf(wrapped());

    expect(described.query).toBe("insert into customers (name, phone) values ($1, $2)");
    expect(described.cause).toMatchObject({ sqlState: "23505", constraint: "customers_phone_uq" });
    expect(text).not.toContain("Rahim");
    expect(text).not.toContain("01711111111");
    expect(text).not.toContain("params");
  });

  it("drops the message of anything that wraps a database failure", () => {
    const outer = new Error("could not save customer Rahim Uddin", { cause: pgError() });

    expect(describeError(outer).message).toBeUndefined();
    expect(textOf(outer)).not.toContain("Rahim");
  });

  it("drops the message of a database error of a kind the application does not treat specially", () => {
    // PostgreSQL quotes the offending value in errors such as this one.
    const invalid = Object.assign(
      new Error('invalid input syntax for type integer: "Rahim Uddin"'),
      { code: "22P02", routine: "pg_strtoint32_safe", severity: "ERROR" },
    );
    const wrapper = new Error("Failed query: select $1::int\nparams: Rahim Uddin", {
      cause: invalid,
    });

    expect(describeError(invalid)).toMatchObject({
      sqlState: "22P02",
      routine: "pg_strtoint32_safe",
    });
    expect(textOf(invalid)).not.toContain("Rahim");
    expect(textOf(wrapper)).not.toContain("Rahim");
  });

  it("removes the message from the stack too", () => {
    const text = textOf(pgError());

    expect(text).not.toContain("duplicate key");
    expect(describeError(pgError()).stack?.every((line) => line.startsWith("at "))).toBe(true);
  });

  it("cuts a very long message short", () => {
    const described = describeError(new Error("x".repeat(5000)));

    expect(described.message?.length).toBeLessThanOrEqual(500);
  });

  it("follows causes a few levels and then stops, even round a circle", () => {
    const first: Error & { cause?: unknown } = new Error("first");
    const second = new Error("second", { cause: first });
    first.cause = second;

    const text = textOf(first);

    expect(text.length).toBeLessThan(20_000);
    expect(describeError(first).cause?.cause).toBeDefined();
  });

  it.each([
    ["a string", "select secret from vault", "string"],
    ["a number", 42, "number"],
    ["null", null, "null"],
    ["undefined", undefined, "undefined"],
    ["a plain object", { password: "hunter2" }, "object"],
  ])("says only the type of %s that was thrown", (_name, value, type) => {
    expect(describeError(value)).toEqual({ type });
  });

  it("keeps an application error's code", () => {
    const error = Object.assign(new Error("NOT_FOUND"), { name: "AppError", code: "NOT_FOUND" });

    expect(describeError(error)).toMatchObject({ type: "AppError", message: "NOT_FOUND" });
  });
});
