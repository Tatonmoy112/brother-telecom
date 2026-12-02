import { describe, expect, it } from "vitest";

import { classifyDatabaseError } from "./database-error.js";

/** An error shaped like the one the `pg` driver throws for a PostgreSQL error response. */
const pgError = (code: string, constraint?: string): Error =>
  Object.assign(new Error(`server said ${code}`), { code, constraint });

const kindOf = (error: unknown): string | undefined => classifyDatabaseError(error)?.kind;

describe("classifyDatabaseError", () => {
  it.each([
    ["40P01", "deadlock"],
    ["40001", "serialization_failure"],
    ["55P03", "lock_timeout"],
    // Statement, idle-in-transaction and transaction timeouts.
    ["57014", "timeout"],
    ["25P03", "timeout"],
    ["25P04", "timeout"],
    // Shutdown, crash, "cannot connect now", and a node that has become read-only.
    ["57P01", "connection_lost"],
    ["57P02", "connection_lost"],
    ["57P03", "connection_lost"],
    ["25006", "connection_lost"],
    // Class 08: connection exceptions.
    ["08000", "connection_lost"],
    ["08003", "connection_lost"],
    ["08006", "connection_lost"],
    ["23505", "unique_violation"],
    ["23514", "integrity_violation"],
    ["23503", "integrity_violation"],
    ["23502", "integrity_violation"],
    ["23P01", "integrity_violation"],
  ])("sorts SQLSTATE %s as %s", (code, kind) => {
    expect(kindOf(pgError(code))).toBe(kind);
  });

  it("keeps the name of the constraint that refused the statement", () => {
    expect(classifyDatabaseError(pgError("23505", "customers_phone_uq"))).toEqual({
      kind: "unique_violation",
      constraint: "customers_phone_uq",
    });
    expect(classifyDatabaseError(pgError("23514", "sales_total_ck"))).toEqual({
      kind: "integrity_violation",
      constraint: "sales_total_ck",
    });
  });

  it("leaves the constraint out when the server named none", () => {
    expect(classifyDatabaseError(pgError("40P01"))).toEqual({ kind: "deadlock" });
  });

  it.each(["ECONNRESET", "ECONNREFUSED", "EPIPE", "ETIMEDOUT", "ENOTFOUND", "EHOSTUNREACH"])(
    "sorts the network error %s as a lost connection",
    (code) => {
      expect(kindOf(pgError(code))).toBe("connection_lost");
    },
  );

  it.each([
    "Connection terminated unexpectedly",
    "Connection terminated",
    "Connection terminated due to connection timeout",
    "Client has encountered a connection error and is not queryable",
    "Client was closed and is not queryable",
  ])("sorts the driver's message %j as a lost connection", (message) => {
    expect(kindOf(new Error(message))).toBe("connection_lost");
  });

  it("sorts a pool that gave no connection in time apart from a lost one", () => {
    expect(kindOf(new Error("timeout exceeded when trying to connect"))).toBe("pool_timeout");
  });

  it("finds the database error under a wrapper", () => {
    const wrapped = new Error("Failed query: insert into …", { cause: pgError("23505", "x_uq") });
    const twice = new Error("outer", { cause: wrapped });

    expect(classifyDatabaseError(wrapped)).toEqual({
      kind: "unique_violation",
      constraint: "x_uq",
    });
    expect(kindOf(twice)).toBe("unique_violation");
  });

  it("stops at a wrapper chain that goes round in a circle", () => {
    const first: Error & { cause?: unknown } = new Error("first");
    const second = new Error("second", { cause: first });
    first.cause = second;

    expect(classifyDatabaseError(first)).toBeUndefined();
  });

  it.each([
    ["an ordinary error", new Error("something else")],
    ["an error with a code that is not SQLSTATE", pgError("ERR_INVALID_ARG_TYPE")],
    ["a syntax error", pgError("42601")],
    ["an undefined column", pgError("42703")],
    ["a permission refusal", pgError("42501")],
    ["a numeric code", Object.assign(new Error("odd"), { code: 23505 })],
    ["a string", "23505"],
    ["null", null],
    ["undefined", undefined],
    ["a plain object without a code", { message: "Connection terminated" }],
  ])("does not classify %s", (_name, error) => {
    expect(classifyDatabaseError(error)).toBeUndefined();
  });

  it("classifies a plain object that carries a SQLSTATE", () => {
    expect(kindOf({ code: "55P03" })).toBe("lock_timeout");
  });
});
