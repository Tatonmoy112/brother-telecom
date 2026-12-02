import { ERROR_CATALOGUE, problemSchema } from "@bt/contracts";
import { DomainError } from "@bt/domain";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { AppError } from "./app-error.js";
import { toProblem } from "./to-problem.js";
import { UNIQUE_CONSTRAINT_CODES } from "./unique-constraints.js";

const REQUEST_ID = "req-0001";

const pgError = (code: string, constraint?: string): Error =>
  Object.assign(
    new Error(`duplicate key value violates unique constraint "${constraint ?? "none"}"`),
    { code, constraint, detail: "Key (phone)=(01711111111) already exists.", table: "customers" },
  );

const zodErrorOf = (schema: z.ZodType, value: unknown): z.ZodError => {
  const result = schema.safeParse(value);
  if (result.success) {
    throw new Error("the value was expected to be refused");
  }
  return result.error;
};

describe("toProblem", () => {
  describe("an error a service raised on purpose", () => {
    it("answers with the status and message of the catalogue", () => {
      const outcome = toProblem(new AppError("NOT_FOUND"), REQUEST_ID);

      expect(outcome.problem).toEqual({
        type: "https://brother-telecom/errors/NOT_FOUND",
        title: ERROR_CATALOGUE.NOT_FOUND.message,
        status: 404,
        code: "NOT_FOUND",
        requestId: REQUEST_ID,
      });
      expect(outcome.level).toBe("info");
      expect(outcome.alert).toBe(false);
    });

    it("carries the fields at fault", () => {
      const error = new AppError("DEVICE_NOT_AVAILABLE", [
        { path: "lines[1].deviceId", code: "DEVICE_NOT_AVAILABLE" },
      ]);

      expect(toProblem(error, REQUEST_ID).problem.errors).toEqual([
        {
          path: "lines[1].deviceId",
          code: "DEVICE_NOT_AVAILABLE",
          message: ERROR_CATALOGUE.DEVICE_NOT_AVAILABLE.message,
        },
      ]);
    });

    it("alerts when the service itself reports a failure of the system", () => {
      expect(toProblem(new AppError("SERVICE_UNAVAILABLE"), REQUEST_ID)).toMatchObject({
        problem: { status: 503, code: "SERVICE_UNAVAILABLE" },
        level: "error",
        alert: true,
      });
      expect(toProblem(new AppError("INTERNAL_ERROR"), REQUEST_ID)).toMatchObject({
        problem: { status: 500 },
        level: "error",
        alert: true,
      });
    });
  });

  describe("a broken business rule", () => {
    it("uses the rule's code, with the field when there is one", () => {
      const outcome = toProblem(new DomainError("MONEY_INVALID", "lines[0].price"), REQUEST_ID);

      expect(outcome.problem).toMatchObject({
        status: 422,
        code: "MONEY_INVALID",
        errors: [{ path: "lines[0].price", code: "MONEY_INVALID" }],
      });
      expect(outcome.level).toBe("info");
      expect(outcome.alert).toBe(false);
    });

    it("has no field list when the rule names no field", () => {
      const { problem } = toProblem(new DomainError("DISCOUNT_TOO_LARGE"), REQUEST_ID);

      expect(problem.code).toBe("DISCOUNT_TOO_LARGE");
      expect(problem.errors).toBeUndefined();
    });
  });

  describe("input the schema refused", () => {
    const schema = z.strictObject({
      name: z.string().min(1),
      lines: z.array(z.strictObject({ imei1: z.string().refine(() => false, "IMEI_INVALID") })),
    });

    it("answers 422 with one entry per field, in the request's own names", () => {
      const error = zodErrorOf(schema, { name: "", lines: [{ imei1: "1" }, { imei1: "2" }] });
      const outcome = toProblem(error, REQUEST_ID);
      const { problem } = outcome;

      expect(problem.status).toBe(422);
      expect(problem.code).toBe("VALIDATION_FAILED");
      expect(problem.errors?.map((entry) => entry.path)).toEqual([
        "name",
        "lines[0].imei1",
        "lines[1].imei1",
      ]);
      expect(outcome.level).toBe("info");
      expect(outcome.alert).toBe(false);
    });

    it("uses the error code a schema names, and the catalogue's words for it", () => {
      const error = zodErrorOf(schema, { name: "x", lines: [{ imei1: "1" }] });

      expect(toProblem(error, REQUEST_ID).problem.errors).toEqual([
        {
          path: "lines[0].imei1",
          code: "IMEI_INVALID",
          message: ERROR_CATALOGUE.IMEI_INVALID.message,
        },
      ]);
    });

    it("never repeats the schema library's own wording or the value sent", () => {
      const error = zodErrorOf(schema, { name: 12345, lines: "secret-value", extra: true });
      const body = JSON.stringify(toProblem(error, REQUEST_ID).problem);

      expect(body).not.toContain("secret-value");
      expect(body).not.toContain("12345");
      expect(body).not.toMatch(/expected|received|Unrecognized/i);
    });

    it("reports a fault of the whole body with an empty path", () => {
      const error = zodErrorOf(schema, "not an object");

      expect(toProblem(error, REQUEST_ID).problem.errors).toEqual([
        { path: "", code: "VALIDATION_FAILED", message: ERROR_CATALOGUE.VALIDATION_FAILED.message },
      ]);
    });
  });

  describe("an error from the database", () => {
    it.each(Object.entries(UNIQUE_CONSTRAINT_CODES))(
      "turns the unique constraint %s into %s",
      (constraint, code) => {
        const outcome = toProblem(pgError("23505", constraint), REQUEST_ID);

        expect(outcome.problem.code).toBe(code);
        expect(outcome.problem.status).toBe(ERROR_CATALOGUE[code].status);
        expect(outcome.level).toBe("info");
        expect(outcome.alert).toBe(false);
      },
    );

    it("treats a unique constraint it does not know as a defect", () => {
      expect(toProblem(pgError("23505", "something_new_uq"), REQUEST_ID)).toMatchObject({
        problem: { status: 500, code: "INTERNAL_ERROR" },
        level: "error",
        alert: true,
      });
      expect(toProblem(pgError("23505"), REQUEST_ID).problem.code).toBe("INTERNAL_ERROR");
    });

    it.each(["23514", "23503", "23502"])(
      "treats the integrity violation %s as a defect: the service should have refused first",
      (code) => {
        expect(toProblem(pgError(code, "sales_total_ck"), REQUEST_ID)).toMatchObject({
          problem: { status: 500, code: "INTERNAL_ERROR" },
          level: "error",
          alert: true,
        });
      },
    );

    it("answers a lock wait with 409 BUSY, which the screen can retry", () => {
      expect(toProblem(pgError("55P03"), REQUEST_ID)).toMatchObject({
        problem: { status: 409, code: "BUSY" },
        level: "warn",
        alert: false,
      });
    });

    it.each(["40P01", "40001"])("answers %s, once the retries are used up, with 409", (code) => {
      // With the lock order of document 06 §7 this should never happen: it is logged as a defect.
      expect(toProblem(pgError(code), REQUEST_ID)).toMatchObject({
        problem: { status: 409, code: "BUSY" },
        level: "error",
        alert: true,
      });
    });

    it.each(["57014", "25P03", "25P04"])("answers the timeout %s with 503 and an alert", (code) => {
      expect(toProblem(pgError(code), REQUEST_ID)).toMatchObject({
        problem: { status: 503, code: "SERVICE_UNAVAILABLE" },
        level: "error",
        alert: true,
      });
    });

    it("answers a lost connection, and a pool with no free connection, with 503", () => {
      for (const error of [
        pgError("57P01"),
        new Error("Connection terminated unexpectedly"),
        new Error("timeout exceeded when trying to connect"),
      ]) {
        expect(toProblem(error, REQUEST_ID)).toMatchObject({
          problem: { status: 503, code: "SERVICE_UNAVAILABLE" },
          level: "error",
        });
      }
    });

    it("finds the database error under the query builder's wrapper", () => {
      const wrapped = new Error("Failed query: insert into customers …", {
        cause: pgError("23505", "customers_phone_uq"),
      });

      expect(toProblem(wrapped, REQUEST_ID).problem.code).toBe("CUSTOMER_MOBILE_EXISTS");
    });
  });

  describe("anything else", () => {
    it.each([
      ["an ordinary error", new TypeError("cannot read properties of undefined")],
      ["a thrown string", "boom"],
      ["a thrown number", 42],
      ["null", null],
      ["undefined", undefined],
      ["a database error of another kind", pgError("42601")],
    ])("answers %s with 500 and alerts", (_name, error) => {
      expect(toProblem(error, REQUEST_ID)).toMatchObject({
        problem: { status: 500, code: "INTERNAL_ERROR", requestId: REQUEST_ID },
        level: "error",
        alert: true,
      });
    });
  });

  describe("what a response reveals", () => {
    const leaky = [
      pgError("23505", "customers_phone_uq"),
      pgError("23505", "unknown_uq"),
      pgError("23514", "sales_total_ck"),
      pgError("42601"),
      new Error("Failed query: select * from users where password_hash = 'x'", {
        cause: pgError("57014"),
      }),
      new TypeError("cannot read properties of undefined (reading 'passwordHash')"),
      "select secret from vault",
    ];

    it.each(leaky.map((error) => [String(error).slice(0, 50), error] as const))(
      "says nothing of SQL, constraints, tables or stacks for %s",
      (_name, error) => {
        const { problem } = toProblem(error, REQUEST_ID);
        const body = JSON.stringify(problem);

        for (const secret of [
          "duplicate key",
          "_uq",
          "_ck",
          "01711111111",
          "Key (phone)",
          "Failed query",
          "password",
          "secret",
          "undefined",
        ]) {
          expect(body).not.toContain(secret);
        }
        expect(body).not.toContain("node_modules");
      },
    );

    it("always produces a body that passes the shared schema", () => {
      const errors = [...leaky, new AppError("BUSY"), new DomainError("DATE_INVALID", "soldOn")];

      for (const error of errors) {
        const { problem } = toProblem(error, REQUEST_ID);
        expect(problemSchema.safeParse(problem).success).toBe(true);
        expect(problem.title).toBe(ERROR_CATALOGUE[problem.code].message);
        expect(problem.status).toBe(ERROR_CATALOGUE[problem.code].status);
      }
    });
  });
});

describe("AppError", () => {
  it("is an Error that names its code and keeps its cause", () => {
    const cause = new Error("underlying");
    const error = new AppError("STALE_VERSION", [], { cause });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("AppError");
    expect(error.code).toBe("STALE_VERSION");
    expect(error.message).toBe("STALE_VERSION");
    expect(error.fieldErrors).toEqual([]);
    expect(error.cause).toBe(cause);
  });
});
