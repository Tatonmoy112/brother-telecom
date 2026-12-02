import { describe, expect, it } from "vitest";

import { AppError } from "./app-error.js";
import { fromFrameworkError } from "./framework-error.js";

/** An error as the framework raises it: its status is read through `getStatus()`. */
const httpException = (status: number): Error =>
  Object.assign(new Error("framework"), { getStatus: () => status });

/** An error as the body parser raises it: its status is a property. */
const parserError = (status: number): Error => Object.assign(new SyntaxError("bad"), { status });

describe("fromFrameworkError", () => {
  it.each([
    [400, "BAD_REQUEST"],
    [401, "AUTH_REQUIRED"],
    [403, "FORBIDDEN"],
    [404, "NOT_FOUND"],
    [413, "PAYLOAD_TOO_LARGE"],
    [429, "RATE_LIMITED"],
    [503, "SERVICE_UNAVAILABLE"],
    // Client errors with no code of their own: the request could not be served as sent.
    [405, "BAD_REQUEST"],
    [415, "BAD_REQUEST"],
    [418, "BAD_REQUEST"],
    [500, "INTERNAL_ERROR"],
    [502, "INTERNAL_ERROR"],
  ])("maps status %i to %s", (status, code) => {
    expect(fromFrameworkError(httpException(status))?.code).toBe(code);
    expect(fromFrameworkError(parserError(status))?.code).toBe(code);
  });

  it("keeps the framework's error as the cause, for the log", () => {
    const original = httpException(404);

    expect(fromFrameworkError(original)?.cause).toBe(original);
  });

  it("reads `statusCode` when that is what the error carries", () => {
    const error = Object.assign(new Error("too large"), { statusCode: 413 });

    expect(fromFrameworkError(error)?.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it.each([
    ["an ordinary error", new Error("boom")],
    ["an application error", new AppError("NOT_FOUND")],
    ["a status that is not an HTTP error", httpException(200)],
    ["a status out of range", httpException(999)],
    ["a status that is not a whole number", parserError(404.5)],
    ["a status given as text", Object.assign(new Error("x"), { status: "404" })],
    ["a string", "404"],
    ["null", null],
    ["undefined", undefined],
  ])("leaves %s alone", (_name, error) => {
    expect(fromFrameworkError(error)).toBeUndefined();
  });
});
