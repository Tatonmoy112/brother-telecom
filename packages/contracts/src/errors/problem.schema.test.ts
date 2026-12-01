import { DOMAIN_ERROR_CODES } from "@bt/domain";
import { describe, expect, it } from "vitest";

import { ERROR_CATALOGUE, ERROR_CODES, isErrorCode } from "./error-catalogue.js";
import { buildProblem, problemSchema } from "./problem.schema.js";

describe("ERROR_CATALOGUE (SRS §15)", () => {
  it("gives every code an HTTP error status and a message", () => {
    expect(ERROR_CODES.length).toBeGreaterThan(60);
    for (const code of ERROR_CODES) {
      const { status, message } = ERROR_CATALOGUE[code];
      expect(status, code).toBeGreaterThanOrEqual(400);
      expect(status, code).toBeLessThanOrEqual(503);
      expect(message.trim(), code).not.toBe("");
    }
  });

  it("uses only upper-case codes", () => {
    for (const code of ERROR_CODES) {
      expect(code).toMatch(/^[A-Z][A-Z_]+$/);
    }
  });

  it("contains every code the domain rules can throw", () => {
    for (const code of DOMAIN_ERROR_CODES) {
      expect(isErrorCode(code), code).toBe(true);
    }
  });

  it("recognises a code and refuses anything else", () => {
    expect(isErrorCode("IMEI_EXISTS")).toBe(true);
    expect(isErrorCode("imei_exists")).toBe(false);
    expect(isErrorCode("toString")).toBe(false);
    expect(isErrorCode("")).toBe(false);
  });

  it("answers an unexpected failure and an unavailable service without detail", () => {
    expect(ERROR_CATALOGUE.INTERNAL_ERROR.status).toBe(500);
    expect(ERROR_CATALOGUE.SERVICE_UNAVAILABLE.status).toBe(503);
  });
});

describe("buildProblem (document 07 §1.4)", () => {
  it("fills status and title from the catalogue", () => {
    expect(buildProblem("DEVICE_NOT_AVAILABLE", "01JE-req")).toEqual({
      type: "https://brother-telecom/errors/DEVICE_NOT_AVAILABLE",
      title: "This device is no longer in stock.",
      status: 409,
      code: "DEVICE_NOT_AVAILABLE",
      requestId: "01JE-req",
    });
  });

  it("carries the fields at fault, each with its own catalogue message", () => {
    const problem = buildProblem("VALIDATION_FAILED", "req-2", [
      { path: "lines[1].imei1", code: "IMEI_INVALID" },
      { path: "supplier.phone", code: "MOBILE_INVALID", message: "Mobile is required." },
    ]);

    expect(problem.status).toBe(422);
    expect(problem.errors).toEqual([
      {
        path: "lines[1].imei1",
        code: "IMEI_INVALID",
        message: "IMEI must be 15 digits and pass the check digit.",
      },
      { path: "supplier.phone", code: "MOBILE_INVALID", message: "Mobile is required." },
    ]);
  });

  it("leaves out the errors list when there are no field errors", () => {
    expect(buildProblem("NOT_FOUND", "req-3")).not.toHaveProperty("errors");
    expect(buildProblem("NOT_FOUND", "req-3", [])).not.toHaveProperty("errors");
  });

  it("builds a body that passes the problem schema, for every code", () => {
    for (const code of ERROR_CODES) {
      expect(problemSchema.safeParse(buildProblem(code, "req")).success, code).toBe(true);
    }
  });
});

describe("problemSchema", () => {
  const valid = buildProblem("STALE_VERSION", "req-4");

  it("refuses a body with an unknown code, a missing request ID or an extra field", () => {
    expect(problemSchema.safeParse({ ...valid, code: "SOMETHING_ELSE" }).success).toBe(false);
    expect(problemSchema.safeParse({ ...valid, requestId: "" }).success).toBe(false);
    expect(problemSchema.safeParse({ ...valid, stack: "at …" }).success).toBe(false);
  });
});
